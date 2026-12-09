#!/usr/bin/env python3
"""Promos du jour (vêtements) : collecte, tri et préparation des fichiers du site.

Usage : python3 tools/promos_du_jour.py --racine <dossier du site>

Lit   : tools/config.json, data/index.json et data/vus.json (s'ils existent)
Écrit : data/AAAA-MM-JJ.json, data/index.json, data/vus.json, img/AAAA-MM-JJ.jpg
Affiche en dernière ligne un JSON {"publier": [...], "supprimer": [...]}
avec les chemins (relatifs à la racine) à publier et à retirer du site.

Sources :
  - LNKD (lnkd-linkdeal.fr) : bons plans mode repérés par le compte X @LinkDeal_
  - Dealabs : rubriques mode / chaussures / sport
  - Comptes X (optionnel, API payante) : "x_comptes" dans config.json
"""
import argparse
import datetime as dt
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
                "image_src": img,
            })
        time.sleep(1)
    return out


# ---------------------------------------------------------------- Dealabs
DEALABS = "https://www.dealabs.com/groupe/{g}?hide_expired=true&hide_local=true&sortBy=new&temperatureFrom=20&page={p}"


def dealabs(groupes, max_h, pages=3):
    out, vus = [], set()
    for g in groupes:
        for p in range(1, pages + 1):
            try:
                s = fetch(DEALABS.format(g=g, p=p))
            except Exception as e:
                warn(f"Dealabs {g} p{p} : {e}")
                break
            page = []
            for raw in re.findall(r"data-vue3='([^']*)'", s):
                try:
                    obj = json.loads(html.unescape(raw))
                except ValueError:
                    continue
                if obj.get("name") != "ThreadMainListItemNormalizer":
                    continue
                t = obj["props"]["thread"]
                if t.get("type") != "Deal" or t.get("isExpired") or t.get("isLocal"):
                    continue
                img = t.get("mainImage") or {}
                prix, ancien = t.get("price"), t.get("nextBestPrice")
                page.append({
                    "id": "dl-" + str(t["threadId"]), "source": "Dealabs",
                    "marque": "",
                    "marchand": (t.get("merchant") or {}).get("merchantName") or t.get("linkHost") or "",
                    "titre": t["title"],
                    "prix": prix, "ancien_prix": ancien if (prix and ancien and ancien > prix) else None,
                    "code": t.get("voucherCode") or "",
                    "popularite": round(t.get("temperature") or 0),
                    "age_h": round((MAINTENANT - t["publishedAt"]) / 3600, 1),
                    "lien": f"https://www.dealabs.com/bons-plans/{t['titleSlug']}-{t['threadId']}",
                    "image_src": (f"https://static-pepper.dealabs.com/{img['path']}/{img['name']}/re/300x300/qt/60/{img['name']}.jpg"
                                  if img.get("path") else ""),
                })
            for d in page:
                if d["id"] not in vus:
                    vus.add(d["id"])
                    out.append(d)
            time.sleep(2)
            if not page or min(d["age_h"] for d in page) > max_h:
                break
    return [d for d in out if d["age_h"] <= max_h and MOTS_VETEMENTS.search(d["titre"])]


# ---------------------------------------------------------------- tri
def trouve(titre, mots):
    tl = titre.lower()
    return [m for m in mots if re.search(r"(?<!\w)" + re.escape(m.lower()) + r"(?!\w)", tl)]


def score(d, c):
    pop = d["popularite"] if d["popularite"] is not None else c.get("lnkd_popularite_equivalente", 300)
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
    dl = dealabs(c.get("dealabs_groupes", ["mode", "chaussures", "vetements-de-sport", "mode-accessoires"]),
                 c.get("heures_max", 48))
    sources.append(f"Dealabs ({len(dl)})")
    tous += dl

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
    grille = planche(ok, os.path.join(R, "img", f"{jour}.jpg"))
    for d in ok:                              # photo en grand format pour les vidéos
        src = d.pop("image_src", "") or ""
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
