import { normalizeErrors } from './errors.js';
import { updateQuota, refreshLocal } from './local.js';

export class ApiError extends Error {
  constructor(message, info = {}) {
    super(message);
    Object.assign(this, info);
  }
}

/**
 * Appelle l'API-Football via le proxy local (/api/...).
 * opts.refresh   : ignorer le cache
 * opts.cacheOnly : ne jamais consommer de quota (erreur notCached si absent du cache)
 * opts.override  : ignorer la réserve de quota
 * opts.allowErrors : ne pas lever d'exception quand l'API renvoie des `errors` (explorateur)
 */
export async function api(endpoint, params = {}, opts = {}) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  if (opts.refresh) sp.set('_refresh', '1');
  if (opts.override) sp.set('_override', '1');
  if (opts.cacheOnly) sp.set('_cacheonly', '1');

  let res;
  let json;
  try {
    res = await fetch(`/api/${endpoint}?${sp}`);
    json = await res.json();
  } catch {
    throw new ApiError('Serveur local injoignable. Est-il lancé (npm start) ?', { kind: 'network', endpoint, params });
  }
  updateQuota(json.meta?.quota || json.quota);

  if (!res.ok) {
    throw new ApiError(json.error || `HTTP ${res.status}`, {
      kind: json.notCached ? 'notCached' : 'local',
      notCached: Boolean(json.notCached),
      status: res.status,
      endpoint,
      params,
    });
  }
  const errors = normalizeErrors(json.data?.errors);
  const out = { body: json.data, meta: json.meta, errors, response: json.data?.response, endpoint, params };
  if (errors.length && !opts.allowErrors) {
    const plan = errors.some(([k, v]) => k === 'plan' || /plan|subscription/i.test(v));
    if (plan) refreshLocal(); // le serveur vient peut-être d'apprendre une restriction (saisons, dates…)
    throw new ApiError(errors.map(([k, v]) => `${k} : ${v}`).join(' · '), {
      kind: 'api',
      plan,
      errors,
      meta: json.meta,
      endpoint,
      params,
    });
  }
  return out;
}
