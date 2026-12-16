import { store } from './store.js';

/* ---------- Templates HTML sûrs : tout ce qui est interpolé est échappé, sauf raw()/html`` ---------- */
export class Raw {
  constructor(s) {
    this.s = s;
  }
  toString() {
    return this.s;
  }
}
export const raw = (s) => new Raw(s == null ? '' : String(s));
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

function rend(v) {
  if (v == null || v === false || v === true) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(rend).join('');
  return esc(v);
}
export function html(strings, ...vals) {
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += rend(vals[i]) + strings[i + 1];
  return new Raw(out);
}
export function setHTML(el, content) {
  if (el) el.innerHTML = rend(content);
  return el;
}
export const attr = (cond, name) => (cond ? raw(name) : '');

/* ---------- Formats ---------- */
const tz = () => store.get().settings.timezone || 'Europe/Paris';
const dtf = (opts) => new Intl.DateTimeFormat('fr-FR', { timeZone: tz(), ...opts });

export const fmt = {
  time: (ts) => dtf({ hour: '2-digit', minute: '2-digit' }).format(ts * 1000),
  date: (ts) => dtf({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(ts * 1000),
  dateShort: (ts) => dtf({ day: '2-digit', month: '2-digit', year: '2-digit' }).format(ts * 1000),
  dateTime: (ts) => dtf({ day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(ts * 1000),
  dayLabel: (iso) =>
    new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(
      new Date(`${iso}T12:00:00Z`),
    ),
  iso: (s) => (s ? new Date(s).toLocaleString('fr-FR', { timeZone: tz() }) : '—'),
  money: (n) => Number(n || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' }),
  odd: (n) => (Number.isFinite(Number(n)) ? Number(n).toFixed(2) : '—'),
  num: (n) => (n == null ? '—' : Number(n).toLocaleString('fr-FR')),
  bytes: (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} Mo` : `${Math.round(n / 1e3)} ko`),
  ago(ms) {
    const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
    return `il y a ${fmt.dur(s)}`;
  },
  dur(sec) {
    const s = Math.round(Math.abs(sec));
    if (s < 60) return `${s} s`;
    if (s < 3600) return `${Math.round(s / 60)} min`;
    if (s < 86400) return `${Math.round(s / 3600)} h`;
    return `${Math.round(s / 86400)} j`;
  },
};

/** Date YYYY-MM-DD dans le fuseau choisi. */
export function isoDay(date = new Date(), timeZone = tz()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
export function addDays(iso, n) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const round2 = (n) => Math.round(n * 100) / 100;
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
export const byTime = (a, b) => a.fixture.timestamp - b.fixture.timestamp;
export const stripAccents = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '');
export function debounce(fn, ms) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

/* ---------- Hash router helpers ---------- */
export function hashPath() {
  const h = location.hash.slice(1) || '/';
  const i = h.indexOf('?');
  return i >= 0 ? h.slice(0, i) : h;
}
export function hashQuery() {
  const h = location.hash.slice(1);
  const i = h.indexOf('?');
  return new URLSearchParams(i >= 0 ? h.slice(i + 1) : '');
}
/** Modifie la query string sans relancer le rendu de la page. */
export function replaceQuery(patch) {
  const q = hashQuery();
  for (const [k, v] of Object.entries(patch)) {
    if (v == null || v === '') q.delete(k);
    else q.set(k, v);
  }
  const s = q.toString();
  history.replaceState(null, '', `#${hashPath()}${s ? `?${s}` : ''}`);
}
export function go(path, query = {}) {
  const q = new URLSearchParams(Object.entries(query).filter(([, v]) => v != null && v !== '')).toString();
  location.hash = `${path}${q ? `?${q}` : ''}`;
}
