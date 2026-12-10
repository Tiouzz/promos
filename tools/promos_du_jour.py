#!/usr/bin/env python3
"""Promos du jour (vêtements) : collecte, tri et préparation des fichiers du site.

Usage : python3 tools/promos_du_jour.py --racine <dossier du site>

Lit   : tools/config.json, data/index.json et data/vus.json (s'ils existent)
Écrit : data/AAAA-MM-JJ.json, data/index.json, data/vus.json, img/AAAA-MM-JJ.jpg
Affiche en dernière ligne un JSON {"publier": [...], "supprimer": [...]}
avec les chemins (relatifs à la racine) à publier et à retirer du site.

Sources :
  - Dealabs : flux RSS des rubriques mode / chaussures / accessoires / Nike, puis la page de chaque bon plan
    (température, ancien prix, code, photos), dans le respect de son robots.txt
  - flux de produits des réseaux d'affiliation (Awin, Effinity, Kwanko…) : "flux" dans config.json
  - LNKD (lnkd-linkdeal.fr), si "lnkd_actif" : attention, son robots.txt demande aux robots de ne pas visiter le site
Photos : tools/photos.py choisit la meilleure photo de chaque article (produit seul plutôt que porté).
"""
import argparse
import datetime as dt
import email.utils
import html
import io
import json
import math
import os
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo

PARIS = ZoneInfo("Europe/Paris")
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"
MAINTENANT = time.time()

MOTS_VETEMENTS = re.compile(
    r"\b(pull|sweat|hoodie|veste|doudoune|parka|manteau|blouson|jean|pantalon|chino|jogging|"
    r"chemise|t-?shirt|tee-?shirt|polo|gilet|cardigan|robe|jupe|short|baskets?|sneakers?|"
    r"chaussures?|boots|bottines?|mocassins?|derby|stan smith|air max|air force|dunk|samba|"
    r"gazelle|superstar|campus|550|9060|1906|bonnet|écharpe|casquette|sac|survêtement|trench|"
    r"col roulé|ensemble|maillot|polaire|softshell|coupe-vent|windbreaker|surchemise|overshirt)\b", re.I)
EXCLUS = re.compile(
    r"(sélection|selection|jusqu'à|jusqu’à|% de remise sur|% sur tout|tous les|toutes les|"
    r"carte cadeau|bon d'achat|\bODR\b|remboursé|1 acheté|2ème|2e à|lot de \d+|\bx\d\b|"
    r"enfants?|bébé|junior|culottes?|boxers?|caleçons?|slips?|collants?|chaussettes?|soutien|"
    r"pyjamas?|pyjashort|sous[ -]maillot|compression|"
    r"montre|bracelet|bague|collier|lunettes|portefeuille|ceinture|lacets|semelles|"
    r"pièces|lego|perceuse|outil|ampoule|piles?\b|câble|piscine|barbecue|imprimante)", re.I)


def warn(msg):
    print(f"[avertissement] {msg}", file=sys.stderr)


def fetch(url, binary=False):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "fr-FR,fr"})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = r.read()
    return data if binary else data.decode("utf-8", "replace")


def norm(s):
    s = unicodedata.normalize("NFKD", s.lower())
    s = "".join(c for c in s if not unicodedata.combining(c))
    return {w for w in re.findall(r"[a-z0-9]+", s) if len(w) > 2}


def prix_txt(t):
    m = re.search(r"(\d+(?:[.,]\d{1,2})?)", t.replace("\xa0", " "))
    return float(m.group(1).replace(",", ".")) if m else None


# ---------------------------------------------------------------- LNKD
def lnkd(vus):
    out, ids = [], set()
    for page in ("https://lnkd-linkdeal.fr/", "https://lnkd-linkdeal.fr/?page=2"):
        try:
            s = fetch(page)
        except Exception as e:
            warn(f"LNKD {page} : {e}")
            continue
        for href, body in re.findall(r'<a [^>]*href="(/go/[^"]+)"[^>]*>(.*?)</a>', s, re.S):
            gid = href.split("/go/")[1].split("?")[0]
            if gid in ids:
                continue
            ids.add(gid)
            txt = [html.unescape(t).strip() for t in re.findall(r">([^<>]+)<", body) if t.strip()]
            txt = [t for t in txt if t not in ("Voir →",)]
            euros = [t for t in txt if t.endswith("€")]
            if not euros:
                continue
            code = next((re.sub(r"^Code\s*:\s*", "", t) for t in txt if t.lower().startswith("code")), "")
            # ordre des textes : [-, NN, %,] marque, produit, [description,] [code,] prix, [ancien prix]
            debut = 3 if txt[:1] == ["-"] else 0
            marque = txt[debut] if len(txt) > debut else ""
            produit = txt[debut + 1] if len(txt) > debut + 1 else ""
            produit = re.sub(r"\s*\(Code\s*:?\s*«?\s*[^)]*\)", "", produit).strip()
            prix = prix_txt(euros[0])
            ancien = prix_txt(euros[1]) if len(euros) > 1 else None
            m = re.search(r'srcSet="([^" ]+)', body) or re.search(r'src="([^"]+)"', body)
            img = ""
            if m:
                img = html.unescape(m.group(1))
                img = urllib.parse.urljoin("https://lnkd-linkdeal.fr", img.replace("w=256", "w=384"))
            cle = "lk-" + gid
            vus.setdefault(cle, MAINTENANT)
            out.append({
                "id": cle, "source": "LNKD", "marque": marque,
                "titre": f"{marque} {produit}".strip(),
                "prix": prix, "ancien_prix": ancien if (ancien and prix and ancien > prix) else None,
                "code": code, "popularite": None,
                "age_h": round((MAINTENANT - vus[cle]) / 3600, 1),
                "lien": "https://lnkd-linkdeal.fr" + href.split("?")[0],
                "image_src": img, "images_src": [img] if img else [],
            })
        time.sleep(1)
    return out


# ---------------------------------------------------------------- Dealabs
# On respecte le robots.txt de Dealabs : pas de /search ni de paramètres de tri ou de filtre dans les adresses.
# Les nouveaux bons plans viennent des flux RSS des rubriques (environ les dernières 24 h), puis la page
# de chaque bon plan retenu donne la température, l'ancien prix, le code et les photos.
DEALABS_RSS = "https://www.dealabs.com/rss/groupe/{g}"
DEALABS_IMG = "https://static-pepper.dealabs.com/{path}/{name}/re/300x300/qt/60/{name}.jpg"


def dealabs_page(lien, tid):
    """Les détails d'un bon plan, lus dans sa page (l'objet JSON qui porte son threadId)."""
    s = fetch(lien)
    k = s.find(f'"threadId":"{tid}"')
    while k >= 0:
        prof, j = 0, k
        while j > 0:                              # remonte jusqu'à l'accolade qui ouvre l'objet
            c = s[j]
            if c == "}":
                prof += 1
            elif c == "{":
                if prof == 0:
                    break
                prof -= 1
            j -= 1
        try:
            obj, _ = json.JSONDecoder().raw_decode(s[j:])
            if "temperature" in obj and "title" in obj:
                return obj
        except ValueError:
            pass
        k = s.find(f'"threadId":"{tid}"', k + 1)
    return None


def dealabs(groupes, max_h, pages_max=60):
    vus, items = set(), []
    for g in groupes:
        try:
            s = fetch(DEALABS_RSS.format(g=g))
        except Exception as e:
            warn(f"Dealabs RSS {g} : {e}")
            continue
        for it in re.findall(r"<item>(.*?)</item>", s, re.S):
            guid = re.search(r"<guid>(.*?)</guid>", it)
            m = re.search(r"-(\d+)$", guid.group(1).strip()) if guid else None
            if not m or m.group(1) in vus:
                continue
            titre = html.unescape(re.sub(r"<!\[CDATA\[|\]\]>", "", re.search(r"<title>(.*?)</title>", it, re.S).group(1))).strip()
            date = re.search(r"<pubDate>(.*?)</pubDate>", it)
            try:
                age = (MAINTENANT - email.utils.parsedate_to_datetime(date.group(1)).timestamp()) / 3600
            except (AttributeError, TypeError, ValueError):
                continue
            vus.add(m.group(1))
            if age <= max_h and MOTS_VETEMENTS.search(titre) and not EXCLUS.search(titre):
                items.append((m.group(1), guid.group(1).strip(), titre, age))
        time.sleep(1)
    out = []
    for tid, lien, titre, age in sorted(items, key=lambda x: x[3])[:pages_max]:
        try:
            t = dealabs_page(lien, tid)
        except Exception as e:
            warn(f"Dealabs {tid} : {e}")
            t = None
        time.sleep(1.2)
        if not t or t.get("type") != "Deal" or t.get("isExpired") or t.get("isLocal"):
            continue
        prix, ancien = t.get("price"), t.get("nextBestPrice")
        imgs = []
        for im in [t.get("mainImage") or {}] + list(t.get("galleryImages") or []):
            if im.get("path") and im.get("name"):
                u = DEALABS_IMG.format(path=im["path"], name=im["name"])
                if u not in imgs:
                    imgs.append(u)
        out.append({
            "id": "dl-" + tid, "source": "Dealabs", "marque": "",
            "marchand": (t.get("merchant") or {}).get("merchantName") or t.get("linkHost") or "",
            "titre": t.get("title") or titre,
            "prix": prix, "ancien_prix": ancien if (prix and ancien and ancien > prix) else None,
            "code": t.get("voucherCode") or "",
            "popularite": round(t.get("temperature") or 0),
            "age_h": round(age, 1),
            "lien": lien,
            "image_src": imgs[0] if imgs else "",
            "images_src": imgs[:4],
        })
    return out


# ---------------------------------------------------------------- flux de produits (affiliation)
# Les réseaux d'affiliation (Awin, Effinity, Kwanko, Impact…) donnent à leurs éditeurs des flux de produits :
# un fichier CSV ou XML (format Google Shopping) avec prix, ancien prix, lien et photo du produit sur fond blanc.
# Chaque flux se déclare dans config.json ("flux") ; son adresse, qui contient souvent une clé, se met dans un
# secret GitHub dont on donne le nom ("url_env").
ALIAS = {
    "id": ("aw_product_id", "product_id", "id", "g:id", "sku", "merchant_product_id"),
    "titre": ("product_name", "title", "g:title", "name", "nom"),
    "marque": ("brand_name", "brand", "g:brand", "marque"),
    "marchand": ("merchant_name", "advertiser_name", "programname", "program_name", "marchand"),
    "prix_promo": ("sale_price", "g:sale_price", "search_price", "prix_promo"),
    "prix": ("price", "g:price", "store_price", "prix"),
    "ancien": ("rrp_price", "product_price_old", "old_price", "base_price", "ancien_prix", "price_old"),
    "lien": ("aw_deep_link", "deeplink", "deep_link", "link", "g:link", "url", "buyurl", "lien"),
    "image": ("merchant_image_url", "aw_image_url", "large_image", "image_link", "g:image_link", "imageurl", "image_url", "image"),
    "categorie": ("category_name", "merchant_category", "product_type", "g:product_type", "google_product_category", "categorie"),
}


def _champ(ligne, cle):
    for a in ALIAS[cle]:
        v = ligne.get(a)
        if v not in (None, ""):
            return str(v).strip()
    return ""


def lignes_flux(data):
    import csv
    import gzip
    import xml.etree.ElementTree as ET
    if data[:2] == b"\x1f\x8b":
        data = gzip.decompress(data)
    txt = data.decode("utf-8-sig", "replace")
    if txt.lstrip().startswith("<"):
        racine = ET.fromstring(txt)
        for it in racine.iter():
            if it.tag.split("}")[-1] not in ("item", "entry", "product"):
                continue
            d = {}
            for e in it:
                nom = e.tag.split("}")[-1]
                cle = ("g:" + nom) if e.tag.startswith("{http://base.google.com") else nom
                d[cle] = (e.text or e.get("href") or "").strip()
            yield d
        return
    entete = txt.split("\n", 1)[0]
    sep = max(",;\t|", key=entete.count)
    yield from csv.DictReader(io.StringIO(txt), delimiter=sep)


def flux(defs, vus, c):
    out = []
    marques = c.get("marques_prioritaires", [])
    for f in defs:
        nom = f.get("nom") or "Flux"
        url = os.environ.get(f["url_env"], "") if f.get("url_env") else f.get("url", "")
        if not url:
            continue                              # flux déclaré mais pas encore branché
        try:
            data = fetch(url, binary=True)
        except Exception as e:
            warn(f"flux {nom} : {e}")
            continue
        garde = []
        try:
            for l in lignes_flux(data):
                titre = _champ(l, "titre")
                promo, prix, ancien = prix_txt(_champ(l, "prix_promo")), prix_txt(_champ(l, "prix")), prix_txt(_champ(l, "ancien"))
                if promo and prix and promo < prix and not ancien:
                    ancien = prix
                p = promo or prix
                if not titre or not p or not ancien or ancien <= p:
                    continue
                remise = 100 * (ancien - p) / ancien
                marque = _champ(l, "marque")
                texte = f"{titre} {_champ(l, 'categorie')}"
                if remise < f.get("remise_min", 30) or EXCLUS.search(titre) or not MOTS_VETEMENTS.search(texte):
                    continue
                if f.get("marques_seulement", True) and not trouve(f"{marque} {titre}", marques):
                    continue
                garde.append((remise, l, titre, marque, p, ancien))
        except Exception as e:
            warn(f"flux {nom} illisible : {e}")
            continue
        garde.sort(key=lambda x: -x[0])
        for remise, l, titre, marque, p, ancien in garde[:f.get("max", 40)]:
            cle = f"fx-{norm_id(nom)}-{norm_id(_champ(l, 'id') or titre)}"
            vus.setdefault(cle, MAINTENANT)
            img = _champ(l, "image")
            out.append({
                "id": cle, "source": nom, "marque": marque,
                "marchand": _champ(l, "marchand"),
                "titre": titre if marque.lower() in titre.lower() else f"{marque} {titre}".strip(),
                "prix": p, "ancien_prix": ancien, "code": "", "popularite": None,
                "age_h": round((MAINTENANT - vus[cle]) / 3600, 1),
                "lien": _champ(l, "lien"),
                "image_src": img, "images_src": [img] if img else [],
            })
    return out


def norm_id(s):
    return re.sub(r"[^a-z0-9]+", "-", unicodedata.normalize("NFKD", s.lower()).encode("ascii", "ignore").decode())[:40].strip("-")


# ---------------------------------------------------------------- tri
def trouve(titre, mots):
    tl = titre.lower()
    return [m for m in mots if re.search(r"(?<!\w)" + re.escape(m.lower()) + r"(?!\w)", tl)]


def score(d, c):
    equiv = c.get("popularite_equivalente", {})        # sources sans votes (LNKD, flux) : une valeur fixe
    pop = d["popularite"] if d["popularite"] is not None else equiv.get(d["source"], 80)
    if d["popularite"] is not None and d["age_h"] < 6:   # tout juste publié : les votes n'ont pas encore eu le temps
        pop = max(pop, 60)
    s = math.log10(max(pop, 1)) * 10
    if d["ancien_prix"] and d["prix"]:
        d["remise_pct"] = round(100 * (d["ancien_prix"] - d["prix"]) / d["ancien_prix"])
        s += min(d["remise_pct"], 70) / 5
    else:
        d["remise_pct"] = None
        s -= 6
    s -= d["age_h"] / 12
    s += 5 * len(d.get("aussi_sur", []))
    marques = trouve(d["titre"], c.get("marques_prioritaires", []))
    if marques:
        d["marque"] = d.get("marque") or max(marques, key=len)
        s += 8
    s -= 5 * len(trouve(d["titre"], c.get("mots_penalises", [])))
    return round(s, 1)


def fusion(deals):
    out = []
    for d in deals:
        mots = norm(d["titre"])
        double = None
        for o in out:
            m2 = norm(o["titre"])
            commun = len(mots & m2)
            proche = d["prix"] and o["prix"] and abs(d["prix"] - o["prix"]) <= 1.5
            if commun / max(len(mots | m2), 1) >= 0.6 or (proche and commun >= 3):
                double = o
                break
        if double and double["source"] != d["source"]:
            double.setdefault("aussi_sur", []).append({"source": d["source"], "lien": d["lien"]})
            for u in d.get("images_src") or []:          # ses photos peuvent être meilleures
                if u not in double.setdefault("images_src", []):
                    double["images_src"].append(u)
        elif double:
            continue                         # même promo publiée deux fois par la même source
        else:
            out.append(d)
    return out


# ---------------------------------------------------------------- planche d'images
def planche(items, chemin, cote=240, colonnes=6):
    from PIL import Image
    lignes = max(1, math.ceil(len(items) / colonnes))
    feuille = Image.new("RGB", (cote * colonnes, cote * lignes), "white")
    for i, d in enumerate(items):
        d["tuile"] = None
        if not d.get("image_src"):
            continue
        try:
            im = Image.open(io.BytesIO(fetch(d["image_src"], binary=True))).convert("RGB")
        except Exception as e:
            warn(f"image {d['id']} : {e}")
            continue
        if d.get("cadre"):
            x0, y0, x1, y1 = d["cadre"]
            im = im.crop((int(x0 * im.width), int(y0 * im.height), int(x1 * im.width), int(y1 * im.height)))
        im.thumbnail((cote - 12, cote - 12))
        x = (i % colonnes) * cote + (cote - im.width) // 2
        y = (i // colonnes) * cote + (cote - im.height) // 2
        feuille.paste(im, (x, y))
        d["tuile"] = i
        time.sleep(0.3)
    feuille.save(chemin, "JPEG", quality=80, optimize=True)
    return {"colonnes": colonnes, "lignes": lignes}


# ---------------------------------------------------------------- principal
def lire(chemin, defaut):
    try:
        with open(chemin, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return defaut


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--racine", default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    ap.add_argument("--nettoyer", action="store_true", help="supprime aussi les fichiers des jours trop anciens")
    a = ap.parse_args()
    R = a.racine
    os.makedirs(os.path.join(R, "data"), exist_ok=True)
    os.makedirs(os.path.join(R, "img"), exist_ok=True)
    c = lire(os.path.join(os.path.dirname(os.path.abspath(__file__)), "config.json"), {})
    vus = lire(os.path.join(R, "data", "vus.json"), {})
    index = lire(os.path.join(R, "data", "index.json"), {"jours": []})

    sources = []
    tous = []
    if c.get("lnkd_actif", True):
        l = lnkd(vus)
        sources.append(f"LNKD ({len(l)})")
        tous += l
    dl = dealabs(c.get("dealabs_groupes", ["mode", "chaussures", "mode-accessoires", "nike"]),
                 c.get("heures_max", 48), c.get("dealabs_pages_max", 60))
    sources.append(f"Dealabs ({len(dl)})")
    tous += dl
    fx = flux(c.get("flux", []), vus, c)
    for nom in sorted({d["source"] for d in fx}):
        sources.append(f"{nom} ({sum(1 for d in fx if d['source'] == nom)})")
    tous += fx
    for s_ in sources:
        if s_.endswith("(0)"):
            warn(f"source vide aujourd'hui : {s_}")

    ok = [d for d in tous if not EXCLUS.search(d["titre"]) and d["prix"]]
    ok = fusion(ok)
    for d in ok:
        d["score"] = score(d, c)
    ok.sort(key=lambda d: d["score"], reverse=True)
    n = c.get("nombre_max", 20)
    plafond = math.ceil(n * c.get("part_max_par_source", 0.7))   # pour garder des sources variées
    choix, compte = [], {}
    for d in ok:
        if compte.get(d["source"], 0) < plafond:
            choix.append(d)
            compte[d["source"]] = compte.get(d["source"], 0) + 1
    reste = [d for d in ok if d not in choix]
    ok = sorted((choix + reste)[:n], key=lambda d: d["score"], reverse=True)
    for i, d in enumerate(ok):
        d["top"] = i < c.get("top", 5)
        d["nouveau"] = d["age_h"] <= 24

    jour = dt.datetime.now(PARIS).date().isoformat()
    if c.get("tri_photos", True):             # la meilleure photo de chaque article (produit seul si possible)
        try:
            import photos
            photos.choisir_photos(ok, tous, warn)
        except ImportError as e:
            warn(f"photos : module absent ({e})")
    grille = planche(ok, os.path.join(R, "img", f"{jour}.jpg"))
    for d in ok:                              # photo en grand format pour les vidéos
        src = d.pop("image_src", "") or ""
        d.pop("images_src", None)
        d["image"] = (src.replace("w=384", "w=828").replace("/re/300x300/qt/60/", "/re/768x768/qt/70/")
                      if src.startswith("https://") else "")

    with open(os.path.join(R, "data", f"{jour}.json"), "w", encoding="utf-8") as f:
        json.dump({"jour": jour, "genere_a": dt.datetime.now(PARIS).isoformat(timespec="minutes"),
                   "sources": sources, "grille": grille, "promos": ok}, f, ensure_ascii=False, indent=1)

    garder = c.get("jours_gardes", 14)
    jours = sorted(set(index.get("jours", [])) | {jour}, reverse=True)
    anciens, jours = jours[garder:], jours[:garder]
    with open(os.path.join(R, "data", "index.json"), "w", encoding="utf-8") as f:
        json.dump({"jours": jours}, f, ensure_ascii=False)

    limite = MAINTENANT - 30 * 86400          # on oublie ce qui n'a pas été vu depuis 30 jours
    vus = {k: v for k, v in vus.items() if v >= limite}
    with open(os.path.join(R, "data", "vus.json"), "w", encoding="utf-8") as f:
        json.dump(vus, f)

    if a.nettoyer:
        for j in anciens:
            for chemin in (os.path.join(R, "data", f"{j}.json"), os.path.join(R, "img", f"{j}.jpg")):
                if os.path.exists(chemin):
                    os.remove(chemin)

    print(json.dumps({
        "publier": [f"data/{jour}.json", "data/index.json", "data/vus.json", f"img/{jour}.jpg"],
        "supprimer": [p for j in anciens for p in (f"data/{j}.json", f"img/{j}.jpg")],
        "promos": len(ok), "sources": sources,
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
