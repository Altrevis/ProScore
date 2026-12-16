/** État côté navigateur (localStorage) : réglages, portefeuille fictif, coupon, historique des paris. */
const KEY = 'parislab:v1';

const DEFAULTS = {
  settings: {
    timezone: 'Europe/Paris',
    simDate: null, // ISO string quand l'horloge de simulation est active
    autoLoad: false, // charger automatiquement les blocs secondaires (consomme du quota)
    bookmaker: '', // id du bookmaker préféré
    margin: 0.06, // marge appliquée aux cotes synthétiques
    onlyPopular: false,
  },
  wallet: { balance: 1000, initial: 1000 },
  slip: { mode: 'single', selections: [], stakes: {}, comboStake: 10 },
  bets: [],
  recent: {}, // derniers ids consultés (fixture, team, player, league, season…) pour l'explorateur
  explorerHistory: [],
  diagnostics: {},
};

const clone = (o) => JSON.parse(JSON.stringify(o));

function load() {
  const base = clone(DEFAULTS);
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    for (const k of Object.keys(base)) {
      if (saved[k] === undefined) continue;
      const isObj = base[k] && typeof base[k] === 'object' && !Array.isArray(base[k]);
      base[k] = isObj ? { ...base[k], ...saved[k] } : saved[k];
    }
  } catch {
    /* état corrompu : on repart des valeurs par défaut */
  }
  return base;
}

let state = load();
const listeners = new Set();

export const store = {
  get: () => state,
  /** Modifie l'état, le sauvegarde et prévient les abonnés (sauf { silent: true }). */
  update(fn, { silent = false } = {}) {
    fn(state);
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      console.warn('localStorage indisponible', e);
    }
    if (!silent) listeners.forEach((l) => l(state));
  },
  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  remember(ids) {
    store.update(
      (s) => {
        for (const [k, v] of Object.entries(ids)) if (v != null && v !== '') s.recent[k] = v;
      },
      { silent: true },
    );
  },
  resetAll() {
    state = clone(DEFAULTS);
    store.update(() => {});
  },
};
