import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { state, save, flush, getLog, clearLog, resetLearned } from './state.js';
import * as cache from './cache.js';
import { query, publicQuota, HttpError } from './apiClient.js';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};
const ENDPOINT_RE = /^[a-z]+(?:\/[a-z]+){0,2}$/;
const RESERVED = new Set(['_refresh', '_override', '_cacheonly']);
const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

function sendJson(res, status, obj) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(obj));
}

async function readBody(req) {
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 100_000) throw new HttpError(413, 'Corps de requête trop gros');
  }
  try {
    return data ? JSON.parse(data) : {};
  } catch {
    throw new HttpError(400, 'JSON invalide');
  }
}

/**
 * Le serveur détient la clé API et consomme du quota : on refuse les requêtes venant
 * d'un autre site (une page web malveillante qui viserait http://localhost:3000).
 */
function isAllowedOrigin(req) {
  const host = req.headers.host || '';
  if (LOOPBACK.test(config.host) || config.host === '127.0.0.1') {
    if (!LOOPBACK.test(host)) return false; // protection DNS rebinding
  }
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const origin = req.headers.origin;
  if (origin) {
    try {
      if (new URL(origin).host !== host) return false;
    } catch {
      return false;
    }
  }
  return true;
}

function localState() {
  return {
    config: { provider: config.provider, hasKey: Boolean(config.apiKey), baseUrl: config.baseUrl },
    settings: state.settings,
    quota: publicQuota(),
    learned: state.learned,
  };
}

async function handleLocal(req, res, url) {
  const p = url.pathname;
  const m = req.method;
  if (p === '/local/state' && m === 'GET') return sendJson(res, 200, localState());
  if (p === '/local/settings' && m === 'POST') {
    const body = await readBody(req);
    if (typeof body.offline === 'boolean') state.settings.offline = body.offline;
    if (body.reserve != null && Number.isFinite(Number(body.reserve))) state.settings.reserve = Math.max(0, Math.floor(Number(body.reserve)));
    if (body.ratePerMinute != null && Number(body.ratePerMinute) >= 1) state.settings.ratePerMinute = Math.floor(Number(body.ratePerMinute));
    save();
    return sendJson(res, 200, localState());
  }
  if (p === '/local/learned/reset' && m === 'POST') {
    resetLearned();
    return sendJson(res, 200, localState());
  }
  if (p === '/local/log' && m === 'GET') {
    const limit = Math.min(500, Number(url.searchParams.get('limit')) || 100);
    return sendJson(res, 200, { entries: getLog(limit) });
  }
  if (p === '/local/log' && m === 'DELETE') {
    clearLog();
    return sendJson(res, 200, { ok: true });
  }
  if (p === '/local/cache' && m === 'GET') return sendJson(res, 200, cache.stats());
  if (p === '/local/cache' && m === 'DELETE') {
    const removed = cache.clear({
      endpoint: url.searchParams.get('endpoint') || null,
      expiredOnly: url.searchParams.get('expired') === '1',
    });
    return sendJson(res, 200, { removed });
  }
  return sendJson(res, 404, { error: 'Route locale inconnue' });
}

function serveStatic(res, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return sendJson(res, 400, { error: 'Chemin invalide' });
  }
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(config.publicDir, rel));
  if (!file.startsWith(config.publicDir + path.sep)) return sendJson(res, 403, { error: 'Interdit' });
  fs.readFile(file, (err, buf) => {
    if (err) {
      if (!path.extname(file)) return serveStatic(res, '/index.html');
      return sendJson(res, 404, { error: 'Fichier introuvable' });
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    if (p.startsWith('/api/') || p.startsWith('/local/')) {
      if (!isAllowedOrigin(req)) return sendJson(res, 403, { error: 'Origine refusée' });
    }
    if (p.startsWith('/api/')) {
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'GET uniquement' });
      const endpoint = p.slice(5).replace(/\/+$/, '');
      if (!ENDPOINT_RE.test(endpoint)) return sendJson(res, 400, { error: `Endpoint invalide : ${endpoint}` });
      const params = {};
      for (const [k, v] of url.searchParams) if (!RESERVED.has(k) && v !== '') params[k] = v;
      const flag = (k) => url.searchParams.get(k) === '1';
      const out = await query(endpoint, params, { refresh: flag('_refresh'), override: flag('_override'), cacheOnly: flag('_cacheonly') });
      return sendJson(res, 200, out);
    }
    if (p.startsWith('/local/')) return await handleLocal(req, res, url);
    return serveStatic(res, p);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    if (!(err instanceof HttpError)) console.error(err);
    sendJson(res, status, { error: err.message, ...(err.extra || {}), quota: publicQuota() });
  }
});

server.listen(config.port, config.host, () => {
  const where = `http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`;
  console.log(`\n  ParisLab — banc d'essai API-Football v3`);
  console.log(`  → ${where}`);
  console.log(`  Fournisseur : ${config.provider} (${config.baseUrl})`);
  console.log(`  Clé API     : ${config.apiKey ? 'configurée' : 'ABSENTE — renseignez API_FOOTBALL_KEY dans .env'}`);
  console.log(`  Limiteur    : ${state.settings.ratePerMinute} req/min · réserve quotidienne : ${state.settings.reserve}`);
  console.log(`  Hors-ligne  : ${state.settings.offline ? 'OUI (cache uniquement)' : 'non'}\n`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    try {
      flush();
    } finally {
      process.exit(0);
    }
  });
}
