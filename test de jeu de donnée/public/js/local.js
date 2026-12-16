/** Accès aux routes /local/* du serveur (quota, réglages serveur, restrictions apprises, cache, journal). */
let snapshot = null;
const subs = new Set();

export const local = () => snapshot;
export const learned = () => snapshot?.learned || {};
export function onLocal(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}
function publish(s) {
  snapshot = s;
  subs.forEach((f) => f(s));
}

export async function localCall(path, { method = 'GET', body } = {}) {
  const r = await fetch(path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

export async function refreshLocal() {
  try {
    publish(await localCall('/local/state'));
  } catch {
    /* serveur injoignable : le bandeau d'erreur s'affichera au premier appel */
  }
  return snapshot;
}

export function updateQuota(quota) {
  if (!quota) return;
  publish({ ...(snapshot || {}), quota });
}

export async function saveServerSettings(patch) {
  const s = await localCall('/local/settings', { method: 'POST', body: patch });
  publish(s);
  return s;
}
