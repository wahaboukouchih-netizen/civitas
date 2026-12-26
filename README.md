# Hémiclair

Application citoyenne d'information politique : les votes de l'Assemblée nationale et du Parlement européen, et l'actualité politique, présentés simplement.

## Comment ça marche

- `index.html` : l'application, qui marche sur téléphone et sur ordinateur et peut s'installer comme une appli.
- `data/data.json` : les données affichées.
- `scripts/update.mjs` : le robot qui récupère les nouvelles données.
- `.github/workflows/mise-a-jour.yml` : lance le robot chaque nuit vers 5 h 30 (heure de Paris en hiver).

## Sources

- Scrutins de l'Assemblée nationale : open data officiel (data.assemblee-nationale.fr).
- Votes du Parlement européen : HowTheyVote.eu.
- Actualité : flux RSS des médias listés dans `FEEDS` dans `scripts/update.mjs`. On affiche seulement le titre et le lien vers l'article.

Si une source ne répond pas, le robot garde les données de la veille pour cette section.

## Réglages

Dans `config.js`, mettez `github: "votre-nom/civitas"` : le bouton bug ouvrira alors un signalement sur GitHub.

## Ajouter un résumé écrit à la main

Dans `data/data.json`, sur un vote, modifiez `brief` et ajoutez `"manual": true`. Le robot ne l'écrasera plus.

## Onglet Justice : ajouter une décision

Les décisions sont saisies à la main dans `data/justice.json`, après vérification à la source (décision publiée, Judilibre, Légifrance ou article de presse citant la décision). Le robot ne touche jamais à ce fichier.

```json
{
 "partis": { "Nom du parti": { "elus": 120 } },
 "decisions": [
  {
   "personne": "Prénom Nom",
   "parti": "Nom du parti",
   "mandat": "député",
   "motif": "Détournement de fonds publics",
   "date": "2025-03-12",
   "juridiction": "Cour d'appel de Paris",
   "peine": "2 ans avec sursis, 5 ans d'inéligibilité",
   "statut": "definitive",
   "source_url": "https://...",
   "source_label": "Arrêt de la cour d'appel",
   "verifie_le": "2026-11-30"
  }
 ]
}
```

`statut` vaut `definitive`, `appel`, `cassation` ou `relaxe`. Pour une décision non définitive, l'appli rappelle automatiquement la présomption d'innocence. Pensez à mettre le statut à jour en cas d'appel, de cassation ou de relaxe.

`partis` est facultatif : s'il est rempli avec le nombre d'élus, le graphique propose aussi la vue « pour 100 élus ».

## Onglet À venir

- Prochaines séances : ordre du jour officiel de l'Assemblée (open data « Agenda »), pour les trois semaines à venir. Les points qui annoncent un vote sont signalés.
- Pétitions : pétitions ouvertes sur petitions.assemblee-nationale.fr, les plus signées d'abord.

## Mon député

Le robot crée `data/deputes.json` : la liste des députés en exercice (département, circonscription, groupe) et leur position sur chacun des derniers scrutins gardés. Dans l'appli, chacun choisit son département puis son député ; le choix reste sur l'appareil. Le vote du député s'affiche aussi sur la page de chaque scrutin.

## Partager un vote en vidéo

Sur la page d'un vote, « Partager en vidéo » fabrique une vidéo verticale d'environ 9 secondes, sans son. Tout se fait sur l'appareil, rien n'est envoyé. Si le navigateur ne sait pas créer de vidéo, l'appli propose une image. L'adresse écrite sur la vidéo se règle avec `site` dans `config.js`.
