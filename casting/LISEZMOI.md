# Casting : les personnalités qui présentent la compil

Chaque personnalité a son dossier ici, par exemple `casting/jean-dupont/`. Le programme anime l'image telle quelle
(mode « marionnette ») : le corps respire et se balance, la tête bouge, la bouche s'ouvre quand elle parle, les yeux
clignent, et elle saute, glisse ou tourne pour entrer dans chaque décor.

## Ce que contient un dossier

**Les images**, au choix :
- une seule `planche.png` : une grille 2 × 2 (en haut à gauche : normal ; en haut à droite : bouche ouverte ;
  en bas à gauche : yeux fermés ; en bas à droite : surpris) ;
- ou quatre images séparées : `base.png` (obligatoire), `bouche.png`, `yeux.png`, `surpris.png`.

Formats acceptés : png, jpg, jpeg, webp. Le fond doit être uni (le gris clair #E5E5E5 du prompt est idéal) ou
transparent : il est enlevé automatiquement. Il faut voir le personnage en entier, de face, les bras un peu écartés du corps
et le cou visible : la tête est découpée au niveau du cou pour pouvoir bouger.

**La fiche** `fiche.json` (facultative) :
```json
{
  "nom": "Jean Dupont",
  "genre": "h",
  "voix": 1.0,
  "taille": 1.0,
  "repliques": ["Ça, c'est une affaire !", "Je valide !", "Prix cassé !"]
}
```
- `nom` : affiché sur l'étiquette au début de la vidéo (sinon le nom du dossier) ;
- `genre` : `"f"` ou `"h"`, pour la hauteur de la voix par défaut ;
- `voix` : hauteur des petits bruits de voix (1 = grave, 1,5 = aigu) ;
- `taille` : 1 par défaut, 0,9 pour un personnage un peu plus petit que l'autre ;
- `repliques` : 3 à 5 phrases courtes (5 ou 6 mots maximum, pour tenir dans une bulle). Elles reviennent dans les
  réactions et les transitions, une fois sur deux.

## Qui présente quand

Par défaut (`--casting auto`), deux personnalités par semaine, chacune à son tour dans l'ordre alphabétique des dossiers.
Pour choisir soi-même, ajouter `casting/semaines.json` (semaine ISO → noms des dossiers) :
```json
{
  "2026-W51": ["jean-dupont", "marie-martin"],
  "2026-W52": ["marie-martin"]
}
```
Avec une seule personnalité, elle présente seule. Sans aucun dossier, la compil garde le duo signature en 3D.

Les dossiers qui commencent par `_` sont des tests (personnages inventés) : ils ne sont pris que si on les demande,
par exemple `--casting _test-boss,_test-daronne`. `--casting aucun` force le duo signature.

## Le prompt pour obtenir la planche

À joindre : l'image de style de référence et 1 à 3 photos nettes de la personnalité. Remplacer la tenue entre crochets.

```
Create a character sheet of the person in the attached photos, in exactly the same art style as the attached reference illustration: chibi bobblehead proportions (oversized, slightly square head about 40% of the total height, small stocky body, big shoes), thick dark outlines, soft painted cel shading, semi-realistic face with gently exaggerated features (nose, eyebrows, smile lines) so the person is instantly recognizable. Friendly and flattering, never mocking.

Layout: a 2x2 grid of four panels of equal size, separated by a wide empty gap, all on one solid flat light grey background (#E5E5E5). The four panels show the SAME character with exactly the same pose, the same size, the same position inside its panel, the same outfit and the same colors. Only the face changes:
- top left: eyes open looking at the camera, mouth closed, slight confident smile;
- top right: identical, but mouth open as if talking, showing a bit of the teeth;
- bottom left: identical, but eyes closed and relaxed as if blinking, mouth closed;
- bottom right: surprised, eyebrows raised, eyes wide open, mouth in an "O" shape.

Pose in every panel (very important, the character will be animated): standing straight, facing the camera, perfectly front view, symmetrical, feet slightly apart, arms hanging slightly away from the body (not touching the torso, not in pockets, not crossed), hands open and relaxed, head straight (not tilted), neck clearly visible, hair and accessories not covering the neck or the shoulders.
Outfit: [TENUE HABITUELLE DE LA PERSONNE].

In each panel the whole character is visible from head to toe, centered, with empty margin all around, nothing cropped, nothing touching the other panels.
No text, no labels, no numbers, no borders, no frames, no floor, no shadow under the feet, no other object. Vertical image, highest resolution possible.
```

Si les 4 versions ne sont pas identiques (pose, taille, tenue), régénérer l'image : la tête qui change d'expression
ne tomberait pas juste sur le corps.
