/**
 * Horloge de simulation ("machine à remonter le temps").
 * Le plan gratuit n'ouvre souvent que des saisons passées : on se place à une date de ces saisons,
 * on masque les résultats "futurs", on parie, puis on avance le temps pour régler les paris.
 */
import { store } from './store.js';
import { learned } from './local.js';

export const LIVE = new Set(['1H', 'HT', '2H', 'ET', 'BT', 'P', 'SUSP', 'INT', 'LIVE']);
export const FINISHED = new Set(['FT', 'AET', 'PEN']);
export const VOIDED = new Set(['CANC', 'ABD', 'AWD', 'WO']);
/** Durée supposée d'un match en simulation (avant de révéler le score). */
export const MATCH_SPAN_MS = 115 * 60 * 1000;

export const simActive = () => Boolean(store.get().settings.simDate);
export const nowMs = () => {
  const s = store.get().settings.simDate;
  return s ? new Date(s).getTime() : Date.now();
};

export function setSim(dateOrNull) {
  store.update((s) => {
    s.settings.simDate = dateOrNull ? new Date(dateOrNull).toISOString() : null;
  });
}
export function shiftSim(ms) {
  setSim(new Date(nowMs() + ms));
}

/**
 * Version "vue depuis l'horloge simulée" d'un match :
 * - avant le coup d'envoi : statut NS, score inconnu ;
 * - pendant les ~115 min suivantes : "en cours", score masqué ;
 * - ensuite : données réelles.
 */
export function maskFixture(f) {
  if (!f || f._masked || !simActive()) return f;
  const kick = f.fixture.timestamp * 1000;
  const now = nowMs();
  if (now >= kick + MATCH_SPAN_MS) return f;
  const before = now < kick;
  const nul = { home: null, away: null };
  return {
    ...f,
    _masked: true,
    fixture: {
      ...f.fixture,
      status: before
        ? { long: 'Not Started', short: 'NS', elapsed: null }
        : { long: 'En cours (simulation)', short: 'LIVE', elapsed: Math.floor((now - kick) / 60000) },
    },
    goals: nul,
    score: { halftime: nul, fulltime: nul, extratime: nul, penalty: nul },
    teams: { home: { ...f.teams.home, winner: null }, away: { ...f.teams.away, winner: null } },
  };
}

/** Peut-on encore parier (avant-match) sur ce match, d'après l'horloge courante ? */
export function bettable(f) {
  const m = maskFixture(f);
  const s = m.fixture.status.short;
  return (s === 'NS' || s === 'TBD') && m.fixture.timestamp * 1000 > nowMs();
}

export const seasonOf = (ms) => {
  const d = new Date(ms);
  return d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
};

/** Saison par défaut : celle de l'horloge, ramenée dans la plage autorisée si le serveur l'a apprise. */
export function defaultSeason() {
  const s = seasonOf(nowMs());
  const L = learned().seasons;
  if (L && (s > L.to || s < L.from)) return L.to;
  return s;
}

/** Date simulée proposée pour une saison donnée : même jour/mois qu'aujourd'hui, à midi. */
export function suggestedSimDate(season) {
  const now = new Date();
  const m = now.getMonth(); // 0-11
  let year = m >= 7 ? season : season + 1; // août → déc. : année de début ; janv. → juil. : année suivante
  let month = m;
  let day = now.getDate();
  if (m === 5 || m === 6) {
    month = 4; // juin/juillet : intersaison → mi-mai
    day = 10;
    year = season + 1;
  }
  return new Date(year, month, Math.min(day, 28), 12, 0, 0);
}
