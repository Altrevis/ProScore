import { store } from './store.js';
import { html, setHTML, fmt, hashPath, hashQuery, go } from './util.js';
import { refreshLocal, onLocal, local, learned } from './local.js';
import { simActive, nowMs, setSim, suggestedSimDate } from './clock.js';
import { renderSlip, bindSlip, toggleSel } from './slip.js';
import { errorBox, POPULAR } from './components.js';
import { toast } from './toast.js';

import matchesView from './views/matches.js';
import liveView from './views/live.js';
import matchView from './views/match.js';
import competitionsView from './views/competitions.js';
import leagueView from './views/league.js';
import teamView from './views/team.js';
import playerView from './views/player.js';
import oddsView from './views/odds.js';
import betsView from './views/bets.js';
import explorerView from './views/explorer.js';
import quotaView from './views/quota.js';
import searchView from './views/search.js';

const ROUTES = [
  ['/', matchesView],
  ['/live', liveView],
  ['/match/:id', matchView],
  ['/competitions', competitionsView],
  ['/competitions/:country', competitionsView],
  ['/league/:id', leagueView],
  ['/team/:id', teamView],
  ['/player/:id', playerView],
  ['/odds', oddsView],
  ['/bets', betsView],
  ['/explorer', explorerView],
  ['/quota', quotaView],
  ['/search', searchView],
];

function matchRoute(pattern, path) {
  const pp = pattern.split('/');
  const xp = path.split('/');
  if (pp.length !== xp.length) return null;
  const params = {};
  for (let i = 0; i < pp.length; i++) {
    if (pp[i].startsWith(':')) params[pp[i].slice(1)] = decodeURIComponent(xp[i]);
    else if (pp[i] !== xp[i]) return null;
  }
  return params;
}

/* ---------------- Routeur ---------------- */
let navToken = 0;
async function render() {
  const token = ++navToken;
  const path = hashPath();
  const query = Object.fromEntries(hashQuery());
  const viewEl = document.getElementById('view');
  // Nouveau conteneur à chaque navigation : les réponses tardives d'une page quittée écrivent dans le vide.
  const root = document.createElement('div');
  root.className = 'page';
  viewEl.replaceChildren(root);
  document.body.classList.remove('slip-open');
  document.querySelectorAll('[data-nav]').forEach((a) => {
    const nav = a.dataset.nav;
    a.classList.toggle('active', nav === '/' ? path === '/' : path === nav || path.startsWith(`${nav}/`));
  });
  for (const [pattern, view] of ROUTES) {
    const params = matchRoute(pattern, path);
    if (!params) continue;
    try {
      await view(root, { params, query, isCurrent: () => token === navToken });
    } catch (e) {
      console.error(e);
      setHTML(root, errorBox(e));
    }
    return;
  }
  setHTML(root, html`<div class="empty">Page introuvable. <a href="#/">Retour aux matchs</a></div>`);
}

/* ---------------- Barre du haut ---------------- */
function drawQuotaPill() {
  const el = document.getElementById('quota-pill');
  const s = local();
  if (!s) return setHTML(el, html`<span class="dot bad"></span> serveur ?`);
  const q = s.quota || {};
  const rem = q.remainingDay;
  const lim = q.limitDay;
  const level = rem == null ? '' : rem <= (q.reserve ?? 5) ? 'bad' : lim && rem < lim * 0.3 ? 'warn' : 'ok';
  setHTML(
    el,
    html`<span class="dot ${s.config?.hasKey === false ? 'bad' : level}"></span>
      ${s.config?.hasKey === false ? 'pas de clé API' : html`<b>${rem ?? '?'}</b>/${lim ?? '?'} req.`}
      ${q.offline ? html`<span class="tag">hors-ligne</span>` : ''}`,
  );
  el.title = `Quota du jour : ${rem ?? '?'} restantes sur ${lim ?? '?'} · ${q.upstreamToday ?? 0} appels API, ${q.hitsToday ?? 0} réponses du cache · limiteur ${q.throttle?.inLastMinute ?? 0}/${q.throttle?.limit ?? '?'} par minute`;
}

function drawClockPill() {
  const el = document.getElementById('clock-pill');
  el.classList.toggle('sim', simActive());
  setHTML(el, simActive() ? html`⏱ Simulation : <b>${new Date(nowMs()).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</b>` : '⏱ Temps réel');
}

function drawWallet() {
  const s = store.get();
  setHTML(document.getElementById('wallet-pill'), html`💰 ${fmt.money(s.wallet.balance)}`);
  document.getElementById('slip-count').textContent = s.slip.selections.length;
}

/* ---------------- Horloge de simulation ---------------- */
const toLocalInput = (ms) => {
  const d = new Date(ms);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

function openClock() {
  const dlg = document.getElementById('clock-dlg');
  const input = document.getElementById('sim-input');
  input.value = toLocalInput(nowMs());
  const L = learned().seasons;
  const seasons = L ? [L.to, L.from].filter((v, i, a) => a.indexOf(v) === i) : [2023, 2022];
  setHTML(
    document.getElementById('sim-presets'),
    html`<span class="muted small">${L ? `Saisons accessibles détectées : ${L.from}→${L.to}` : 'Raccourcis :'}</span>
    ${seasons.map((y) => html`<button type="button" class="btn small ghost" data-preset="${suggestedSimDate(y).getTime()}">Saison ${y} (${suggestedSimDate(y).toLocaleDateString('fr-FR')})</button>`)}`,
  );
  dlg.showModal();
}

function bindClock() {
  const dlg = document.getElementById('clock-dlg');
  const input = document.getElementById('sim-input');
  dlg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.shift) input.value = toLocalInput(new Date(input.value || nowMs()).getTime() + Number(b.dataset.shift));
    if (b.dataset.preset) input.value = toLocalInput(Number(b.dataset.preset));
  });
  dlg.addEventListener('close', () => {
    if (dlg.returnValue === 'apply' && input.value) {
      setSim(new Date(input.value));
      toast(`Simulation : ${new Date(input.value).toLocaleString('fr-FR')}`, 'info');
    } else if (dlg.returnValue === 'real') {
      setSim(null);
      toast('Retour au temps réel', 'info');
    }
  });
}

/* ---------------- Démarrage ---------------- */
function init() {
  setHTML(
    document.getElementById('popular-leagues'),
    POPULAR.map((l) => html`<a href="#/league/${l.id}" class="sub">${l.name}</a>`),
  );

  const slipEl = document.getElementById('betslip');
  bindSlip(slipEl);
  renderSlip(slipEl);
  drawWallet();
  drawClockPill();
  bindClock();

  let lastSim = store.get().settings.simDate;
  let lastTz = store.get().settings.timezone;
  store.subscribe((s) => {
    renderSlip(slipEl);
    drawWallet();
    drawClockPill();
    const ids = new Set(s.slip.selections.map((x) => x.id));
    document.querySelectorAll('.odd[data-sel-id]').forEach((b) => b.classList.toggle('active', ids.has(b.dataset.selId)));
    if (s.settings.simDate !== lastSim || s.settings.timezone !== lastTz) {
      lastSim = s.settings.simDate;
      lastTz = s.settings.timezone;
      render(); // l'horloge a changé : on recalcule ce qui est masqué / pariable
    }
  });

  onLocal(drawQuotaPill);
  refreshLocal().then(drawQuotaPill);

  document.addEventListener('click', (e) => {
    const pick = e.target.closest('[data-action="pick"]');
    if (pick) {
      e.preventDefault();
      toggleSel(pick.dataset.selId);
      return;
    }
    if (e.target.closest('[data-action="open-clock"]')) {
      e.preventDefault();
      openClock();
      return;
    }
    const sim = e.target.closest('[data-action="sim-season"]');
    if (sim) {
      e.preventDefault();
      const d = suggestedSimDate(Number(sim.dataset.season));
      setSim(d);
      toast(`Simulation : ${d.toLocaleString('fr-FR')} (saison ${sim.dataset.season})`, 'info');
    }
  });

  document.getElementById('search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = new FormData(e.target).get('q');
    if (String(q).trim()) go('/search', { q: String(q).trim() });
  });
  document.getElementById('slip-toggle').addEventListener('click', () => document.body.classList.toggle('slip-open'));

  window.addEventListener('hashchange', render);
  render();
}

init();
