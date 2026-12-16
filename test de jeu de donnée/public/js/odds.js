/**
 * "Carnet de cotes" côté navigateur : une entrée par match, quelle que soit la source.
 *  - live       : /odds/live (en direct)
 *  - real       : /odds (cotes pré-match des bookmakers)
 *  - prediction : cotes synthétiques calculées depuis /predictions (pourcentages)
 *  - model      : cotes synthétiques calculées depuis /standings (points par match)
 * La source la plus fiable l'emporte pour l'affichage dans les listes.
 */
import { store } from './store.js';

const PRIORITY = { model: 1, prediction: 2, real: 3, live: 4 };
export const KIND_LABEL = { model: 'Modèle', prediction: 'Prédictions', real: 'Bookmaker', live: 'Live' };

const book = new Map();
const listeners = new Set();

export function onOdds(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function putOdds(entries) {
  const ids = [];
  for (const e of entries) {
    if (!e) continue;
    const cur = book.get(e.fixtureId);
    if (!cur || PRIORITY[e.kind] >= PRIORITY[cur.kind]) {
      book.set(e.fixtureId, e);
      ids.push(e.fixtureId);
    }
  }
  if (ids.length) listeners.forEach((fn) => fn(ids));
}

export const getOdds = (id) => book.get(Number(id));

const ONE_X_TWO = /^(match winner|fulltime result|1x2)$/i;
export function get1x2(id) {
  const e = getOdds(id);
  if (!e) return null;
  const m = e.markets.find((x) => ONE_X_TWO.test(x.name));
  if (!m) return null;
  const v = (n) => m.values.find((x) => x.value === n);
  return { entry: e, market: m.name, home: v('Home'), draw: v('Draw'), away: v('Away') };
}

/** Probabilité → cote avec marge (comme un bookmaker). */
export function marginOdd(p, margin = store.get().settings.margin) {
  const q = Math.min(0.97, Math.max(0.02, p));
  return Math.max(1.01, Math.round(100 / (q * (1 + margin))) / 100);
}

function probsMarkets(pr) {
  return [
    {
      name: 'Match Winner',
      values: [
        { value: 'Home', odd: marginOdd(pr.home) },
        { value: 'Draw', odd: marginOdd(pr.draw) },
        { value: 'Away', odd: marginOdd(pr.away) },
      ],
    },
    {
      name: 'Double Chance',
      values: [
        { value: 'Home/Draw', odd: marginOdd(pr.home + pr.draw) },
        { value: 'Home/Away', odd: marginOdd(pr.home + pr.away) },
        { value: 'Draw/Away', odd: marginOdd(pr.draw + pr.away) },
      ],
    },
  ];
}

/** Élément de /odds → entrée du carnet (bookmaker préféré, sinon le premier). */
export function fromApiOdds(item, bookmakerId) {
  const bks = item?.bookmakers || [];
  const pref = bookmakerId || store.get().settings.bookmaker;
  const bk = bks.find((b) => String(b.id) === String(pref)) || bks[0];
  if (!bk) return null;
  return {
    kind: 'real',
    fixtureId: item.fixture.id,
    source: bk.name,
    bookmakerId: bk.id,
    update: item.update,
    markets: (bk.bets || []).map((b) => ({
      id: b.id,
      name: b.name,
      values: (b.values || []).map((v) => ({ value: String(v.value), odd: Number(v.odd) })),
    })),
  };
}

/** Élément de /odds/live → entrée du carnet (on ignore les cotes suspendues). */
export function fromLiveOdds(item) {
  return {
    kind: 'live',
    fixtureId: item.fixture.id,
    source: 'Cotes live',
    update: item.update,
    markets: (item.odds || [])
      .map((o) => ({
        id: o.id,
        name: o.name,
        values: (o.values || [])
          .filter((v) => !v.suspended)
          .map((v) => ({
            value: v.handicap != null && v.handicap !== '' ? `${v.value} ${v.handicap}` : String(v.value),
            odd: Number(v.odd),
            main: v.main,
          })),
      }))
      .filter((m) => m.values.length),
  };
}

/** /predictions donne des pourcentages (ex. "45%") → cotes 1X2 et double chance. */
export function fromPrediction(fixtureId, pred) {
  const pc = pred?.predictions?.percent;
  if (!pc) return null;
  const p = (k) => parseFloat(String(pc[k] ?? '0')) / 100 || 0;
  const sum = p('home') + p('draw') + p('away');
  if (!sum) return null;
  return {
    kind: 'prediction',
    fixtureId: Number(fixtureId),
    source: 'Prédictions API',
    markets: probsMarkets({ home: p('home') / sum, draw: p('draw') / sum, away: p('away') / sum }),
  };
}

export function standingsIndex(response) {
  const map = new Map();
  for (const lg of response || []) for (const group of lg.league?.standings || []) for (const row of group) map.set(row.team.id, row);
  return map;
}

/**
 * Modèle maison très simple : écart de points par match + avantage du terrain,
 * transformé en probabilités 1/N/2. Indicatif seulement (un classement final "connaît" l'avenir).
 */
export function fromModel(fixture, index) {
  const ppg = (r) => (r && r.all?.played ? r.points / r.all.played : 1.35);
  const hr = index.get(fixture.teams.home.id);
  const ar = index.get(fixture.teams.away.id);
  if (!hr && !ar) return null;
  const d = ppg(hr) - ppg(ar) + 0.3;
  const draw = 0.28 * Math.exp(-(d * d) / 1.5);
  const s = 1 / (1 + Math.exp(-1.7 * d));
  return {
    kind: 'model',
    fixtureId: fixture.fixture.id,
    source: 'Modèle maison',
    markets: probsMarkets({ home: (1 - draw) * s, draw, away: (1 - draw) * (1 - s) }),
  };
}
