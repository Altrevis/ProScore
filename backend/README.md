# ProScore — Back-end

API de l'application de paris sportifs en **jetons virtuels** (aucun argent réel).
Node.js ≥ 18, modules ES. Le front viendra plus tard et consommera cette API.

## Démarrage

```bash
cp .env.example .env   # puis renseigner les valeurs
npm install
npm run dev
```

## Arborescence

```
backend/
├── src/
│   ├── server.js            démarrage du serveur HTTP
│   ├── app.js               création de l'app : middlewares, routes, gestion d'erreurs
│   ├── routes.js            branche les routes de chaque module
│   ├── config/
│   │   ├── env.js           lecture et vérification des variables d'environnement
│   │   ├── gameRules.js     règles du jeu (recharge 50 jetons, bonus cote > 4, boost x2…)
│   │   └── index.js         point d'entrée de la config
│   ├── modules/             un dossier par domaine métier (voir tableau ci-dessous)
│   │   └── <module>/
│   │       ├── <module>.routes.js      URL et méthodes HTTP
│   │       ├── <module>.controller.js  lit la requête, appelle le service, renvoie la réponse
│   │       ├── <module>.service.js     règles métier
│   │       ├── <module>.repository.js  accès à la base de données
│   │       └── <module>.schemas.js     validation des entrées
│   ├── integrations/        services externes
│   │   ├── api-football/    client, cache, limiteur de requêtes, conversion des données
│   │   ├── oauth/           Google, Apple
│   │   ├── admob/           vérification des pubs récompensées
│   │   ├── push/            notifications (Firebase Cloud Messaging)
│   │   └── mailer/          envoi d'e-mails
│   ├── jobs/                tâches planifiées (voir plus bas)
│   ├── middlewares/         authentification, rôles, compte suspendu/en pause, validation, erreurs
│   ├── db/                  connexion, migrations, données de départ (seeds)
│   └── shared/              erreurs, logger, dates, constantes
└── tests/
    ├── unit/
    ├── integration/
    └── fixtures/            fausses réponses API-Football, jeux de données de test
```

## Modules et User Stories

| Module | EPIC | User Stories |
|---|---|---|
| `auth` | E6 Compte & profil | US18 compte e-mail, US19 âge, US31 Google/Apple, US32 connexion/déconnexion |
| `users` | E6 Compte & profil | US20 profil, US21 suppression du compte |
| `responsible-gaming` | E6 / E1 | US42 messages de prévention, US47 limite de temps, US48 pause volontaire |
| `matches` | E2 Statistiques | US8 matchs à venir sans compte |
| `odds` | E1 Système de paris | US3 cotes |
| `stats` | E2 Statistiques | US6 stats équipes, US7 taux de réussite, US41 probabilité vs cote |
| `bets` | E1 Système de paris | US1 parier, US2 combiné, US4 historique, US34 résolution auto (`settlement.service.js`), US37 bonus cote > 4 |
| `wallet` | E3 Monnaie virtuelle | US9 recharge hebdo, US10 solde, US38 jetons multiplex (`transactions.repository.js` = historique des mouvements) |
| `leaderboards` | E4 Classements | US12 général, US13 amis, US35 gain/perte de côtes, US36 reset hebdo, US44 classement des côtes, US45 récompenses |
| `progression` | E4 / E5 | US14 XP et niveaux, US40 succès et badges, US46 double vainqueur |
| `events` | E5 Événements | US15 jours spéciaux, US16 question de la semaine, US17 création d'événement, US39 série de connexion |
| `friends` | E7 Social | US22 ajouter des amis, US25 pronostics des amis |
| `leagues` | E7 Social | US23 ligue privée, US24 paramètres, US33 invitation par lien (`invitations.service.js`) |
| `ads` | E8 Publicité | US11 pub récompensée, US26 pubs non intrusives, US27 plafond, US49 blocage des pubs de jeux d'argent |
| `notifications` | E1 / E9 | US5 résultat des paris, rappels de prévention |
| `admin` | E9 Administration | US17 événements, US28 corriger un résultat, US29 alerte panne API, US30 suspendre un compte |

## Tâches planifiées (`src/jobs/`)

| Tâche | Rôle | US |
|---|---|---|
| `syncFixtures` | récupère les matchs et les résultats depuis API-Football | US8, US34 |
| `syncOdds` | récupère les cotes | US3 |
| `settleBets` | règle les paris des matchs terminés | US34, US35, US37 |
| `weeklyRefill` | crédite 50 jetons chaque semaine | US9 |
| `weeklyLeaderboardReset` | remet les classements à zéro | US36 |
| `weeklyRewards` | distribue les récompenses de fin de semaine | US45, US46 |
| `apiHealthCheck` | vérifie que l'API répond, alerte l'admin sinon | US29 |

## Conventions

- Un module ne lit pas la base d'un autre module : il appelle son **service**.
- La logique métier va dans les services, jamais dans les controllers ou les routes.
- Les valeurs du jeu (montants, bonus, plafonds) sont dans `config/gameRules.js`, pas en dur dans le code.
- Les clés et secrets sont uniquement dans `.env`, jamais dans le dépôt.
