import path from 'node:path';
import { config } from './config.js';
import { readJson, writeJson } from './jsonfile.js';

const STATE_FILE = path.join(config.dataDir, 'state.json');
const LOG_FILE = path.join(config.dataDir, 'calls.json');
const LOG_MAX = 500;

/** Le quota quotidien de l'API est supposé se réinitialiser à 00:00 UTC. */
export const utcDay = (d = new Date()) => d.toISOString().slice(0, 10);

function freshQuota(prev = {}) {
  return {
    day: utcDay(),
    upstream: 0, // appels réellement envoyés à l'API aujourd'hui
    hits: 0, // réponses servies depuis le cache (requêtes économisées)
    stale: 0, // réponses expirées servies faute de mieux (hors-ligne, réserve, panne)
    limitDay: prev.limitDay ?? null,
    remainingDay: prev.limitDay ?? null,
    perMinuteLimit: prev.perMinuteLimit ?? null,
    perMinuteRemaining: null,
    plan: prev.plan ?? null,
    updatedAt: null,
  };
}

const emptyLearned = () => ({ seasons: null, dates: null, params: {}, messages: [] });

const saved = readJson(STATE_FILE, {});
export const state = {
  settings: {
    offline: false,
    reserve: config.dailyReserve,
    ratePerMinute: config.ratePerMinute,
    ...(saved.settings || {}),
  },
  quota: { ...freshQuota(), ...(saved.quota || {}) },
  learned: { ...emptyLearned(), ...(saved.learned || {}) },
};

let log = readJson(LOG_FILE, []);
if (!Array.isArray(log)) log = [];

let stateTimer = null;
let logTimer = null;
export function save() {
  clearTimeout(stateTimer);
  stateTimer = setTimeout(() => writeJson(STATE_FILE, state, true), 150);
}
function saveLog() {
  clearTimeout(logTimer);
  logTimer = setTimeout(() => writeJson(LOG_FILE, log), 300);
}
export function flush() {
  clearTimeout(stateTimer);
  clearTimeout(logTimer);
  writeJson(STATE_FILE, state, true);
  writeJson(LOG_FILE, log);
}

export function rollDay() {
  if (state.quota.day !== utcDay()) {
    state.quota = freshQuota(state.quota);
    save();
  }
}

export function addLog(entry) {
  log.unshift(entry);
  if (log.length > LOG_MAX) log.length = LOG_MAX;
  saveLog();
}
export const getLog = (limit = 200) => log.slice(0, limit);
export function clearLog() {
  log = [];
  saveLog();
}

/**
 * Apprend les restrictions du plan à partir des messages d'erreur de l'API, par ex. :
 *   "Free plans do not have access to this season, try from 2021 to 2023."
 *   "Free plans do not have access to the Last parameter."
 * Le front s'en sert pour proposer automatiquement des saisons/dates accessibles.
 */
export function learnFromErrors(endpoint, params, errors) {
  const L = state.learned;
  const at = new Date().toISOString();
  for (const [key, message] of errors) {
    const text = String(message);
    if (!L.messages.some((m) => m.text === text)) {
      L.messages.unshift({ key, text, endpoint, params, at });
      if (L.messages.length > 30) L.messages.length = 30;
    }
    if (!/plan|subscription|free|access/i.test(`${key} ${text}`)) continue;

    const dates = text.match(/\d{4}-\d{2}-\d{2}/g);
    if (dates && dates.length >= 2) {
      L.dates = { from: dates[0], to: dates[dates.length - 1], text, at };
    } else if (/season/i.test(text)) {
      const years = (text.match(/\b(?:19|20)\d{2}\b/g) || []).map(Number);
      if (years.length >= 2) L.seasons = { from: Math.min(...years), to: Math.max(...years), text, at };
    }
    const pm = text.match(/\bthe\s+([a-z_]+)\s+param/i);
    if (pm) L.params[pm[1].toLowerCase()] = { text, at };
  }
  save();
}

/** /status renvoie la consommation officielle du jour : on s'aligne dessus. */
export function learnStatus(body) {
  const r = Array.isArray(body?.response) ? body.response[0] : body?.response;
  if (!r) return;
  const q = state.quota;
  if (r.requests && Number.isFinite(Number(r.requests.limit_day))) {
    q.limitDay = Number(r.requests.limit_day);
    q.remainingDay = Math.max(0, q.limitDay - Number(r.requests.current || 0));
  }
  if (r.subscription?.plan) q.plan = r.subscription.plan;
  q.updatedAt = new Date().toISOString();
  save();
}

export function resetLearned() {
  state.learned = emptyLearned();
  save();
}
