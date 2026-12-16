import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';
import { readJson, writeJson } from './jsonfile.js';
import { normalizeErrors } from './errors.js';

const DIR = path.join(config.dataDir, 'cache');
fs.mkdirSync(DIR, { recursive: true });

/** Clé de cache = endpoint + paramètres triés (l'ordre des paramètres ne change pas la clé). */
export function keyFor(endpoint, params) {
  const qs = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  const key = qs ? `${endpoint}?${qs}` : endpoint;
  const file = path.join(DIR, `${crypto.createHash('sha1').update(key).digest('hex')}.json`);
  return { key, file };
}

export const read = (file) => readJson(file, null);
export const write = (file, entry) => writeJson(file, entry);

function* entries() {
  for (const name of fs.readdirSync(DIR)) {
    if (!name.endsWith('.json')) continue;
    const file = path.join(DIR, name);
    let size = 0;
    try {
      size = fs.statSync(file).size;
    } catch {
      continue;
    }
    const e = read(file);
    if (e) yield { file, size, e };
  }
}

export function stats() {
  const now = Date.now();
  const byEndpoint = {};
  const list = [];
  let size = 0;
  let expired = 0;
  for (const { size: s, e } of entries()) {
    const isExpired = e.expiresAt <= now;
    size += s;
    if (isExpired) expired++;
    const b = (byEndpoint[e.endpoint] ||= { count: 0, size: 0, expired: 0 });
    b.count++;
    b.size += s;
    if (isExpired) b.expired++;
    list.push({
      key: e.key,
      endpoint: e.endpoint,
      fetchedAt: e.fetchedAt,
      expiresAt: e.expiresAt,
      size: s,
      results: e.body?.results ?? null,
      errors: normalizeErrors(e.body?.errors).length,
    });
  }
  list.sort((a, b) => b.fetchedAt - a.fetchedAt);
  return { count: list.length, size, expired, byEndpoint, entries: list.slice(0, 300) };
}

export function clear({ endpoint = null, expiredOnly = false } = {}) {
  const now = Date.now();
  let removed = 0;
  for (const { file, e } of entries()) {
    if (endpoint && e.endpoint !== endpoint) continue;
    if (expiredOnly && e.expiresAt > now) continue;
    fs.rmSync(file, { force: true });
    removed++;
  }
  return removed;
}
