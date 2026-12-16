/**
 * Durée de vie du cache par endpoint. Avec 100 requêtes/jour, le cache est LA fonctionnalité clé :
 * une donnée figée (match terminé, saison passée, référentiel) ne doit être payée qu'une fois.
 */
const MIN = 60;
const HOUR = 3600;
const DAY = 86400;

export const FINISHED = new Set(['FT', 'AET', 'PEN', 'CANC', 'ABD', 'AWD', 'WO']);
export const LIVE = new Set(['1H', 'HT', '2H', 'ET', 'BT', 'P', 'SUSP', 'INT', 'LIVE']);

const STATIC = new Set([
  'timezone',
  'countries',
  'leagues/seasons',
  'teams/countries',
  'odds/bookmakers',
  'odds/bets',
  'odds/live/bets',
]);
const SLOW = new Set([
  'standings',
  'injuries',
  'players/topscorers',
  'players/topassists',
  'players/topyellowcards',
  'players/topredcards',
  'teams/statistics',
  'fixtures/rounds',
]);

// Statut connu de chaque match (appris des réponses /fixtures) pour savoir si un match est terminé.
const knownStatus = new Map();

/** Saison "européenne" en cours : de juillet à juin. */
export function currentSeason(d = new Date()) {
  return d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
}

export function learnFixtures(endpoint, body) {
  if (endpoint !== 'fixtures' && endpoint !== 'fixtures/headtohead') return;
  if (knownStatus.size > 50000) knownStatus.clear();
  for (const f of Array.isArray(body?.response) ? body.response : []) {
    const id = f?.fixture?.id;
    const st = f?.fixture?.status?.short;
    if (id && st) knownStatus.set(String(id), st);
  }
}

/** Renvoie la durée de vie en secondes (0 = ne pas mettre en cache). */
export function ttlFor(endpoint, params, body, errors) {
  if (errors.length) return 6 * HOUR; // erreurs "plan" / validation : déterministes, inutile de repayer
  if (endpoint === 'status') return MIN;
  if (endpoint === 'odds/live') return 30;
  if (STATIC.has(endpoint)) return 7 * DAY;

  const season = Number(params.season);
  const pastSeason = Number.isFinite(season) && season > 0 && season < currentSeason();
  const fixtureDone = params.fixture && FINISHED.has(knownStatus.get(String(params.fixture)));

  if (endpoint === 'fixtures' || endpoint === 'fixtures/headtohead') {
    if (params.live) return MIN;
    const list = Array.isArray(body?.response) ? body.response : [];
    const statuses = list.map((f) => f?.fixture?.status?.short);
    if (statuses.some((s) => LIVE.has(s))) return MIN;
    if (list.length && statuses.every((s) => FINISHED.has(s))) return 30 * DAY;
    const twoDaysAgo = new Date(Date.now() - 2 * DAY * 1000).toISOString().slice(0, 10);
    if (params.date && params.date < twoDaysAgo) return 30 * DAY;
    return pastSeason ? 7 * DAY : 15 * MIN;
  }
  if (fixtureDone) return 30 * DAY; // events, lineups, stats, players, predictions, odds d'un match terminé
  if (endpoint.startsWith('fixtures/')) return 2 * MIN;
  if (endpoint === 'odds') return 3 * HOUR;
  if (endpoint === 'predictions') return 6 * HOUR;
  if (pastSeason) return 7 * DAY;
  if (SLOW.has(endpoint)) return 3 * HOUR;
  return 12 * HOUR;
}
