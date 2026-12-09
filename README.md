# Promos du jour

Site : https://tiouzz.github.io/promos/

Chaque matin vers 6 h 47 (heure de Paris), GitHub Actions lance `tools/promos_du_jour.py`. Le script :
1. récupère les promos vêtements chez LNKD (lnkd-linkdeal.fr) et Dealabs (rubriques mode, chaussures, sport) ;
2. garde les 20 meilleures ;
3. met à jour le site dans `docs/`.

- **Lancer à la main** : onglet Actions → « Promos du jour » → Run workflow.
- **Réglages** (marques prioritaires, nombre de promos, sources…) : `tools/config.json`.
- **Statuts** : « Vidéo faite » et « Écarter » sont gardés dans le navigateur de chaque appareil.

## Bouton « Prompt vidéo »
Sur chaque promo, il génère les instructions à coller dans les outils d'IA, adaptées au type d'article, à la personne (homme ou femme) et au décor :
1. **Image de départ** pour l'app Gemini, à faire avec les photos officielles du produit ;
2. **3 plans vidéo** (accroche, détail, dos) pour Google Flow ou Kling, en image → vidéo ;
3. **Prompt négatif** pour Kling ;
4. **Option directe** sans image de départ (Flow « Ingredients to video »), moins fidèle.

## Vidéos animées 2D (prototype)
`tools/videos.py` fabrique une vidéo MP4 verticale (1080x1920, 12 s, avec son) par promo, sans IA et sans service payant.
Déroulé : accroche choc dès la 1re seconde (« MARQUE À -36% ?! » + la vraie photo), le personnage marche en portant
l'article (type et couleur devinés depuis le titre et la photo), gros plan, il se retourne vers nous, puis il **lance**
le vrai produit qui remplit l'écran ou le **montre** dans sa main, prix barré, code promo et « Abonne-toi ».
L'animation est dessinée par `tools/video/anim.html` (ouvrir `anim.html?demo&style=cartoon&variante=lancer` dans un navigateur).

- `--style` : `flat`, `cartoon` (par défaut), `croquis` (croquis de mode) ou `pixel`
- `--variante` : `lancer` ou `montrer` (vide = une sur deux)
- `--son` : `les2` (par défaut : une version avec musique + une version `-bruitages` sans musique, pour mettre un son TikTok),
  `musique`, `bruitages` ou `aucun`. Bruitages et musique sont synthétisés dans la page (Web Audio), rien n'est téléchargé.

```
pip install playwright pillow
python3 -m playwright install chromium
python3 tools/videos.py --racine docs --sortie videos --nombre 5 --style cartoon
```
Il faut aussi ffmpeg. Polices (dans `tools/video/fonts`, avec leurs licences) : Anton, Inter, Bangers, Press Start 2P
(SIL OFL) et Permanent Marker (Apache 2.0).
