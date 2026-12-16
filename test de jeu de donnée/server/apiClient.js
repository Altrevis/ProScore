import { config } from './config.js';
import { state, save, addLog, rollDay, learnFromErrors, learnStatus } from './state.js';
import * as cache from './cache.js';
import { ttlFor, learnFixtures } from './ttl.js';
import { normalizeErrors, isTransientError } from './errors.js';

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------ */
/* Limiteur "N appels par minute glissante" (plan gratuit : 10/min)    */
/* ------------------------------------------------------------------ */
const slots = []; // horodatages des appels envoyés dans la dernière minute
let gate = Promise.resolve();
let waiting = 0;

function effectiveRate() {
  const fromHeader = state.quota.perMinuteLimit;
  const setting = Math.max(1, state.settings.ratePerMinute);
  return fromHeader ? Math.min(setting, fromHeader) : setting;
}

async function acquireSlot() {
  for (;;) {
    const now = Date.now();
    while (slots.length && now - slots[0] >= 60_000) slots.shift();
    if (slots.length < effectiveRate()) {
      slots.push(now);
      return;
    }
    await sleep(60_000 - (now - slots[0]) + 250);
  }
}

function throttled(fn) {
  waiting++;
  const slot = gate.then(acquireSlot);
  gate = slot.catch(() => {});
  return slot.finally(() => waiting--).then(fn);
}

export function throttleInfo() {
  const now = Date.now();
  return { inLastMinute: slots.filter((t) => now - t < 60_000).length, limit: effectiveRate(), waiting };
}

export function publicQuota() {
  rollDay();
  const q = state.quota;
  return {
    day: q.day,
    limitDay: q.limitDay,
    remainingDay: q.remainingDay,
    perMinuteLimit: q.perMinuteLimit,
    perMinuteRemaining: q.perMinuteRemaining,
    plan: q.plan,
    upstreamToday: q.upstream,
    hitsToday: q.hits,
    staleToday: q.stale,
    updatedAt: q.updatedAt,
    reserve: state.settings.reserve,
    offline: state.settings.offline,
    throttle: throttleInfo(),
  };
}

/* ------------------------------------------------------------------ */
/* Appel à l'API                                                       */
/* ------------------------------------------------------------------ */
function authHeaders() {
  if (config.provider === 'rapidapi') {
    return { 'x-rapidapi-key': config.apiKey, 'x-rapidapi-host': new URL(config.baseUrl).host };
  }
  return { 'x-apisports-key': config.apiKey };
}

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

function readQuotaHeaders(h) {
  const q = state.quota;
  const limitDay = num(h.get('x-ratelimit-requests-limit'));
  const remainingDay = num(h.get('x-ratelimit-requests-remaining'));
  const perMin = num(h.get('x-ratelimit-limit'));
  const perMinRemaining = num(h.get('x-ratelimit-remaining'));
  if (limitDay != null) q.limitDay = limitDay;
  if (remainingDay != null) q.remainingDay = remainingDay;
  if (perMin != null) q.perMinuteLimit = perMin;
  if (perMinRemaining != null) q.perMinuteRemaining = perMinRemaining;
  q.updatedAt = new Date().toISOString();
}

export function upstreamUrl(endpoint, params) {
  const url = new URL(`${config.baseUrl.replace(/\/+$/, '')}/${endpoint}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return url;
}

async function callUpstream(endpoint, params, key, file) {
  const url = upstreamUrl(endpoint, params);
  const t0 = Date.now();
  let res;
  let text;
  try {
    res = await fetch(url, { headers: authHeaders(), signal: AbortSignal.timeout(20_000) });
    text = await res.text();
  } catch (err) {
    addLog({ at: Date.now(), key, endpoint, params, cache: 'MISS', httpStatus: 0, ms: Date.now() - t0, results: null, errors: [['network', err.message]] });
    throw new HttpError(502, `Appel à l'API impossible : ${err.message}`);
  }
  const ms = Date.now() - t0;
  state.quota.upstream++;
  readQuotaHeaders(res.headers);

  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = { errors: { parse: `Réponse non JSON (HTTP ${res.status})` }, raw: text.slice(0, 2000) };
  }
  const errors = normalizeErrors(body.errors);
  if (!res.ok && !errors.length) errors.push(['http', `HTTP ${res.status}`]);
  if (errors.length) learnFromErrors(endpoint, params, errors);
  if (endpoint === 'status' && !errors.length) learnStatus(body);
  learnFixtures(endpoint, body);

  const entry = { key, endpoint, params, fetchedAt: Date.now(), httpStatus: res.status, upstreamMs: ms, ttl: 0, expiresAt: 0, body };
  if (res.ok && !isTransientError(errors)) {
    entry.ttl = ttlFor(endpoint, params, body, errors);
    entry.expiresAt = entry.fetchedAt + entry.ttl * 1000;
    if (entry.ttl > 0) cache.write(file, entry);
  }
  addLog({
    at: entry.fetchedAt,
    key,
    endpoint,
    params,
    cache: 'MISS',
    httpStatus: res.status,
    ms,
    results: body.results ?? null,
    errors,
    remainingDay: state.quota.remainingDay,
    ttl: entry.ttl,
  });
  save();
  return entry;
}

function present(entry, cacheState, note = null) {
  return {
    meta: {
      cache: cacheState,
      note,
      key: entry.key,
      endpoint: entry.endpoint,
      params: entry.params,
      fetchedAt: entry.fetchedAt,
      expiresAt: entry.expiresAt,
      ttl: entry.ttl,
      httpStatus: entry.httpStatus,
      upstreamMs: entry.upstreamMs,
      upstreamUrl: upstreamUrl(entry.endpoint, entry.params).toString(),
      quota: publicQuota(),
    },
    data: entry.body,
  };
}

const inflight = new Map();

/**
 * Point d'entrée unique : cache → garde-fous (hors-ligne, clé, réserve) → limiteur → API.
 * opts.refresh   : ignore le cache frais
 * opts.cacheOnly : ne contacte jamais l'API (404 si rien en cache)
 * opts.override  : ignore la réserve de quota
 */
export async function query(endpoint, params, opts = {}) {
  rollDay();
  const { key, file } = cache.keyFor(endpoint, params);
  const entry = cache.read(file);
  const now = Date.now();

  if (opts.cacheOnly) {
    if (entry) return present(entry, entry.expiresAt > now ? 'HIT' : 'STALE');
    throw new HttpError(404, 'Pas encore en cache.', { notCached: true });
  }
  if (entry && !opts.refresh && entry.expiresAt > now) {
    state.quota.hits++;
    save();
    addLog({ at: now, key, endpoint, params, cache: 'HIT', httpStatus: entry.httpStatus, ms: 0, results: entry.body?.results ?? null, errors: normalizeErrors(entry.body?.errors) });
    return present(entry, 'HIT');
  }

  const fallback = (status, message) => {
    if (entry) {
      state.quota.stale++;
      save();
      return present(entry, 'STALE', message);
    }
    throw new HttpError(status, message);
  };

  if (state.settings.offline) return fallback(409, 'Mode hors-ligne : aucune réponse en cache pour cette requête.');
  if (!config.apiKey) return fallback(500, 'Aucune clé API configurée : renseignez API_FOOTBALL_KEY dans le fichier .env puis relancez le serveur.');
  const q = state.quota;
  if (endpoint !== 'status' && !opts.override && q.remainingDay != null && q.remainingDay <= state.settings.reserve) {
    return fallback(429, `Réserve de quota atteinte : ${q.remainingDay} requête(s) restante(s) aujourd'hui, réserve = ${state.settings.reserve}. Forcez l'appel depuis l'explorateur ou baissez la réserve.`);
  }

  if (inflight.has(key)) return inflight.get(key);
  const p = throttled(() => callUpstream(endpoint, params, key, file))
    .then((e) => present(e, 'MISS'))
    .catch((err) => {
      if (entry && err instanceof HttpError && err.status === 502) return fallback(502, err.message);
      throw err;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}
