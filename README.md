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
`tools/videos.py` fabrique une vidéo MP4 verticale (1080x1920, 13 s, sans son) par promo, sans IA et sans service payant :
accroche avec la vraie photo et le pourcentage, deux personnages dessinés qui marchent dans la rue en portant l'article
(type et couleur devinés depuis le titre et la photo), puis le prix barré, le code promo et « Abonne-toi ».
L'animation est dessinée par `tools/video/anim.html` (ouvrir `anim.html?demo` dans un navigateur pour la voir tourner).

```
pip install playwright pillow
python3 -m playwright install chromium
python3 tools/videos.py --racine docs --sortie videos --nombre 5
```
Il faut aussi ffmpeg. Polices : Anton et Inter (licence SIL OFL, dans `tools/video/fonts`).
