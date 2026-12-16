import { html, raw, fmt, setHTML } from './util.js';
import { store } from './store.js';
import { maskFixture, simActive, LIVE, FINISHED, bettable, suggestedSimDate } from './clock.js';
import { get1x2, onOdds, KIND_LABEL } from './odds.js';
import { registerSel, selId, isSelected } from './slip.js';
import { isAutoMarket } from './settle.js';
import { learned } from './local.js';

/* IDs de ligues connus de l'API-Football (raccourcis, aucun appel API). */
export const POPULAR = [
  { id: 61, name: 'Ligue 1', country: 'France' },
  { id: 39, name: 'Premier League', country: 'Angleterre' },
  { id: 140, name: 'La Liga', country: 'Espagne' },
  { id: 135, name: 'Serie A', country: 'Italie' },
  { id: 78, name: 'Bundesliga', country: 'Allemagne' },
  { id: 2, name: 'Ligue des champions', country: 'Europe' },
  { id: 3, name: 'Ligue Europa', country: 'Europe' },
  { id: 848, name: 'Ligue Conférence', country: 'Europe' },
  { id: 62, name: 'Ligue 2', country: 'France' },
  { id: 1, name: 'Coupe du monde', country: 'Monde' },
  { id: 4, name: 'Euro', country: 'Europe' },
];
const POP_ORDER = new Map(POPULAR.map((l, i) => [l.id, i]));

export const STATUS_FR = {
  TBD: 'Horaire à définir',
  NS: 'À venir',
  '1H': '1re mi-temps',
  HT: 'Mi-temps',
  '2H': '2e mi-temps',
  ET: 'Prolongation',
  BT: 'Pause prolong.',
  P: 'Tirs au but',
  SUSP: 'Suspendu',
  INT: 'Interrompu',
  FT: 'Terminé',
  AET: 'Terminé a.p.',
  PEN: 'Terminé t.a.b.',
  PST: 'Reporté',
  CANC: 'Annulé',
  ABD: 'Abandonné',
  AWD: 'Tapis vert',
  WO: 'Forfait',
  LIVE: 'En cours',
};

/* ---------- Petits blocs ---------- */
export const loader = (t = 'Chargement…') => html`<div class="loader"><span class="spin"></span>${t}</div>`;
export const empty = (t) => html`<div class="empty">${t}</div>`;
export const notice = (t, cls = '') => html`<div class="notice ${cls}">${t}</div>`;
export function img(src, cls = 'logo', alt = '') {
  return src ? html`<img class="${cls}" src="${src}" alt="${alt}" loading="lazy" referrerpolicy="no-referrer">` : html`<span class="${cls} ph"></span>`;
}
export function table(cols, rows, cls = '') {
  return html`<div class="table-wrap"><table class="tbl ${cls}"><thead><tr>${cols.map((c) => html`<th>${c}</th>`)}</tr></thead>
    <tbody>${rows.map((r) => html`<tr>${r.map((c) => html`<td>${c}</td>`)}</tr>`)}</tbody></table></div>`;
}
export function kv(pairs) {
  return html`<dl class="kv">${pairs.filter(([, v]) => v != null && v !== '').map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>`;
}
export function formBadges(form) {
  if (!form) return '';
  const map = { W: ['V', 'w'], D: ['N', 'd'], L: ['D', 'l'] };
  return html`<span class="form">${[...String(form)].map((c) => html`<i class="${map[c]?.[1] || ''}">${map[c]?.[0] || c}</i>`)}</span>`;
}

/* ---------- Explorateur / source ---------- */
export function explorerHref(endpoint, params = {}) {
  const sp = new URLSearchParams({ _e: endpoint });
  for (const [k, v] of Object.entries(params || {})) if (v != null && v !== '') sp.set(k, v);
  return `#/explorer?${sp}`;
}
export function cacheBadge(m) {
  if (!m) return '';
  if (m.cache === 'HIT') return html`<span class="badge ok" title="Expire dans ${fmt.dur((m.expiresAt - Date.now()) / 1000)}">cache · ${fmt.ago(m.fetchedAt)}</span>`;
  if (m.cache === 'MISS') return html`<span class="badge warn">API · 1 requête · ${m.upstreamMs} ms</span>`;
  return html`<span class="badge muted" title="${m.note || 'Réponse expirée servie depuis le cache'}">cache expiré · ${fmt.ago(m.fetchedAt)}</span>`;
}
/** Ligne "GET /endpoint?… · cache · ouvrir dans l'explorateur" sous chaque bloc de données. */
export function sourceLine(res) {
  if (!res?.meta) return '';
  return html`<div class="source"><code>GET /${res.meta.key}</code> ${cacheBadge(res.meta)}
    ${res.meta.note ? html`<span class="muted">${res.meta.note}</span>` : ''}
    <a href="${explorerHref(res.endpoint, res.params)}">{ } explorateur</a></div>`;
}

export function errorBox(err) {
  const L = learned();
  const hints = [];
  if (err?.plan) {
    hints.push('Donnée bloquée par votre plan (gratuit).');
    if (L.seasons) hints.push(`Saisons accessibles détectées : ${L.seasons.from} → ${L.seasons.to}.`);
    if (L.dates) hints.push(html`Dates accessibles détectées : ${L.dates.from} → ${L.dates.to}. <a href="#/?date=${L.dates.to}">Voir les matchs du ${L.dates.to}</a>`);
    if (L.seasons) {
      hints.push(html`<button class="btn small" data-action="sim-season" data-season="${L.seasons.to}">Simuler une date de la saison ${L.seasons.to}</button>
        <span class="muted">(${suggestedSimDate(L.seasons.to).toLocaleString('fr-FR')})</span>`);
    } else {
      hints.push(html`Astuce : utilisez l'<a href="#" data-action="open-clock">horloge de simulation</a> pour vous placer dans une saison accessible.`);
    }
  }
  if (err?.status === 429) hints.push(html`La réserve protège votre quota. Réglable dans <a href="#/quota">Quota &amp; diagnostic</a>.`);
  if (err?.status === 409) hints.push(html`Le mode hors-ligne est actif. Désactivez-le dans <a href="#/quota">Quota &amp; diagnostic</a>.`);
  if (err?.kind === 'api' && err?.errors?.some(([k]) => /token|key|access/i.test(k))) hints.push('Vérifiez la clé API dans le fichier .env puis relancez le serveur.');
  return html`<div class="error-box ${err?.plan ? 'plan' : ''}">
    <b>${err?.plan ? 'Restriction du plan' : 'Erreur'}</b>
    <p>${err?.message || String(err)}</p>
    ${hints.map((h) => html`<p class="hint">${h}</p>`)}
    ${err?.endpoint ? html`<a class="small" href="${explorerHref(err.endpoint, err.params)}">Rejouer dans l'explorateur</a>` : ''}
  </div>`;
}

/* ---------- Matchs ---------- */
export function statusBadge(f) {
  const st = f.fixture.status;
  const s = st.short;
  if (LIVE.has(s)) return html`<span class="st live">${st.elapsed != null ? `${st.elapsed}'` : STATUS_FR[s] || s}</span>`;
  if (s === 'NS' || s === 'TBD') return html`<span class="st">${fmt.time(f.fixture.timestamp)}</span>`;
  return html`<span class="st ${FINISHED.has(s) ? 'done' : 'off'}" title="${st.long}">${STATUS_FR[s] || s}</span>`;
}

export function valueLabel(value, f) {
  const v = String(value);
  const map = { Home: f.teams.home.name, Away: f.teams.away.name, Draw: 'Nul', Yes: 'Oui', No: 'Non', Odd: 'Impair', Even: 'Pair' };
  if (map[v]) return map[v];
  if (/^(Home|Draw|Away)\/(Home|Draw|Away)$/.test(v)) return v.split('/').map((p) => map[p]).join(' ou ');
  return v.replace(/^Over\b/, 'Plus de').replace(/^Under\b/, 'Moins de');
}

export function makeSel(f, market, value, odd, source, extra = {}) {
  return {
    id: selId(f.fixture.id, market, value),
    fixtureId: f.fixture.id,
    kickoff: f.fixture.timestamp,
    home: f.teams.home.name,
    away: f.teams.away.name,
    league: f.league?.name,
    market,
    value: String(value),
    label: valueLabel(value, f),
    odd: Number(odd),
    source,
    ...extra,
  };
}

export function oddButton(sel, label) {
  registerSel(sel);
  return html`<button class="odd ${isSelected(sel.id) ? 'active' : ''}" data-action="pick" data-sel-id="${sel.id}"
    title="${sel.market} · ${sel.label} · ${sel.source}"><span>${label ?? sel.label}</span><b>${fmt.odd(sel.odd)}</b></button>`;
}

/** Les 3 boutons 1 / X / 2 d'une ligne de match (si des cotes sont connues). */
export function oddsCell(fRaw) {
  const f = maskFixture(fRaw);
  const o = get1x2(f.fixture.id);
  const live = Boolean(o && o.entry.kind === 'live' && LIVE.has(f.fixture.status.short) && !simActive());
  if (!bettable(fRaw) && !live) return '';
  if (!o || !o.home) return html`<span class="odd ph">1</span><span class="odd ph">X</span><span class="odd ph">2</span>`;
  const mk = (v, lbl) =>
    v ? oddButton(makeSel(f, o.market, v.value, v.odd, o.entry.source, { live, kind: o.entry.kind }), lbl) : html`<span class="odd ph">${lbl}</span>`;
  return html`${mk(o.home, '1')}${mk(o.draw, 'X')}${mk(o.away, '2')}<span class="odd-src k-${o.entry.kind}" title="${o.entry.source}">${KIND_LABEL[o.entry.kind]}</span>`;
}

export function fixtureRow(fRaw, opts = {}) {
  const f = maskFixture(fRaw);
  const g = f.goals;
  const score = g.home != null ? `${g.home} - ${g.away}` : f._masked && f.fixture.status.short === 'LIVE' ? '? - ?' : '–';
  const t = f.teams;
  return html`<div class="fx-row ${LIVE.has(f.fixture.status.short) ? 'is-live' : ''}" data-fixture="${f.fixture.id}">
    <div class="fx-time">${statusBadge(f)}${opts.showDate ? html`<small>${fmt.dateShort(f.fixture.timestamp)}</small>` : ''}</div>
    <a class="fx-teams" href="#/match/${f.fixture.id}">
      <span class="team home ${t.home.winner ? 'win' : ''}"><span class="nm">${t.home.name}</span>${img(t.home.logo)}</span>
      <span class="score">${score}</span>
      <span class="team away ${t.away.winner ? 'win' : ''}">${img(t.away.logo)}<span class="nm">${t.away.name}</span></span>
    </a>
    <div class="fx-odds" data-odds-for="${f.fixture.id}">${oddsCell(fRaw)}</div>
  </div>`;
}

export function fixtureGroups(fixtures, { filter = '', onlyPopular = false } = {}) {
  const q = filter.trim().toLowerCase();
  const groups = new Map();
  for (const f of fixtures) {
    if (onlyPopular && !POP_ORDER.has(f.league.id)) continue;
    if (q && ![f.league.name, f.league.country, f.teams.home.name, f.teams.away.name].some((s) => s?.toLowerCase().includes(q))) continue;
    if (!groups.has(f.league.id)) groups.set(f.league.id, { league: f.league, fixtures: [] });
    groups.get(f.league.id).fixtures.push(f);
  }
  return [...groups.values()].sort(
    (a, b) =>
      (POP_ORDER.get(a.league.id) ?? 999) - (POP_ORDER.get(b.league.id) ?? 999) ||
      String(a.league.country).localeCompare(String(b.league.country)) ||
      String(a.league.name).localeCompare(String(b.league.name)),
  );
}

export function groupHeader(league, tools = '') {
  return html`<div class="grp-head">
    ${img(league.flag, 'flag')}${img(league.logo, 'logo sm')}
    <a href="#/league/${league.id}?season=${league.season}"><b>${league.name}</b> <span class="muted">${league.country}</span></a>
    <span class="grp-tools">${tools}</span>
  </div>`;
}

/** Met à jour les cellules de cotes quand le carnet change, tant que le conteneur est affiché. */
export function bindOddsRefresh(container, fixturesById) {
  const off = onOdds((ids) => {
    if (!container.isConnected) return off();
    for (const id of ids) {
      const cell = container.querySelector(`[data-odds-for="${id}"]`);
      const f = fixturesById.get(id);
      if (cell && f) setHTML(cell, oddsCell(f));
    }
  });
}

/** Grille de marchés (tous les types de paris d'un bookmaker / d'une source). */
export function marketsGrid(f, markets, source, canBet, extra = {}) {
  if (!markets?.length) return empty('Aucun marché.');
  return html`<div class="markets">${markets.map(
    (m) => html`<div class="market">
      <div class="market-name">${m.name}
        ${isAutoMarket(m.name) ? html`<span class="auto" title="Réglé automatiquement">✓</span>` : html`<span class="manual" title="Réglage manuel dans Mes paris">✋</span>`}
      </div>
      <div class="market-values">${m.values.map((v) =>
        canBet
          ? oddButton(makeSel(f, m.name, v.value, v.odd, source, extra), valueLabel(v.value, f))
          : html`<span class="odd off"><span>${valueLabel(v.value, f)}</span><b>${fmt.odd(v.odd)}</b></span>`,
      )}</div>
    </div>`,
  )}</div>`;
}

/* ---------- Onglets (rendu paresseux, un panneau par onglet) ---------- */
export function tabs(container, items, { active, onChange } = {}) {
  setHTML(container, html`<div class="tabs" role="tablist">${items.map((t) => html`<button class="tab" data-tab="${t.id}">${t.label}</button>`)}</div><div class="tab-panels"></div>`);
  const panels = container.querySelector('.tab-panels');
  const done = new Map();
  function show(id) {
    container.querySelectorAll(':scope > .tabs .tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === id));
    for (const [k, p] of done) p.hidden = k !== id;
    if (!done.has(id)) {
      const p = document.createElement('div');
      p.className = 'tab-panel';
      panels.appendChild(p);
      done.set(id, p);
      const item = items.find((t) => t.id === id);
      Promise.resolve()
        .then(() => item.render(p))
        .catch((e) => setHTML(p, errorBox(e)));
    }
    onChange?.(id);
  }
  container.querySelector('.tabs').addEventListener('click', (e) => {
    const b = e.target.closest('.tab');
    if (b) show(b.dataset.tab);
  });
  show(active && items.some((t) => t.id === active) ? active : items[0].id);
  return { show };
}

/**
 * Bloc "économe en quota" : affiche gratuitement ce qui est déjà en cache,
 * sinon propose un bouton (ou charge directement si "chargement auto" est activé).
 */
export async function lazy(el, { label, cost = 1, load, render, intro = '', auto }) {
  const autoLoad = auto ?? store.get().settings.autoLoad;
  const run = async (opts) => {
    setHTML(el, loader());
    const res = await load(opts);
    await render(el, res);
  };
  try {
    await run({ cacheOnly: true });
    return;
  } catch (e) {
    if (!e.notCached) {
      setHTML(el, errorBox(e));
      return;
    }
  }
  const go = () => run({}).catch((e) => setHTML(el, errorBox(e)));
  if (autoLoad) return go();
  setHTML(el, html`${intro ? html`<p class="muted small">${intro}</p>` : ''}<div class="lazy">
    <button class="btn" data-lazy>Charger ${label}</button>
    <span class="cost">≈ ${cost} requête${cost > 1 ? 's' : ''} API, puis gratuit (cache)</span></div>`);
  el.querySelector('[data-lazy]').addEventListener('click', go, { once: true });
}

/* ---------- Visionneuse JSON ---------- */
export function jsonTree(v, depth = 0, key = null) {
  const k = key != null ? html`<span class="jk">${key}</span>: ` : '';
  if (v === null || v === undefined) return html`<div class="jl">${k}<span class="jn">null</span></div>`;
  if (typeof v === 'object') {
    const isArr = Array.isArray(v);
    const entries = isArr ? v.map((x, i) => [i, x]) : Object.entries(v);
    if (!entries.length) return html`<div class="jl">${k}<span class="jp">${isArr ? '[]' : '{}'}</span></div>`;
    const LIMIT = 300;
    return html`<details class="jd" ${depth < 2 ? raw('open') : ''}><summary>${k}<span class="jp">${isArr ? `Array[${v.length}]` : `{${entries.length}}`}</span></summary>
      ${entries.slice(0, LIMIT).map(([kk, vv]) => jsonTree(vv, depth + 1, kk))}
      ${entries.length > LIMIT ? html`<div class="jl muted">… ${entries.length - LIMIT} éléments de plus (voir « JSON brut »)</div>` : ''}
    </details>`;
  }
  const cls = typeof v === 'string' ? 'js' : typeof v === 'number' ? 'jnum' : 'jb';
  return html`<div class="jl">${k}<span class="${cls}">${typeof v === 'string' ? JSON.stringify(v) : String(v)}</span></div>`;
}

export function percentBar(label, home, away) {
  const h = parseFloat(home) || 0;
  const a = parseFloat(away) || 0;
  const tot = h + a || 1;
  return html`<div class="pbar"><span class="pv">${home ?? '—'}</span><div class="bar"><i style="width:${(h / tot) * 100}%"></i><i class="b" style="width:${(a / tot) * 100}%"></i></div><span class="pv">${away ?? '—'}</span><small>${label}</small></div>`;
}
