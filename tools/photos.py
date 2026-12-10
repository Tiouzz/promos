#!/usr/bin/env python3
"""Choix de la meilleure photo de chaque article : le produit seul plutôt qu'une photo portée.

Pour les chaussures et les accessoires, une photo portée (jambes en jean, selfie…) prête à confusion. Dans ce cas :
  1. on cherche le même modèle, photographié seul, dans le catalogue local (les photos des bons plans des jours
     précédents) ; on compare la photo recadrée sur le produit, pour garder le bon coloris ;
  2. sinon, on recadre la photo sur le produit ;
  3. sinon, on garde la photo, marquée « portée » (les vidéos choisissent alors d'autres articles en priorité).
Pour les vêtements, une photo portée est normale : on prend seulement la meilleure parmi celles qu'on a.

Tout tourne en local, sans service payant : modèle CLIP ViT-B/32 (OpenAI, licence MIT), version ONNX quantifiée
(Xenova/clip-vit-base-patch32, environ 90 Mo, téléchargée une fois dans le cache). Les phrases qui décrivent
chaque cas sont déjà converties en vecteurs dans photos_textes.json (python3 tools/photos.py --textes les refait).
Nécessite : pip install onnxruntime numpy pillow. Sans eux, la collecte marche comme avant, sans ce tri.
"""
import base64
import io
import json
import os
import re
import sys
import time
import unicodedata
import urllib.request

ICI = os.path.dirname(os.path.abspath(__file__))
REVISION = "6b7c523703ae26e39be4b03774966f8571c7f523"
DEPOT = f"https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/{REVISION}/"
CACHE = os.environ.get("PROMOS_CACHE") or os.path.join(os.path.expanduser("~"), ".cache", "promos")
TEXTES = os.path.join(ICI, "photos_textes.json")
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"

# ce que l'on montre : pour ces types, une photo portée ne va pas
PRODUIT_SEUL = {"chaussures", "sac", "bonnet", "casquette", "echarpe", "accessoire"}
NOMS = {
    "chaussures": "shoes", "veste": "a jacket", "haut": "a sweater or a shirt", "bas": "trousers",
    "ensemble": "a tracksuit", "robe": "a dress", "sac": "a bag", "bonnet": "a beanie", "casquette": "a cap",
    "echarpe": "a scarf", "accessoire": "an accessory",
}
AUTRES = {"jeans": "a photo of jeans", "sol": "a photo of a street pavement", "main": "a photo of a person's hand",
          "jambes": "a photo of legs", "mur": "a photo of a wall", "visage": "a photo of a face",
          "pull": "a photo of a sweater", "parquet": "a photo of a floor"}


def phrases(t):
    n = NOMS[t]
    seul = [f"a product photo of {n} alone on a plain background", f"a photo of {n} alone, no person"]
    porte = [f"a photo of a person wearing {n}", "a mirror selfie of a person",
             "a lifestyle street photo of a person wearing an outfit"]
    if t == "chaussures":
        porte.append("a photo of a person's legs and feet wearing shoes")
    objet = [f"a close-up photo of {n}", f"a photo of {n}"]
    sauf = {"haut": {"pull"}, "bas": {"jeans", "jambes"}, "ensemble": {"pull", "jambes"}, "echarpe": {"pull"}}.get(t, set())
    autres = [v for k, v in AUTRES.items() if k not in sauf]
    return seul, porte, objet, autres


def type_article(titre):
    t = unicodedata.normalize("NFKD", titre.lower()).encode("ascii", "ignore").decode()
    R = lambda m: re.search(r"\b(" + m + r")\b", t)
    if R("baskets?|sneakers?|chaussures?|bottes?|bottines?|boots|mocassins?|derbys?|sandales?|claquettes?|mules?|"
         "air max|air force|dunk|samba|gazelle|superstar|campus|wallabee|stan smith|550|9060|1906r?|2002r|530|574|"
         "p6000|v2k|gel-?\\w*|forum|spezial|handball|old skool|chuck|clogs?|uggs?"):
        return "chaussures"
    if R("ensemble|survetement|tracksuit"):
        return "ensemble"
    if R("sac|sacoche|banane|tote|sac a dos|backpack"):
        return "sac"
    if R("bonnets?") and not R("echarpe|coffret"):
        return "bonnet"
    if R("casquettes?|bob"):
        return "casquette"
    if R("echarpes?|snood|coffret"):
        return "echarpe"
    if R("gants?|moufles?|ceintures?|lunettes|montres?|chaussettes|bijoux|portefeuilles?"):
        return "accessoire"
    if R("veste|doudoune|parka|manteau|blouson|coupe-vent|polaire|gilet|anorak|trench|bomber|softshell|puffer"):
        return "veste"
    if R("robe"):
        return "robe"
    if R("pantalons?|jeans?|shorts?|joggings?|leggings?|chinos?|cargos?|bermudas?|jupes?"):
        return "bas"
    if R("pull|sweat|hoodie|t-?shirts?|tee-?shirts?|tee|polo|chemise|cardigan|maille|col roule|maillot|top|debardeur|1/4 zip|half zip"):
        return "haut"
    # « Marque Modèle » sans mot de vêtement : une marque de baskets suivie d'un nom de modèle → des chaussures
    if R(MARQUES_BASKETS) and R(r"\d{3,4}[a-z]{0,2}|p6000|v2k|v5|rnr|initiator|wallabee|air ?max|air ?force|dunk|jordan|samba|gazelle|"
                             r"spezial|campus|superstar|stan smith|forum|old skool|chuck|suede|club c|gel-?\w*|kayano|speedcat|"
                             r"cortez|blazer|pegasus|vomero|grid|premier|road|legacy|runner|racer|xt-?\d+|speedcross"):
        return "chaussures"
    return None                                    # incertain : la photo tranchera


MARQUES_BASKETS = (r"new balance|asics|vans|converse|salomon|reebok|nike|adidas|puma|veja|hoka|on running|saucony|diadora|"
                   r"le coq|fila|clarks|timberland|dr\.? ?martens|onitsuka|mizuno|k-swiss|autry")


# ---------------------------------------------------------------- modèle
class Clip:
    def __init__(self):
        import numpy as np
        import onnxruntime as ort
        self.np = np
        chemin = os.path.join(CACHE, f"clip-{REVISION[:8]}-vision.onnx")
        if not os.path.exists(chemin):
            os.makedirs(CACHE, exist_ok=True)
            telecharge_fichier(DEPOT + "onnx/vision_model_quantized.onnx", chemin)
        o = ort.SessionOptions()
        o.log_severity_level = 3
        self.v = ort.InferenceSession(chemin, o, providers=["CPUExecutionProvider"])
        tx = json.load(open(TEXTES, encoding="utf-8"))
        self.t = {k: np.frombuffer(base64.b64decode(v), np.float16).astype(np.float32) for k, v in tx["textes"].items()}
        self.moy = np.array([0.48145466, 0.4578275, 0.40821073], np.float32)
        self.ect = np.array([0.26862954, 0.26130258, 0.27577711], np.float32)

    def _prep(self, im, carre):
        from PIL import Image
        np = self.np
        im = im.convert("RGB")
        w, h = im.size
        if carre:                                  # toute l'image, complétée par la couleur de ses bords
            a = np.asarray(im)
            bord = np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]]).mean(0)
            s = max(w, h)
            c = Image.new("RGB", (s, s), tuple(int(x) for x in bord))
            c.paste(im, ((s - w) // 2, (s - h) // 2))
            im = c
        else:
            s = min(w, h)
            im = im.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s))
        x = (np.asarray(im.resize((224, 224), Image.BICUBIC), np.float32) / 255 - self.moy) / self.ect
        return x.transpose(2, 0, 1)

    def vecteurs(self, ims, carre=True):
        np = self.np
        out = []
        for i in range(0, len(ims), 32):
            x = np.stack([self._prep(im, carre) for im in ims[i:i + 32]])
            e = self.v.run(None, {"pixel_values": x})[0]
            out.append(e / np.linalg.norm(e, axis=1, keepdims=True))
        return np.concatenate(out) if out else np.zeros((0, 512), np.float32)

    def probas(self, e, groupes):
        """Probabilité de chaque groupe de phrases (somme sur ses phrases), image par image."""
        np = self.np
        toutes = [p for g in groupes for p in g]
        T = np.stack([self.t[p] for p in toutes])
        s = 100 * e @ T.T
        p = np.exp(s - s.max(1, keepdims=True))
        p /= p.sum(1, keepdims=True)
        out, i = [], 0
        for g in groupes:
            out.append(p[:, i:i + len(g)].sum(1))
            i += len(g)
        return out

    def seul(self, e, t):
        s, p, _, _ = phrases(t)
        return self.probas(e, [s, p])[0]

    def cadre(self, im, t):
        """Le carré de l'image qui ressemble le plus au produit : (x0, y0, x1, y1) en fractions, score, vecteur."""
        np = self.np
        w, h = im.size
        m = min(w, h)
        boites = []
        for f in (.32, .45, .6, .8):
            s = int(m * f)
            pas = max(1, s // 3)
            for y in range(0, h - s + 1, pas):
                for x in range(0, w - s + 1, pas):
                    boites.append((x, y, x + s, y + s))
        e = self.vecteurs([im.crop(b) for b in boites], carre=False)
        _, _, objet, autres = phrases(t)
        sc = self.probas(e, [objet, autres])[0]
        aire = np.array([(b[2] - b[0]) / m for b in boites])
        i = int(np.argmax(sc + .15 * aire))
        x0, y0, x1, y1 = boites[i]
        return (round(x0 / w, 4), round(y0 / h, 4), round(x1 / w, 4), round(y1 / h, 4)), float(sc[i]), e[i]


def telecharge_fichier(url, chemin):
    tmp = chemin + ".part"
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=120) as r, open(tmp, "wb") as f:
        while True:
            b = r.read(1 << 20)
            if not b:
                break
            f.write(b)
    os.replace(tmp, chemin)


def image(url):
    from PIL import Image
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = r.read(8 << 20)
    return Image.open(io.BytesIO(data)).convert("RGB")


# ---------------------------------------------------------------- catalogue local
MOTS_VIDES = {"chaussures", "chaussure", "baskets", "basket", "sneakers", "homme", "femme", "mixte", "unisexe", "taille",
              "tailles", "pointures", "noir", "noire", "blanc", "blanche", "gris", "grise", "beige", "bleu", "rouge",
              "vert", "marron", "plusieurs", "coloris", "modeles", "code", "promo", "pour", "avec", "sans", "bon", "plan"}


def mots_modele(titre, marque=""):
    t = unicodedata.normalize("NFKD", f"{titre}".lower()).encode("ascii", "ignore").decode()
    m = {w for w in re.findall(r"[a-z0-9]+", unicodedata.normalize("NFKD", marque.lower()).encode("ascii", "ignore").decode())}
    return {w for w in re.findall(r"[a-z0-9]+", t) if (len(w) > 2 or w.isdigit()) and w not in MOTS_VIDES and w not in m}


class Catalogue:
    def __init__(self, chemin, jours=60, max_n=4000):
        self.chemin, self.jours, self.max_n = chemin, jours, max_n
        try:
            self.l = json.load(open(chemin, encoding="utf-8"))
        except (OSError, ValueError):
            self.l = []
        limite = time.time() - jours * 86400
        self.l = [x for x in self.l if x.get("date", 0) >= limite]

    def ajoute(self, np, d, t, e):
        if any(x["id"] == d["id"] for x in self.l):
            return
        self.l.append({"id": d["id"], "titre": d["titre"], "marque": d.get("marque", ""), "type": t,
                       "image": d.get("images_src", [d.get("image_src")])[0], "date": int(time.time()),
                       "v": base64.b64encode(e.astype(np.float16).tobytes()).decode()})

    def cherche(self, np, d, t, e, seuil):
        """Le même modèle (mêmes mots de modèle, même marque) photographié seul, le plus ressemblant."""
        mm = mots_modele(d["titre"], d.get("marque", ""))
        if not mm:
            return None, 0
        meilleur, sm = None, seuil
        for x in self.l:
            if x["type"] != t or x["id"] == d["id"]:
                continue
            mx = mots_modele(x["titre"], x.get("marque", ""))
            commun = mm & mx
            if not commun or not any(w.isdigit() or len(w) >= 4 for w in commun):
                continue
            if d.get("marque") and d["marque"].lower() not in x["titre"].lower():
                continue
            s = float(np.frombuffer(base64.b64decode(x["v"]), np.float16).astype(np.float32) @ e)
            if s > sm:
                meilleur, sm = x, s
        return meilleur, sm

    def enregistre(self):
        os.makedirs(os.path.dirname(self.chemin) or ".", exist_ok=True)
        self.l = sorted(self.l, key=lambda x: -x["date"])[:self.max_n]
        with open(self.chemin, "w", encoding="utf-8") as f:
            json.dump(self.l, f, ensure_ascii=False)


# ---------------------------------------------------------------- choix
def choisir_photos(choix, tous, warn=print, catalogue=None):
    """Pour chaque article choisi : image, cadre éventuel et nature de la photo (produit, recadree, portee).
    tous : tous les bons plans collectés (leurs photos de produit seul enrichissent le catalogue)."""
    try:
        clip = Clip()
    except Exception as e:
        warn(f"photos : tri impossible ({e}) ; on garde les photos d'origine")
        return False
    np = clip.np
    cat = Catalogue(catalogue or os.path.join(CACHE, "catalogue.json"))
    vecs = {}

    def vec(url):
        if url not in vecs:
            try:
                vecs[url] = (image(url), None)
            except Exception as e:
                warn(f"photo {url[:80]} : {e}")
                vecs[url] = (None, None)
        return vecs[url][0]

    # 1. le catalogue apprend les photos de produit seul du jour (chaussures et accessoires)
    for d in tous:
        t = type_article(d["titre"]) or ""
        if t not in PRODUIT_SEUL or not d.get("images_src") or d.get("source") == "LNKD":
            continue
        im = vec(d["images_src"][0])
        if im is None:
            continue
        e = clip.vecteurs([im])
        if clip.seul(e, t)[0] >= .8:                 # photo entière : le produit la remplit déjà
            cat.ajoute(np, d, t, e[0])
    # 2. la meilleure photo de chaque article retenu
    types = list(NOMS)
    for d in choix:
        t = type_article(d["titre"])
        urls = [u for u in (d.get("images_src") or [d.get("image_src")]) if u][:4]
        ims = [(u, vec(u)) for u in urls]
        ims = [(u, im) for u, im in ims if im is not None]
        if not ims:
            d["type_article"] = t or "haut"
            continue
        e = clip.vecteurs([im for _, im in ims])
        if t is None:                              # le titre ne dit pas ce que c'est : on regarde la photo
            pt = clip.probas(e[:1], [[f"a photo of {NOMS[k]}"] for k in types])
            t = types[int(np.argmax([x[0] for x in pt]))]
        d["type_article"] = t
        sl = clip.seul(e, t)
        i = int(np.argmax(sl))
        d["image_src"] = ims[i][0]
        d["photo"] = "produit" if sl[i] >= .5 else "portee"
        d["photo_seul"] = round(float(sl[i]), 3)      # certitude que la photo montre le produit seul (essayage des vidéos)
        if d["photo"] == "produit" or t not in PRODUIT_SEUL:
            continue
        boite, sc, ec = clip.cadre(ims[i][1], t)
        x, sim = cat.cherche(np, d, t, ec, .74)
        if x:
            d["image_src"], d["photo"], d["photo_de"], d["photo_seul"] = x["image"], "produit", x["id"], .8
        elif sc >= .75:
            d["photo"], d["cadre"] = "recadree", list(boite)
    cat.enregistre()
    return True


# ---------------------------------------------------------------- phrases → vecteurs (une fois)
def refait_textes():
    import numpy as np
    import onnxruntime as ort
    from tokenizers import Tokenizer
    os.makedirs(CACHE, exist_ok=True)
    mt, tk = os.path.join(CACHE, f"clip-{REVISION[:8]}-texte.onnx"), os.path.join(CACHE, f"clip-{REVISION[:8]}-tokenizer.json")
    for nom, chemin in (("onnx/text_model_quantized.onnx", mt), ("tokenizer.json", tk)):
        if not os.path.exists(chemin):
            telecharge_fichier(DEPOT + nom, chemin)
    toutes = sorted({p for t in NOMS for g in phrases(t) for p in g})
    tok, s = Tokenizer.from_file(tk), ort.InferenceSession(mt, providers=["CPUExecutionProvider"])
    ids = np.full((len(toutes), 77), 49407, np.int64)
    for i, e in enumerate(tok.encode_batch(toutes)):
        ids[i, :min(77, len(e.ids))] = e.ids[:77]
    v = s.run(None, {"input_ids": ids})[0]
    v /= np.linalg.norm(v, axis=1, keepdims=True)
    with open(TEXTES, "w", encoding="utf-8") as f:
        json.dump({"modele": f"Xenova/clip-vit-base-patch32@{REVISION}",
                   "textes": {p: base64.b64encode(v[i].astype(np.float16).tobytes()).decode() for i, p in enumerate(toutes)}},
                  f, ensure_ascii=False, indent=0)
    print(f"{len(toutes)} phrases → {TEXTES}")


if __name__ == "__main__":
    if "--textes" in sys.argv:
        refait_textes()
    else:
        print(__doc__)
