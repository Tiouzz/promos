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
