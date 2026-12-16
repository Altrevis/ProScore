# ParisLab — banc d'essai de l'API-Football v3

Base de site de paris sportifs (**argent fictif**) conçue pour explorer l'[API-Football v3](https://www.api-football.com/documentation-v3)
de fond en comble **avec le plan gratuit** (100 requêtes/jour, ~10/minute, saisons limitées).

Aucune dépendance : Node.js ≥ 18 suffit (testé avec Node 22).

## Démarrage

```bash
cp .env.example .env        # puis collez votre clé dans API_FOOTBALL_KEY
npm start                   # → http://127.0.0.1:3000
```

La clé se récupère sur https://dashboard.api-football.com après inscription (plan gratuit).
Si votre clé vient de RapidAPI, mettez `API_PROVIDER=rapidapi`.

**Premier réflexe conseillé** : page *Quota & diagnostic* → *Lancer les tests cochés*.
Une douzaine de requêtes suffit pour savoir ce que votre clé peut réellement faire (saisons, dates, `last`/`next`, cotes, live…).

## Ce que contient le site

| Page | Endpoints utilisés |
|---|---|
| **Matchs** (par jour) | `fixtures?date=`, `odds?date=` (paginé), `standings` (cotes modèle) |
| **En direct** | `fixtures?live=all`, `odds/live` |
| **Fiche match** | `fixtures?id=` (inclut events, lineups, statistics, players), `odds?fixture=`, `odds/live`, `predictions`, `fixtures/headtohead`, `injuries`, `fixtures/events|lineups|statistics|players` |
| **Compétitions** | `countries`, `leagues` (search, country, current) |
| **Compétition** | `leagues?id=` (saisons + couverture), `standings`, `fixtures?league&season` (toute la saison en 1 requête), `players/topscorers|topassists|topyellowcards|topredcards`, `teams`, `injuries`, `fixtures/rounds`, `odds?league&season` |
| **Équipe** | `teams?id=`, `fixtures?team&season`, `teams/statistics`, `players/squads`, `coachs`, `transfers`, `injuries`, `leagues?team`, `teams/seasons` |
| **Joueur** | `players?id&season`, `players/seasons`, `players/teams`, `trophies`, `sidelined`, `transfers`, `players/profiles` |
| **Cotes** | `odds` (recherche), `odds/bookmakers`, `odds/bets`, `odds/live/bets`, `odds/live`, `odds/mapping` |
| **Recherche** | `teams`, `leagues`, `players/profiles`, `coachs`, `venues` (paramètre `search`) |
| **Explorateur API** | **les 39 endpoints**, formulaire par paramètre, champ libre, JSON en arbre/brut, en-têtes de quota, commande curl |
| **Quota & diagnostic** | `status`, compteurs, restrictions apprises, cache, journal des appels |
| **Mes paris** | `fixtures?ids=` (20 matchs par requête) pour régler les paris |

Sous chaque bloc de données : la requête exacte, sa provenance (cache ou API, coût) et un lien pour la rejouer dans l'explorateur.

## Comment le quota gratuit est préservé

- **Proxy local avec cache disque** (`data/cache/`) et durée de vie par type de donnée :
  match terminé ou saison passée = 30 j / 7 j, référentiels = 7 j, cotes = 3 h, live = 60 s…
  L'ordre des paramètres n'influe pas sur la clé de cache.
- **Blocs secondaires à la demande** : un bouton « Charger (≈ 1 requête) », sauf si la réponse est déjà en cache (affichée gratuitement).
  Option « chargement auto » dans les réglages.
- **Limiteur** de N requêtes par minute glissante (les appels en trop attendent au lieu d'échouer).
- **Réserve quotidienne** : en dessous de N requêtes restantes, le serveur refuse les nouveaux appels (sauf « Ignorer la réserve » dans l'explorateur).
- **Mode hors-ligne** : ne sert que le cache, 0 requête.
- **Dédoublonnage** des requêtes identiques simultanées.
- Une saison complète de calendrier = 1 requête ; le règlement des paris regroupe 20 matchs par requête.

## Le plan gratuit et l'horloge de simulation

Le plan gratuit n'ouvre en général que certaines saisons passées. Le serveur **lit les messages d'erreur** de l'API
(« … try from 2021 to 2023 », « … the Next parameter ») et retient la plage autorisée.
Le site s'en sert pour choisir la saison par défaut et propose de passer en **simulation** :

1. ⏱ en haut → choisir une date dans une saison accessible (ou bouton « Simuler une date de la saison X »).
2. Les résultats des matchs postérieurs à cette date sont **masqués** : on peut parier dessus.
3. Les cotes bookmakers n'existent pas pour de vieux matchs (fenêtre de ~14 jours d'après la doc), d'où deux sources de **cotes synthétiques** :
   - *Prédictions* : pourcentages de `/predictions` + marge ;
   - *Modèle maison* : points par match tirés de `/standings` + avantage du terrain (1 requête pour toute une compétition).
4. *Mes paris* → +1 j → *Vérifier les résultats* : les paris sont réglés sur les vrais scores.

## Paris

- Simple ou combiné, solde fictif de 1 000 € (stocké dans le navigateur).
- Règlement automatique : 1X2, double chance, les deux équipes marquent, plus/moins de buts (match et 1re mi-temps),
  score exact, vainqueur de chaque mi-temps, pair/impair, total par équipe, remboursé si nul. Règlement sur le score à 90 min.
- Tous les autres marchés de l'API restent jouables ; on les règle à la main (✓ / ✗ / ↩) dans *Mes paris*.
- Match annulé, abandonné ou attribué sur tapis vert : sélection remboursée.

## Architecture

```
server/            proxy Node sans dépendance
  server.js        HTTP : /api/* (proxy), /local/* (quota, réglages, cache, journal), fichiers statiques
  apiClient.js     cache → garde-fous → limiteur → API ; lecture des en-têtes x-ratelimit-*
  ttl.js           durée de vie du cache par endpoint
  state.js         quota, réglages, restrictions apprises (data/state.json), journal (data/calls.json)
public/            SPA en modules ES, sans build
  js/catalog.js    catalogue des endpoints et paramètres (explorateur)
  js/odds.js       carnet de cotes (bookmaker, live, prédictions, modèle)
  js/settle.js     règlement des paris
  js/clock.js      horloge de simulation, masquage des résultats
  js/views/*.js    une page par fichier
```

La clé API reste côté serveur. Le serveur écoute sur 127.0.0.1 et refuse les requêtes venant d'un autre site.

Variables `.env` : `API_FOOTBALL_KEY`, `API_PROVIDER`, `PORT`, `HOST`, `RATE_PER_MINUTE`, `DAILY_RESERVE`,
`DATA_DIR` (emplacement du cache et de l'état), `API_BASE_URL` (pour pointer vers une autre URL, ex. un serveur de test).

## À savoir

- La documentation officielle bloque les lecteurs automatiques. Le catalogue des endpoints a donc été rédigé d'après la doc v3 connue,
  sans pouvoir la relire. Si un paramètre a changé, le champ libre de l'explorateur le transmet tel quel, et les erreurs de l'API s'affichent en clair.
- L'ID des ligues populaires (61 Ligue 1, 39 Premier League…) et les exemples (équipe 85, joueur 276) sont des valeurs courantes de l'API, à vérifier avec votre clé.
- Le quota est supposé repartir à zéro à 00:00 UTC ; les en-têtes de l'API restent la référence.
- Les cotes synthétiques sont indicatives : un classement de fin de saison « connaît » l'avenir.
