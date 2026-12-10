#!/usr/bin/env python3
"""Vidéos animées des promos du jour (2D ou 3D) : MP4 vertical 1080x1920, 30 i/s, avec son.

Usage : python3 tools/videos.py --racine docs --sortie <dossier> [--nombre 5] [--ids lk-1,dl-2] [--jour AAAA-MM-JJ]
                                 [--style 3d|3d-toon|flat|cartoon|croquis|pixel] [--decor rue|nuit|parc|neige|plage|defile|studio|toits]
                                 [--variante lancer|montrer] [--son les2|musique|bruitages|aucun] [--paralleles 3]
                                 [--format une|compil] [--casting auto|aucun|nom1,nom2]

--format une (par défaut) : une courte vidéo (12 s) par promo.
--format compil : UNE vidéo d'au moins 1 minute avec les --nombre promos du jour (4 par défaut, choisies variées),
présentées par le duo signature (elle et lui) en compte à rebours jusqu'à la n°1 (la plus grosse remise).
Ses images sont découpées en morceaux fabriqués en même temps (--paralleles), puis recollées sans réencodage.
--casting (compil) : des personnalités fournies en images (dossier casting/, voir casting/LISEZMOI.md) présentent
les promos à la place du duo, animées en marionnettes. auto : celles de la semaine ; aucun : le duo.

L'animation est dessinée par tools/video/anim.html (canvas 2D, et Three.js pour les styles 3D) dans un
Chromium piloté par Playwright, image par image, puis encodée par ffmpeg. La bande son (bruitages, et
musique en option) est synthétisée par la même page (Web Audio). Tout tourne en local, sans service payant.
En 3D, sans --decor, chaque vidéo du jour a un décor différent (et ça tourne d'un jour à l'autre).
Nécessite : pip install playwright, un Chromium (ou Chrome : VIDEO_CHROME=chrome) et ffmpeg.
"""
import argparse
import base64
import io
import json
import os
import re
import subprocess
import sys
import time
import unicodedata
import urllib.request

ICI = os.path.dirname(os.path.abspath(__file__))
ANIM = os.path.join(ICI, "video", "anim.html")
CASTING = os.path.join(os.path.dirname(ICI), "casting")
IMAGES_PERSO = ("base", "bouche", "yeux", "surpris", "planche")
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"


def warn(msg):
    print(f"[avertissement] {msg}", file=sys.stderr)


def telecharge(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "image/jpeg,image/png,image/*;q=0.8"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read(), r.headers.get_content_type()


def tuile(racine, jour, grille, i, cote=240):
    """Repli : l'image de la promo découpée dans la planche du jour (petite)."""
    from PIL import Image
    feuille = Image.open(os.path.join(racine, "img", f"{jour}.jpg"))
    x, y = (i % grille["colonnes"]) * cote, (i // grille["colonnes"]) * cote
    out = io.BytesIO()
    feuille.crop((x, y, x + cote, y + cote)).save(out, "JPEG", quality=92)
    return out.getvalue(), "image/jpeg"


def recadre(data, cadre):
    """Le produit seul : la partie de la photo choisie par tools/photos.py (fractions x0, y0, x1, y1)."""
    from PIL import Image
    im = Image.open(io.BytesIO(data)).convert("RGB")
    x0, y0, x1, y1 = cadre
    im = im.crop((int(x0 * im.width), int(y0 * im.height), int(x1 * im.width), int(y1 * im.height)))
    out = io.BytesIO()
    im.save(out, "JPEG", quality=92)
    return out.getvalue(), "image/jpeg"


def image_data_url(racine, jour, grille, p):
    for essai in range(2):
        try:
            if p.get("image"):
                data, typ = telecharge(p["image"])
                if p.get("cadre"):
                    data, typ = recadre(data, p["cadre"])
                return f"data:{typ};base64,{base64.b64encode(data).decode()}"
        except Exception as e:
            warn(f"image {p['id']} : {e}")
            time.sleep(1)
    if p.get("tuile") is not None:
        data, typ = tuile(racine, jour, grille, p["tuile"])
        return f"data:{typ};base64,{base64.b64encode(data).decode()}"
    return ""


def slug(txt):
    txt = unicodedata.normalize("NFKD", txt).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", txt).strip("-")[:50] or "promo"


def choisir(promos, nombre, ids):
    if ids:
        return [p for i in ids for p in promos if p["id"] == i]
    top = [p for p in promos if p.get("top")]
    return (top + [p for p in promos if not p.get("top")])[:nombre]


def rendre_une(tache):
    """Fabrique la vidéo d'une promo dans son propre navigateur (plusieurs peuvent tourner en parallèle)."""
    from playwright.sync_api import sync_playwright
    p, n, o = tache["promo"], tache["numero"], tache["options"]
    debut = time.time()
    with sync_playwright() as pw:
        navigateur, page = navigateur_page(pw)
        info = page.evaluate("d => setup(d)", {
            "titre": p["titre"], "marque": p.get("marque") or "", "prix": p["prix"],
            "ancien_prix": p.get("ancien_prix"), "remise_pct": p.get("remise_pct"),
            "code": p.get("code") or "", "jour": o["jour"], "type_article": p.get("type_article"),
            "image": image_data_url(o["racine"], o["jour"], o["grille"], p),
            "style": o["style"], "variante": o["variante"] or ("lancer" if n % 2 else "montrer"),
            "decor": o["decor"], "numero": n,
        })
        nom = f"{n:02d}-{slug(p['titre'])}.mp4"
        chemin = os.path.join(o["sortie"], nom)
        muet = chemin if o["son"] == "aucun" else chemin + ".muet.mp4"
        ff = encodeur(info["fps"], o["qualite"], muet)
        for i in range(info["images"]):
            url = page.evaluate("i => frame(i)", i)
            ff.stdin.write(base64.b64decode(url.split(",", 1)[1]))
        ff.stdin.close()
        if ff.wait() != 0:
            warn(f"ffmpeg a échoué pour {p['id']}")
            navigateur.close()
            return None
        fichiers = {}
        pistes = {"les2": [("musique", True, nom), ("bruitages", False, nom.replace(".mp4", "-bruitages.mp4"))],
                  "musique": [("musique", True, nom)], "bruitages": [("bruitages", False, nom)], "aucun": []}[o["son"]]
        for cle, avec_musique, fichier in pistes:
            wav = chemin + ".wav"
            with open(wav, "wb") as f:
                f.write(base64.b64decode(page.evaluate("m => audio(m)", avec_musique)))
            ok = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", muet, "-i", wav, "-c:v", "copy",
                                 "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-ar", "44100", "-c:a", "aac", "-b:a", "160k",
                                 "-shortest", "-movflags", "+faststart", os.path.join(o["sortie"], fichier)]).returncode == 0
            os.remove(wav)
            if ok:
                fichiers[cle] = fichier
        if o["son"] != "aucun":
            os.remove(muet)
        navigateur.close()
    decor = f", décor {info['analyse']['decor']}" if info["analyse"].get("decor") else ""
    print(f"{nom} ({info['analyse']['type']}, {info['analyse']['couleur']}{decor}) en {time.time() - debut:.0f} s", file=sys.stderr)
    return {"id": p["id"], "fichier": nom, "fichiers": fichiers, "analyse": info["analyse"]}


def rendre_sure(tache):
    """Comme rendre_une, mais une vidéo qui plante n'empêche pas les autres d'être faites."""
    try:
        return rendre_une(tache)
    except Exception as e:
        warn(f"vidéo {tache['promo']['id']} abandonnée : {e!r}")
        return None


def navigateur_page(pw):
    """Un Chromium avec la page d'animation ouverte (WebGL logiciel : marche aussi sans carte graphique)."""
    navigateur = pw.chromium.launch(channel=os.environ.get("VIDEO_CHROME") or None,
                                    args=["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    page = navigateur.new_page(viewport={"width": 1080, "height": 1920})
    page.on("console", lambda m: m.type == "error" and warn(f"console : {m.text}"))
    page.on("pageerror", lambda e: warn(f"page : {e}"))
    page.goto("file://" + ANIM)
    return navigateur, page


def encodeur(fps, qualite, chemin):
    return subprocess.Popen(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", str(fps),
         "-c:v", "mjpeg", "-i", "-", "-c:v", "libx264", "-preset", "medium", "-crf", str(qualite),
         "-pix_fmt", "yuv420p", "-movflags", "+faststart", chemin],
        stdin=subprocess.PIPE)


PRODUIT_SEUL = {"chaussures", "sac", "bonnet", "casquette", "echarpe", "accessoire"}


def deja_montres(racine, jour, jours=7):
    """Les articles déjà passés dans une compil ces derniers jours (data/videos_faites.json)."""
    h = lire_json(os.path.join(racine, "data", "videos_faites.json"), {})
    import datetime
    limite = (datetime.date.fromisoformat(jour) - datetime.timedelta(days=jours)).isoformat()
    return {i for j, ids in h.items() if limite <= j < jour for i in ids}


def note_montres(racine, jour, ids):
    chemin = os.path.join(racine, "data", "videos_faites.json")
    h = lire_json(chemin, {})
    h[jour] = ids
    h = dict(sorted(h.items())[-30:])
    os.makedirs(os.path.dirname(chemin), exist_ok=True)
    with open(chemin, "w", encoding="utf-8") as f:
        json.dump(h, f, ensure_ascii=False, indent=1)


def lire_json(chemin, defaut):
    try:
        with open(chemin, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return defaut


def choisir_compil(promos, nombre, ids, vus=()):
    """Les promos de la compil : les tops d'abord, mais variées (pas plus de 2 du même type ni de la même marque),
    pas déjà montrées les jours précédents, et avec une photo qui montre bien le produit (des chaussures portées
    sur une photo de rue passent après)."""
    if ids:
        return choisir(promos, nombre, ids)
    from playwright.sync_api import sync_playwright
    candidates = [p for p in choisir(promos, len(promos), []) if p.get("prix") and (p.get("image") or p.get("tuile") is not None)]
    floue = lambda p: p.get("photo") == "portee" and p.get("type_article") in PRODUIT_SEUL
    candidates = ([p for p in candidates if p["id"] not in vus and not floue(p)]
                  + [p for p in candidates if p["id"] not in vus and floue(p)]
                  + [p for p in candidates if p["id"] in vus])
    with sync_playwright() as pw:
        navigateur, page = navigateur_page(pw)
        types = page.evaluate("l => l.map(d => analyse(d).type)",
                              [{"titre": p["titre"], "marque": p.get("marque") or "", "type_article": p.get("type_article")} for p in candidates])
        navigateur.close()
    pris, par_type, par_marque = [], {}, {}
    for p, t in zip(candidates, types):
        m = (p.get("marque") or "").strip().lower()
        if par_type.get(t, 0) >= 2 or (m and par_marque.get(m, 0) >= 2):
            continue
        pris.append(p)
        par_type[t] = par_type.get(t, 0) + 1
        if m:
            par_marque[m] = par_marque.get(m, 0) + 1
        if len(pris) == nombre:
            return pris
    # pas assez de variété ce jour-là : on complète avec les suivantes
    return pris + [p for p in candidates if p not in pris][:nombre - len(pris)]


def fichier_data_url(chemin):
    typ = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}[os.path.splitext(chemin)[1].lower()]
    with open(chemin, "rb") as f:
        return f"data:{typ};base64,{base64.b64encode(f.read()).decode()}"


def personnalite(nom):
    """Une personnalité du dossier casting/ : ses images (base obligatoire, ou une planche 2x2) et sa fiche."""
    d = os.path.join(CASTING, nom)
    images = {}
    for k in IMAGES_PERSO:
        for ext in (".png", ".jpg", ".jpeg", ".webp"):
            if os.path.exists(os.path.join(d, k + ext)):
                images[k] = fichier_data_url(os.path.join(d, k + ext))
                break
    if "base" not in images and "planche" not in images:
        return None
    fiche = {}
    if os.path.exists(os.path.join(d, "fiche.json")):
        fiche = json.load(open(os.path.join(d, "fiche.json"), encoding="utf-8"))
    return {"nom": fiche.get("nom") or nom.replace("-", " ").title(), "genre": fiche.get("genre", "h"),
            "voix": fiche.get("voix"), "taille": fiche.get("taille"), "repliques": fiche.get("repliques", []), "images": images}


def casting_du_jour(jour, choix):
    """Les personnalités qui présentent la compil : celles de la semaine (casting/semaines.json), sinon chacune à son
    tour (deux par semaine). Les dossiers qui commencent par « _ » (tests) ne passent que si on les demande."""
    if choix == "aucun" or not os.path.isdir(CASTING):
        return []
    import datetime
    if choix != "auto":
        noms = [n.strip() for n in choix.split(",") if n.strip()]
    else:
        tous = sorted(n for n in os.listdir(CASTING) if not n.startswith(("_", ".")) and os.path.isdir(os.path.join(CASTING, n)))
        an, semaine, _ = datetime.date.fromisoformat(jour).isocalendar()
        prevu = {}
        if os.path.exists(os.path.join(CASTING, "semaines.json")):
            prevu = json.load(open(os.path.join(CASTING, "semaines.json"), encoding="utf-8"))
        noms = prevu.get(f"{an}-W{semaine:02d}") or (tous if len(tous) <= 2 else [tous[(semaine * 2 + i) % len(tous)] for i in (0, 1)])
    out = []
    for n in noms[:2]:
        p = personnalite(n)
        if p:
            out.append(p)
        else:
            warn(f"casting : « {n} » introuvable ou sans image de base")
    return out


def donnees_compil(promos, o):
    return {"format": "compil", "jour": o["jour"], "casting": o.get("casting") or [], "promos": [{
        "titre": p["titre"], "marque": p.get("marque") or "", "prix": p["prix"],
        "ancien_prix": p.get("ancien_prix"), "remise_pct": p.get("remise_pct"), "code": p.get("code") or "",
        "type_article": p.get("type_article"), "photo": p.get("photo"), "photo_seul": p.get("photo_seul"),
        "image": image_data_url(o["racine"], o["jour"], o["grille"], p)} for p in promos]}


def morceau_compil(tache):
    """Fabrique les images i0..i1-1 de la compil dans son propre navigateur (un morceau de la vidéo)."""
    from playwright.sync_api import sync_playwright
    i0, i1, chemin, o = tache["i0"], tache["i1"], tache["chemin"], tache["options"]
    debut = time.time()
    with sync_playwright() as pw:
        navigateur, page = navigateur_page(pw)
        info = page.evaluate("d => setup(d)", tache["donnees"])
        ff = encodeur(info["fps"], o["qualite"], chemin)
        for i in range(i0, i1):
            url = page.evaluate("i => frame(i)", i)
            ff.stdin.write(base64.b64decode(url.split(",", 1)[1]))
        ff.stdin.close()
        ok = ff.wait() == 0
        navigateur.close()
    print(f"  images {i0}-{i1 - 1} en {time.time() - debut:.0f} s", file=sys.stderr)
    return ok


def rendre_compil(promos, o, paralleles):
    """Une vidéo d'au moins 1 minute avec plusieurs promos, rendue en morceaux parallèles puis recollée."""
    from concurrent.futures import ProcessPoolExecutor
    from playwright.sync_api import sync_playwright
    debut = time.time()
    donnees = donnees_compil(promos, o)
    nom = f"compil-{o['jour']}.mp4"
    chemin = os.path.join(o["sortie"], nom)
    travail = chemin + ".morceaux"
    os.makedirs(travail, exist_ok=True)
    with sync_playwright() as pw:
        # la préparation donne la durée, l'ordre (compte à rebours) et l'analyse ; la bande son est faite une fois
        navigateur, page = navigateur_page(pw)
        info = page.evaluate("d => setup(d)", donnees)
        pistes = {"les2": [("musique", True, nom), ("bruitages", False, nom.replace(".mp4", "-bruitages.mp4"))],
                  "musique": [("musique", True, nom)], "bruitages": [("bruitages", False, nom)], "aucun": []}[o["son"]]
        wavs = []
        for cle, avec_musique, fichier in pistes:
            wav = os.path.join(travail, cle + ".wav")
            with open(wav, "wb") as f:
                f.write(base64.b64decode(page.evaluate("m => audio(m)", avec_musique)))
            wavs.append((cle, wav, fichier))
        navigateur.close()
    total = info["images"]
    n = max(1, min(paralleles, total // 60))
    bornes = [round(total * k / n) for k in range(n + 1)]
    taches = [{"i0": bornes[k], "i1": bornes[k + 1], "chemin": os.path.join(travail, f"m{k:02d}.mp4"),
               "donnees": donnees, "options": o} for k in range(n)]
    print(f"compil : {len(promos)} promos, {total} images en {n} morceaux", file=sys.stderr)
    if n > 1:
        with ProcessPoolExecutor(max_workers=n) as pool:
            oks = list(pool.map(morceau_compil, taches))
    else:
        oks = [morceau_compil(taches[0])]
    if not all(oks):
        warn("compil : un morceau a échoué")
        return None
    liste = os.path.join(travail, "liste.txt")
    with open(liste, "w") as f:
        f.writelines(f"file '{t['chemin']}'\n" for t in taches)
    muet = os.path.join(travail, "muet.mp4")
    if subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", liste,
                       "-c", "copy", "-movflags", "+faststart", muet]).returncode != 0:
        warn("compil : recollage impossible")
        return None
    fichiers = {}
    for cle, wav, fichier in wavs:
        if subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", muet, "-i", wav, "-c:v", "copy",
                           "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-ar", "44100", "-c:a", "aac", "-b:a", "160k",
                           "-shortest", "-movflags", "+faststart", os.path.join(o["sortie"], fichier)]).returncode == 0:
            fichiers[cle] = fichier
    if o["son"] == "aucun":
        os.replace(muet, chemin)
        fichiers = {"muet": nom}
    import shutil
    shutil.rmtree(travail, ignore_errors=True)
    a = info["analyse"]
    avec = f", avec {' et '.join(a['casting'])}" if a.get("casting") else ""
    print(f"{nom} ({a['n']} promos, {a['duree']:.1f} s, décors {', '.join(a['decors'])}{avec}) en {time.time() - debut:.0f} s",
          file=sys.stderr)
    return {"ids": [p["id"] for p in promos], "fichier": nom, "fichiers": fichiers, "analyse": a, "format": "compil"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--racine", default="docs")
    ap.add_argument("--sortie", required=True)
    ap.add_argument("--jour")
    ap.add_argument("--nombre", type=int, default=0, help="nombre de promos (0 = 5 pour une, 4 pour compil)")
    ap.add_argument("--ids", default="")
    ap.add_argument("--qualite", type=int, default=21, help="CRF x264 (plus petit = meilleur)")
    ap.add_argument("--style", default="3d", choices=["3d", "3d-toon", "flat", "cartoon", "croquis", "pixel"])
    ap.add_argument("--decor", default="", help="décor 3D imposé (vide = un différent par vidéo)")
    ap.add_argument("--variante", default="", help="lancer ou montrer (vide = en alternance)")
    ap.add_argument("--son", default="les2", choices=["les2", "musique", "bruitages", "aucun"],
                    help="les2 : une vidéo avec musique + une avec seulement les bruitages")
    ap.add_argument("--paralleles", type=int, default=max(1, min(3, (os.cpu_count() or 2) - 1)),
                    help="vidéos (ou morceaux de la compil) fabriqués en même temps (le rendu 3D n'utilise qu'un cœur chacun)")
    ap.add_argument("--format", default="une", choices=["une", "compil"],
                    help="une : une vidéo par promo ; compil : une vidéo d'au moins 1 min avec plusieurs promos")
    ap.add_argument("--casting", default="auto",
                    help="compil : auto (les personnalités de la semaine, sinon le duo), aucun (le duo), ou nom1,nom2 (dossiers de casting/)")
    a = ap.parse_args()

    racine = os.path.abspath(a.racine)
    jour = a.jour or json.load(open(os.path.join(racine, "data", "index.json")))["jours"][0]
    donnees = json.load(open(os.path.join(racine, "data", f"{jour}.json"), encoding="utf-8"))
    ids = [i for i in a.ids.split(",") if i]
    nombre = a.nombre or (4 if a.format == "compil" else 5)   # 4 en compil : chaque texte a le temps d'être lu
    if a.format == "compil":
        promos = choisir_compil(donnees["promos"], nombre, ids, deja_montres(racine, jour))
    else:
        promos = choisir(donnees["promos"], nombre, ids)
    sortie = os.path.abspath(a.sortie)
    os.makedirs(sortie, exist_ok=True)
    options = {"racine": racine, "jour": jour, "grille": donnees.get("grille", {"colonnes": 6}), "sortie": sortie,
               "style": a.style, "variante": a.variante, "decor": a.decor, "son": a.son, "qualite": a.qualite}
    if a.format == "compil":
        options["casting"] = casting_du_jour(jour, a.casting)
        r = rendre_compil(promos, options, a.paralleles) if promos else None
        faites = [r] if r else []
        if r and not ids:                         # pour ne pas remontrer les mêmes articles demain
            note_montres(racine, jour, [p["id"] for p in promos])
        with open(os.path.join(sortie, "videos.json"), "w", encoding="utf-8") as f:
            json.dump({"jour": jour, "videos": faites}, f, ensure_ascii=False, indent=1)
        print(json.dumps({"jour": jour, "videos": [v["fichier"] for v in faites]}, ensure_ascii=False))
        return
    taches = [{"promo": p, "numero": n, "options": options} for n, p in enumerate(promos, 1)]
    if a.paralleles > 1 and len(taches) > 1:
        from concurrent.futures import ProcessPoolExecutor
        with ProcessPoolExecutor(max_workers=min(a.paralleles, len(taches))) as pool:
            resultats = list(pool.map(rendre_sure, taches))
    else:
        resultats = [rendre_sure(t) for t in taches]
    faites = [r for r in resultats if r]

    with open(os.path.join(sortie, "videos.json"), "w", encoding="utf-8") as f:
        json.dump({"jour": jour, "videos": faites}, f, ensure_ascii=False, indent=1)
    print(json.dumps({"jour": jour, "videos": [v["fichier"] for v in faites]}, ensure_ascii=False))


if __name__ == "__main__":
    main()
