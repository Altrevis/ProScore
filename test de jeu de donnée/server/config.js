import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Chargeur .env minimal (pas de dépendance). Les variables déjà définies dans l'environnement gagnent. */
function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
loadEnvFile(path.join(ROOT, '.env'));

const provider = (process.env.API_PROVIDER || 'apisports').toLowerCase();
const intEnv = (name, fallback) => {
  const v = process.env[name];
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) ? n : fallback;
};

export const config = {
  root: ROOT,
  publicDir: path.join(ROOT, 'public'),
  dataDir: process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data'),
  port: intEnv('PORT', 3000),
  host: process.env.HOST || '127.0.0.1',
  apiKey: (process.env.API_FOOTBALL_KEY || '').trim(),
  provider,
  baseUrl:
    process.env.API_BASE_URL ||
    (provider === 'rapidapi' ? 'https://api-football-v1.p.rapidapi.com/v3' : 'https://v3.football.api-sports.io'),
  ratePerMinute: Math.max(1, intEnv('RATE_PER_MINUTE', 10)),
  dailyReserve: Math.max(0, intEnv('DAILY_RESERVE', 5)),
};
