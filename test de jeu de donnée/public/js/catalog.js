/**
 * Catalogue des endpoints de l'API-Football v3 utilisé par l'explorateur.
 * Rédigé d'après la documentation publique v3 ; si un paramètre manque ou a changé,
 * utilisez le champ "paramètres supplémentaires" de l'explorateur : tout est transmis tel quel.
 */
const G = {
  ref: 'Compte & référentiels',
  comp: 'Compétitions',
  team: 'Équipes & stades',
  fix: 'Matchs',
  ply: 'Joueurs & staff',
  odds: 'Cotes',
};
export const GROUPS = Object.values(G);

const P = (name, type, desc = '', extra = {}) => ({ name, type, desc, ...extra });
const BOOL = { options: ['true', 'false'] };
const TZ = P('timezone', 'string', 'Fuseau horaire (voir /timezone), ex : Europe/Paris');
const SEASON = (req = false) => P('season', 'int', 'Saison, année de début (YYYY), ex : 2023 pour 2023-2024', { req });
const LEAGUE = (req = false) => P('league', 'int', 'ID de la compétition (ex : 61 Ligue 1, 39 Premier League)', { req });
const TOP = (what) => ({
  group: G.comp,
  desc: `Top 20 des joueurs (${what}) d'une compétition pour une saison.`,
  params: [LEAGUE(true), SEASON(true)],
  example: { league: 61, season: 2023 },
});

export const CATALOG = [
  /* ----- Compte & référentiels ----- */
  { path: 'status', group: G.ref, desc: "Compte, abonnement et consommation du jour (requests.current / limit_day). D'après la doc, cet appel ne compte pas dans le quota.", params: [] },
  { path: 'timezone', group: G.ref, desc: 'Liste des fuseaux horaires acceptés par le paramètre timezone.', params: [] },
  {
    path: 'countries',
    group: G.ref,
    desc: 'Pays disponibles (nom, code, drapeau).',
    params: [P('name', 'string', 'Nom exact, ex : France'), P('code', 'string', 'Code pays, ex : FR, GB'), P('search', 'string', '3 caractères minimum')],
    example: { search: 'fra' },
  },

  /* ----- Compétitions ----- */
  {
    path: 'leagues',
    group: G.comp,
    entity: 'league',
    desc: 'Compétitions avec toutes leurs saisons et la couverture (coverage) de chaque saison : events, lineups, stats, standings, players, injuries, predictions, odds.',
    params: [
      P('id', 'int', 'ID de la compétition'),
      P('name', 'string', 'Nom'),
      P('country', 'string', 'Nom du pays'),
      P('code', 'string', 'Code pays'),
      SEASON(),
      P('team', 'int', 'Compétitions jouées par une équipe'),
      P('type', 'enum', 'Type', { options: ['league', 'cup'] }),
      P('current', 'enum', 'Uniquement les saisons en cours', BOOL),
      P('search', 'string', '3 caractères minimum'),
      P('last', 'int', 'Les X dernières compétitions ajoutées'),
    ],
    example: { id: 61 },
  },
  { path: 'leagues/seasons', group: G.comp, desc: "Liste de toutes les saisons (années) connues de l'API.", params: [] },
  {
    path: 'standings',
    group: G.comp,
    desc: 'Classement(s) : un tableau par groupe/poule. Inclut forme, domicile/extérieur.',
    params: [LEAGUE(), SEASON(true), P('team', 'int', 'Filtrer sur une équipe')],
    example: { league: 61, season: 2023 },
  },
  {
    path: 'fixtures/rounds',
    group: G.comp,
    desc: "Journées / tours d'une saison (valeurs utilisables dans fixtures?round=).",
    params: [LEAGUE(true), SEASON(true), P('current', 'enum', 'Uniquement le tour en cours', BOOL), P('dates', 'enum', 'Ajouter les dates de chaque tour', BOOL), TZ],
    example: { league: 61, season: 2023 },
  },
  { path: 'players/topscorers', ...TOP('buts') },
  { path: 'players/topassists', ...TOP('passes décisives') },
  { path: 'players/topyellowcards', ...TOP('cartons jaunes') },
  { path: 'players/topredcards', ...TOP('cartons rouges') },

  /* ----- Équipes & stades ----- */
  {
    path: 'teams',
    group: G.team,
    entity: 'team',
    desc: 'Équipes et leur stade.',
    params: [
      P('id', 'int', "ID de l'équipe"),
      P('name', 'string', 'Nom'),
      LEAGUE(),
      SEASON(),
      P('country', 'string', 'Pays'),
      P('code', 'string', 'Code à 3 lettres, ex : PSG'),
      P('venue', 'int', 'ID du stade'),
      P('search', 'string', '3 caractères minimum'),
    ],
    example: { id: 85 },
  },
  {
    path: 'teams/statistics',
    group: G.team,
    desc: "Statistiques d'une équipe sur une compétition et une saison (forme, buts par tranche de minutes, séries, compos…).",
    params: [LEAGUE(true), SEASON(true), P('team', 'int', "ID de l'équipe", { req: true }), P('date', 'date', "Statistiques jusqu'à cette date")],
    example: { league: 61, season: 2023, team: 85 },
  },
  { path: 'teams/seasons', group: G.team, desc: 'Saisons disponibles pour une équipe.', params: [P('team', 'int', "ID de l'équipe", { req: true })], example: { team: 85 } },
  { path: 'teams/countries', group: G.team, desc: 'Pays disponibles pour /teams.', params: [] },
  {
    path: 'venues',
    group: G.team,
    entity: 'venue',
    desc: 'Stades (capacité, surface, adresse, photo).',
    params: [P('id', 'int', 'ID du stade'), P('name', 'string', 'Nom'), P('city', 'string', 'Ville'), P('country', 'string', 'Pays'), P('search', 'string', '3 caractères minimum')],
    example: { city: 'Paris' },
  },

  /* ----- Matchs ----- */
  {
    path: 'fixtures',
    group: G.fix,
    entity: 'fixture',
    desc: 'Matchs. Avec id, la réponse inclut aussi events, lineups, statistics et players (un seul appel pour toute la fiche du match).',
    note: 'Plan gratuit : last / next et certaines dates ou saisons peuvent être refusés. Le diagnostic (page Quota) teste tout ça.',
    params: [
      P('id', 'int', 'ID du match'),
      P('ids', 'string', 'Plusieurs ids séparés par "-" (max 20)', { placeholder: '123-456-789' }),
      P('live', 'string', '"all" ou ids de ligues séparés par "-"', { placeholder: 'all' }),
      P('date', 'date', 'Date (YYYY-MM-DD)'),
      LEAGUE(),
      SEASON(),
      P('team', 'int', "ID d'équipe"),
      P('last', 'int', 'Les X derniers matchs (≤ 99)'),
      P('next', 'int', 'Les X prochains matchs (≤ 99)'),
      P('from', 'date', 'Début de période (avec to)'),
      P('to', 'date', 'Fin de période (avec from)'),
      P('round', 'string', 'Tour, ex : Regular Season - 1'),
      P('status', 'string', 'Statut(s) : NS, FT, ou NS-PST-FT'),
      P('venue', 'int', 'ID du stade'),
      TZ,
    ],
    example: { league: 61, season: 2023, round: 'Regular Season - 1' },
  },
  {
    path: 'fixtures/headtohead',
    group: G.fix,
    desc: 'Confrontations directes entre deux équipes.',
    params: [
      P('h2h', 'string', 'Deux ids d\'équipes "id-id"', { req: true, placeholder: '33-34' }),
      P('date', 'date', 'Date'),
      LEAGUE(),
      SEASON(),
      P('last', 'int', 'Les X dernières'),
      P('next', 'int', 'Les X prochaines'),
      P('from', 'date', 'Début'),
      P('to', 'date', 'Fin'),
      P('status', 'string', 'Statut(s)'),
      P('venue', 'int', 'ID du stade'),
      TZ,
    ],
    example: { h2h: '33-34' },
  },
  {
    path: 'fixtures/statistics',
    group: G.fix,
    desc: "Statistiques d'équipe d'un match (tirs, possession, corners, xG selon couverture).",
    params: [P('fixture', 'int', 'ID du match', { req: true }), P('team', 'int', "ID d'équipe"), P('type', 'string', 'Type de statistique, ex : Total Shots'), P('half', 'enum', 'Ajouter les stats par mi-temps', BOOL)],
  },
  {
    path: 'fixtures/events',
    group: G.fix,
    desc: "Événements d'un match : buts, cartons, remplacements, VAR.",
    params: [P('fixture', 'int', 'ID du match', { req: true }), P('team', 'int', "ID d'équipe"), P('player', 'int', 'ID joueur'), P('type', 'string', 'Goal, Card, Subst, Var')],
  },
  {
    path: 'fixtures/lineups',
    group: G.fix,
    desc: 'Compositions : formation, titulaires, remplaçants, entraîneur.',
    params: [P('fixture', 'int', 'ID du match', { req: true }), P('team', 'int', "ID d'équipe"), P('player', 'int', 'ID joueur'), P('type', 'string', 'startXI ou substitutes')],
  },
  {
    path: 'fixtures/players',
    group: G.fix,
    desc: 'Statistiques individuelles des joueurs pendant un match (note, minutes, tirs, passes…).',
    params: [P('fixture', 'int', 'ID du match', { req: true }), P('team', 'int', "ID d'équipe")],
  },
  {
    path: 'injuries',
    group: G.fix,
    desc: 'Blessés et suspendus (par match, équipe, joueur, compétition ou date).',
    params: [LEAGUE(), SEASON(), P('fixture', 'int', 'ID du match'), P('team', 'int', "ID d'équipe"), P('player', 'int', 'ID joueur'), P('date', 'date', 'Date'), P('ids', 'string', 'Plusieurs ids de matchs "id-id" (max 20)'), TZ],
  },
  {
    path: 'predictions',
    group: G.fix,
    desc: "Prédictions de l'API pour un match : vainqueur, conseil, pourcentages 1/N/2, comparaison, forme, H2H.",
    params: [P('fixture', 'int', 'ID du match', { req: true })],
  },

  /* ----- Joueurs & staff ----- */
  {
    path: 'players',
    group: G.ply,
    entity: 'player',
    desc: 'Joueurs + statistiques par compétition pour une saison (pagination : 20 par page).',
    params: [P('id', 'int', 'ID du joueur'), P('team', 'int', "ID d'équipe"), LEAGUE(), SEASON(), P('search', 'string', '4 caractères min., avec league ou team'), P('page', 'int', 'Page (défaut 1)')],
    example: { id: 276, season: 2023 },
  },
  {
    path: 'players/profiles',
    group: G.ply,
    desc: 'Profils des joueurs (sans statistiques), recherche par nom, pagination.',
    params: [P('player', 'int', 'ID du joueur'), P('search', 'string', '3 caractères minimum (nom de famille)'), P('page', 'int', 'Page')],
    example: { search: 'mbappe' },
  },
  { path: 'players/seasons', group: G.ply, desc: 'Saisons disponibles (globalement ou pour un joueur).', params: [P('player', 'int', 'ID du joueur')], example: { player: 276 } },
  { path: 'players/squads', group: G.ply, desc: "Effectif actuel d'une équipe (ou équipes d'un joueur).", params: [P('team', 'int', "ID d'équipe"), P('player', 'int', 'ID du joueur')], example: { team: 85 } },
  { path: 'players/teams', group: G.ply, desc: "Toutes les équipes d'un joueur et les saisons associées.", params: [P('player', 'int', 'ID du joueur', { req: true })], example: { player: 276 } },
  {
    path: 'coachs',
    group: G.ply,
    entity: 'coach',
    desc: 'Entraîneurs et leur carrière.',
    params: [P('id', 'int', "ID de l'entraîneur"), P('team', 'int', "ID d'équipe"), P('search', 'string', '3 caractères minimum')],
    example: { team: 85 },
  },
  { path: 'transfers', group: G.ply, desc: "Transferts d'un joueur ou d'une équipe.", params: [P('player', 'int', 'ID du joueur'), P('team', 'int', "ID d'équipe")], example: { player: 276 } },
  {
    path: 'trophies',
    group: G.ply,
    desc: "Palmarès d'un joueur ou d'un entraîneur.",
    params: [P('player', 'int', 'ID joueur'), P('players', 'string', 'Plusieurs ids "id-id"'), P('coach', 'int', 'ID entraîneur'), P('coachs', 'string', 'Plusieurs ids "id-id"')],
    example: { player: 276 },
  },
  {
    path: 'sidelined',
    group: G.ply,
    desc: "Historique des indisponibilités (blessures, suspensions) d'un joueur ou entraîneur.",
    params: [P('player', 'int', 'ID joueur'), P('players', 'string', 'Plusieurs ids "id-id"'), P('coach', 'int', 'ID entraîneur'), P('coachs', 'string', 'Plusieurs ids "id-id"')],
    example: { player: 276 },
  },

  /* ----- Cotes ----- */
  {
    path: 'odds',
    group: G.odds,
    desc: 'Cotes pré-match par bookmaker et type de pari (pagination par lots de matchs).',
    note: "D'après la doc : cotes disponibles de 1 à 14 jours avant le match, historique conservé 7 jours. Le plan gratuit peut restreindre davantage.",
    params: [P('fixture', 'int', 'ID du match'), LEAGUE(), SEASON(), P('date', 'date', 'Date'), TZ, P('page', 'int', 'Page'), P('bookmaker', 'int', 'ID bookmaker (voir /odds/bookmakers)'), P('bet', 'int', 'ID type de pari (voir /odds/bets)')],
  },
  {
    path: 'odds/live',
    group: G.odds,
    desc: 'Cotes en direct des matchs en cours (cotes suspendues signalées).',
    params: [P('fixture', 'int', 'ID du match'), LEAGUE(), P('bet', 'int', 'ID type de pari live (voir /odds/live/bets)')],
  },
  { path: 'odds/live/bets', group: G.odds, desc: 'Types de paris disponibles en live.', params: [P('id', 'int', 'ID'), P('search', 'string', '3 caractères minimum')] },
  { path: 'odds/mapping', group: G.odds, desc: 'Liste des matchs pour lesquels des cotes pré-match existent.', params: [P('page', 'int', 'Page')] },
  { path: 'odds/bookmakers', group: G.odds, desc: 'Bookmakers disponibles.', params: [P('id', 'int', 'ID'), P('search', 'string', '3 caractères minimum')] },
  { path: 'odds/bets', group: G.odds, desc: 'Types de paris pré-match disponibles.', params: [P('id', 'int', 'ID'), P('search', 'string', '3 caractères minimum')] },
];

export const findEndpoint = (path) => CATALOG.find((e) => e.path === path);
