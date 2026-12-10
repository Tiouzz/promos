# Promos du jour

Site : https://tiouzz.github.io/promos/

Chaque matin vers 6 h 47 (heure de Paris), GitHub Actions lance `tools/promos_du_jour.py`. Le script :
1. récupère les promos vêtements de plusieurs sources (voir plus bas) ;
2. garde les 30 meilleures, sans qu'une source dépasse la moitié de la liste ;
3. choisit la meilleure photo de chaque article (voir plus bas) ;
4. met à jour le site dans `docs/`.

- **Lancer à la main** : onglet Actions → « Promos du jour » → Run workflow.
- **Réglages** (marques prioritaires, nombre de promos, sources…) : `tools/config.json`.
- **Statuts** : « Vidéo faite » et « Écarter » sont gardés dans le navigateur de chaque appareil.

### Sources
- **Dealabs** (source principale, environ 40 à 50 articles mode par jour) : les flux RSS des rubriques mode, chaussures,
  accessoires et Nike, puis la page de chaque bon plan (température, ancien prix, code promo, photos). On respecte
  son `robots.txt` : pas de recherche, pas de paramètres de tri ou de filtre dans les adresses.
- **Flux de produits des réseaux d'affiliation** (Awin, Effinity, Kwanko, Impact…) : une fois inscrit comme éditeur
  et accepté par les marques, le réseau donne l'adresse d'un fichier (CSV ou XML) avec les produits en promo, leur
  prix, leur ancien prix, leur lien et leur photo sur fond blanc. Mettre cette adresse dans un secret GitHub
  (Settings → Secrets and variables → Actions) nommé `FLUX_AWIN` ou `FLUX_EFFINITY` (déjà déclarés dans
  `config.json` → `flux` ; on peut en ajouter d'autres). Seuls les articles des marques prioritaires avec au moins
  30 % de remise sont gardés. Bonus : les liens d'affiliation rapportent une commission (il faut alors l'indiquer
  dans les vidéos, par exemple « lien affilié »).
- **LNKD** (`"lnkd_actif": true`) : attention, son `robots.txt` demande aux robots de ne visiter aucune page du site.
  Pour l'arrêter : `"lnkd_actif": false` dans `config.json`.

Le site affiche un bouton de filtre par source présente ce jour-là. Si une source ne renvoie rien, le journal de
l'action l'indique (« source vide aujourd'hui »).

### Choix des photos (`tools/photos.py`)
Une photo portée (des jambes en jean avec les chaussures, un selfie en cabine…) peut prêter à confusion. Pour les
chaussures et les accessoires, le script cherche donc une photo du produit seul : d'abord le même modèle, dans le
même coloris, parmi les photos des bons plans des jours précédents (un catalogue gardé dans le cache de GitHub
Actions), sinon il recadre la photo sur le produit. Pour les vêtements, une photo portée est normale : il prend la
meilleure de celles qu'il a. Le tri est fait en local par un petit modèle d'IA (CLIP ViT-B/32, licence MIT, 90 Mo,
téléchargé une fois), sans service payant. Dans les données, `photo` vaut `produit`, `recadree` (avec `cadre`) ou
`portee` ; les compils choisissent d'abord les articles avec une photo qui montre bien le produit.

## Bouton « Prompt vidéo »
Sur chaque promo, il génère les instructions à coller dans les outils d'IA, adaptées au type d'article, à la personne (homme ou femme) et au décor :
1. **Image de départ** pour l'app Gemini, à faire avec les photos officielles du produit ;
2. **3 plans vidéo** (accroche, détail, dos) pour Google Flow ou Kling, en image → vidéo ;
3. **Prompt négatif** pour Kling ;
4. **Option directe** sans image de départ (Flow « Ingredients to video »), moins fidèle.

## Vidéos animées 2D / 3D (prototype)
`tools/videos.py` fabrique une vidéo MP4 verticale (1080x1920, 12 s, avec son) par promo, sans IA et sans service payant.
Déroulé : accroche choc dès la 1re seconde (« MARQUE À -36% ?! » + la vraie photo), le personnage marche en portant
l'article (type et couleur devinés depuis le titre et la photo), gros plan, il se retourne vers nous, puis il **lance**
le vrai produit qui remplit l'écran ou le **montre** dans sa main, prix barré, code promo et « Abonne-toi ».
L'animation est dessinée par `tools/video/anim.html` (ouvrir `anim.html?demo&style=3d&decor=plage&variante=lancer` dans un navigateur) ;
en 3D, le personnage et les décors viennent de `tools/video/monde3d.js` (Three.js, rendu WebGL logiciel : pas besoin de carte graphique).

- `--style` : `3d` (par défaut), `3d-toon` (3D façon dessin animé, avec contours), ou en 2D `flat`, `cartoon`, `croquis` (croquis de mode), `pixel`
- `--decor` (3D) : `rue`, `nuit`, `parc`, `neige` (marché de Noël), `plage`, `defile`, `studio`, `toits` ; vide = un décor différent
  pour chaque vidéo du jour, et ça tourne d'un jour à l'autre (les couleurs et la place des objets changent aussi d'une promo à l'autre)
- `--variante` : `lancer` ou `montrer` (vide = une sur deux)
- `--son` : `les2` (par défaut : une version avec musique + une version `-bruitages` sans musique, pour mettre un son TikTok),
  `musique`, `bruitages` ou `aucun`. Bruitages et musique sont synthétisés dans la page (Web Audio), rien n'est téléchargé.

```
pip install playwright pillow
python3 -m playwright install chromium
python3 tools/videos.py --racine docs --sortie videos --nombre 5 --style 3d
```
Il faut aussi ffmpeg. Compter environ 3 min par vidéo en 3D (20 s en 2D). Plusieurs vidéos sont fabriquées en même
temps (`--paralleles`, 3 par défaut sur une machine à 4 cœurs) : 3 vidéos 3D en 3 min au lieu de 9.
Polices (dans `tools/video/fonts`, avec leurs licences) : Anton, Inter, Bangers, Press Start 2P (SIL OFL) et Permanent Marker (Apache 2.0).
Three.js 0.187 (licence MIT) est dans `tools/video/lib/three.min.js`, construit avec
`npx esbuild lib/three-entree.js --bundle --minify --format=iife --global-name=THREE` à partir du paquet npm `three`.

### Compilation du jour avec le duo signature (`--format compil`)
Une seule vidéo d'**au moins 1 minute** avec plusieurs promos (4 par défaut, choisies variées : pas plus de 2 du même
type ni de la même marque), présentée par deux personnages toujours les mêmes, pour qu'on reconnaisse le compte au premier coup d'œil :
- **elle** : peau brun foncé, carré rose à frange festonnée et gros chignon avec chouchou jaune, boucles d'oreilles en forme d'étiquette de prix ;
- **lui** : peau claire à taches de rousseur, mèche bleue en vague, lunettes rondes jaunes, une boucle étiquette ;
- style « affiche imprimée » (`--style` est ignoré) : ombres en trame de points, contours prune, couleurs franches.

Déroulé (65,8 s pour 4 promos, chaque bulle reste au moins 1,6 s à l'écran pour avoir le temps de la lire) :
accroche de 4,4 s (« LES 4 MEILLEURES PROMOS DU JOUR », les produits en éventail,
la n°1 cachée, « LA N°1 EST À -62 % ! » (sa vraie remise), « RESTE JUSQU'À LA FIN ! »), puis un compte à rebours de la n°5 à la n°1
(la plus grosse remise). Chaque produit (14,1 s) : un rideau de cabine d'essayage s'ouvre (« N°4 »), entrée en tournant,
en défilant ou en sautant dans un nouveau décor, réaction de l'autre (« LA CLASSE ! »), gros plan, « C'EST COMBIEN ? »,
le vrai produit lancé ou montré, prix barré, « 40 € D'ÉCONOMIE » qui file dans le compteur, puis le suivant
s'avance (« ATTENDS, J'AI MIEUX ! ») et le rideau se ferme. Une barre de progression et le compteur « ÉCO » restent en haut.
Fin : « ABONNE-TOI », total économisé, « TOUS LES LIENS EN BIO ».

```
python3 tools/videos.py --racine docs --sortie videos --format compil
```
Sortie : `compil-AAAA-MM-JJ.mp4` (+ `compil-AAAA-MM-JJ-bruitages.mp4`). Les 1 975 images sont découpées en morceaux
rendus en même temps (`--paralleles`), puis recollés sans réencodage : environ 4 min 30 s sur une machine à 4 cœurs.
Sans `--ids`, les articles déjà montrés dans une compil des 7 derniers jours (liste gardée dans
`docs/data/videos_faites.json`) passent après les autres, et ceux dont la photo ne montre pas bien le produit
(chaussures portées non recadrées…) aussi.
Aperçu dans un navigateur : `anim.html?demo&compil`.

### Compil présentée par des personnalités (`--casting`)
À la place du duo signature, la compil peut être présentée par une ou deux personnalités fournies en images
(dossier `casting/`, mode d'emploi et prompt dans [`casting/LISEZMOI.md`](casting/LISEZMOI.md)). Les images sont animées
telles quelles, en 2D par-dessus les décors 3D : fond enlevé automatiquement, tête découpée au cou qui hoche et
s'incline, bouche qui s'ouvre quand elle parle, clignements des yeux, respiration, entrées en sautant, en glissant
ou en tournant, photo du produit brandie à côté d'elle, bulles avec ses répliques.

**Essayage** : quand la photo montre le vêtement seul sur un fond uni (haut, veste, robe, ensemble, pantalon ou
chaussures), la personnalité le porte. Il apparaît sur elle dans un éclat d'étincelles à la fin de son entrée,
découpé et posé sur son corps comme sur une poupée à habiller (avec un liseré blanc d'autocollant). Le gros plan se
cale sur le vêtement (les pieds pour des chaussures), puis la vraie photo s'envole depuis le vêtement. Pas
d'essayage, et la photo brandie à la place, quand la photo montre quelqu'un qui le porte (de la peau visible, un
mannequin coupé par le bord de la photo, des jambes sous un haut), plusieurs articles ou un fond chargé. Le duo
signature, lui, porte toujours le produit : même pièce, même couleur.

```
python3 tools/videos.py --racine docs --sortie videos --format compil --casting auto
```
- `auto` (par défaut) : les personnalités prévues cette semaine dans `casting/semaines.json`, sinon deux par semaine à tour de rôle ;
  sans aucun dossier, le duo signature ;
- `nom1,nom2` : ces dossiers-là (par exemple `_test-boss,_test-daronne`, deux personnages de test inventés) ;
- `aucun` : toujours le duo signature.
