#!/usr/bin/env python3
"""Vidéos animées des promos du jour (2D ou 3D) : MP4 vertical 1080x1920, 30 i/s, avec son.

Usage : python3 tools/videos.py --racine docs --sortie <dossier> [--nombre 5] [--ids lk-1,dl-2] [--jour AAAA-MM-JJ]
                                 [--style 3d|3d-toon|flat|cartoon|croquis|pixel] [--decor rue|nuit|parc|neige|plage|defile|studio|toits]
                                 [--variante lancer|montrer] [--son les2|musique|bruitages|aucun]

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


def image_data_url(racine, jour, grille, p):
    for essai in range(2):
        try:
            if p.get("image"):
                data, typ = telecharge(p["image"])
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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--racine", default="docs")
    ap.add_argument("--sortie", required=True)
    ap.add_argument("--jour")
    ap.add_argument("--nombre", type=int, default=5)
    ap.add_argument("--ids", default="")
    ap.add_argument("--qualite", type=int, default=21, help="CRF x264 (plus petit = meilleur)")
    ap.add_argument("--style", default="3d", choices=["3d", "3d-toon", "flat", "cartoon", "croquis", "pixel"])
    ap.add_argument("--decor", default="", help="décor 3D imposé (vide = un différent par vidéo)")
    ap.add_argument("--variante", default="", help="lancer ou montrer (vide = en alternance)")
    ap.add_argument("--son", default="les2", choices=["les2", "musique", "bruitages", "aucun"],
                    help="les2 : une vidéo avec musique + une avec seulement les bruitages")
    a = ap.parse_args()

    racine = os.path.abspath(a.racine)
    jour = a.jour or json.load(open(os.path.join(racine, "data", "index.json")))["jours"][0]
    donnees = json.load(open(os.path.join(racine, "data", f"{jour}.json"), encoding="utf-8"))
    promos = choisir(donnees["promos"], a.nombre, [i for i in a.ids.split(",") if i])
    os.makedirs(a.sortie, exist_ok=True)

    from playwright.sync_api import sync_playwright
    faites = []
    with sync_playwright() as pw:
        canal = os.environ.get("VIDEO_CHROME") or None
        # WebGL logiciel (SwiftShader) : marche aussi sans carte graphique, comme sur GitHub Actions
        navigateur = pw.chromium.launch(channel=canal, args=["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        page = navigateur.new_page(viewport={"width": 1080, "height": 1920})
        page.on("console", lambda m: m.type == "error" and warn(f"console : {m.text}"))
        page.on("pageerror", lambda e: warn(f"page : {e}"))
        for n, p in enumerate(promos, 1):
            debut = time.time()
            page.goto("file://" + ANIM)
            info = page.evaluate("d => setup(d)", {
                "titre": p["titre"], "marque": p.get("marque") or "", "prix": p["prix"],
                "ancien_prix": p.get("ancien_prix"), "remise_pct": p.get("remise_pct"),
                "code": p.get("code") or "", "jour": jour,
                "image": image_data_url(racine, jour, donnees.get("grille", {"colonnes": 6}), p),
                "style": a.style, "variante": a.variante or ("lancer" if n % 2 else "montrer"),
                "decor": a.decor, "numero": n,
            })
            nom = f"{n:02d}-{slug(p['titre'])}.mp4"
            chemin = os.path.join(a.sortie, nom)
            muet = chemin if a.son == "aucun" else chemin + ".muet.mp4"
            ff = subprocess.Popen(
                ["ffmpeg", "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", str(info["fps"]),
                 "-c:v", "mjpeg", "-i", "-", "-c:v", "libx264", "-preset", "medium", "-crf", str(a.qualite),
                 "-pix_fmt", "yuv420p", "-movflags", "+faststart", muet],
                stdin=subprocess.PIPE)
            for i in range(info["images"]):
                url = page.evaluate("i => frame(i)", i)
                ff.stdin.write(base64.b64decode(url.split(",", 1)[1]))
            ff.stdin.close()
            if ff.wait() != 0:
                warn(f"ffmpeg a échoué pour {p['id']}")
                continue
            fichiers = {}
            pistes = {"les2": [("musique", True, nom), ("bruitages", False, nom.replace(".mp4", "-bruitages.mp4"))],
                      "musique": [("musique", True, nom)], "bruitages": [("bruitages", False, nom)], "aucun": []}[a.son]
            for cle, avec_musique, fichier in pistes:
                wav = chemin + ".wav"
                with open(wav, "wb") as f:
                    f.write(base64.b64decode(page.evaluate("m => audio(m)", avec_musique)))
                ok = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", muet, "-i", wav, "-c:v", "copy", "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-ar", "44100", "-c:a", "aac",
                                     "-b:a", "160k", "-shortest", "-movflags", "+faststart", os.path.join(a.sortie, fichier)]).returncode == 0
                os.remove(wav)
                if ok:
                    fichiers[cle] = fichier
            if a.son != "aucun":
                os.remove(muet)
            faites.append({"id": p["id"], "fichier": nom, "fichiers": fichiers, "analyse": info["analyse"]})
            decor = f", décor {info['analyse']['decor']}" if info["analyse"].get("decor") else ""
            print(f"{nom} ({info['analyse']['type']}, {info['analyse']['couleur']}{decor}) en {time.time() - debut:.0f} s", file=sys.stderr)
        navigateur.close()

    with open(os.path.join(a.sortie, "videos.json"), "w", encoding="utf-8") as f:
        json.dump({"jour": jour, "videos": faites}, f, ensure_ascii=False, indent=1)
    print(json.dumps({"jour": jour, "videos": [v["fichier"] for v in faites]}, ensure_ascii=False))


if __name__ == "__main__":
    main()
