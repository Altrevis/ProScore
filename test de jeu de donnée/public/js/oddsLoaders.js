import { api } from './api.js';
import { putOdds, fromApiOdds, fromLiveOdds, fromPrediction, fromModel, standingsIndex } from './odds.js';

/** /odds paginé (par date, ligue+saison…). 1 requête par page. */
export async function loadRealOddsPage(params, page = 1, opts = {}) {
  const res = await api('odds', { ...params, page }, opts);
  const entries = (res.response || []).map((it) => fromApiOdds(it)).filter(Boolean);
  putOdds(entries);
  return { res, count: entries.length, paging: res.body?.paging || { current: page, total: 1 } };
}

export async function loadFixtureOdds(fixture, opts = {}) {
  const res = await api('odds', { fixture }, opts);
  const item = res.response?.[0] || null;
  const entry = item ? fromApiOdds(item) : null;
  if (entry) putOdds([entry]);
  return { res, item, entry };
}

export async function loadLiveOdds(params = {}, opts = {}) {
  const res = await api('odds/live', params, opts);
  const entries = (res.response || []).map(fromLiveOdds).filter((e) => e.markets.length);
  putOdds(entries);
  return { res, entries };
}

export async function loadPredictionOdds(fixture, opts = {}) {
  const res = await api('predictions', { fixture }, opts);
  const entry = fromPrediction(fixture, res.response?.[0]);
  if (entry) putOdds([entry]);
  return { res, entry };
}

/** 1 requête (/standings) → cotes modèle pour tous les matchs de la ligue passés en argument. */
export async function loadModelOdds(league, season, fixtures, opts = {}) {
  const res = await api('standings', { league, season }, opts);
  const idx = standingsIndex(res.response);
  const entries = fixtures.map((f) => fromModel(f, idx)).filter(Boolean);
  putOdds(entries);
  return { res, entries, index: idx };
}
