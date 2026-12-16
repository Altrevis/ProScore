import { api } from '../api.js';
import { store } from '../store.js';
import { html, setHTML, go, replaceQuery } from '../util.js';
import { defaultSeason } from '../clock.js';
import { loader, errorBox, empty, img, table, kv, sourceLine, tabs, lazy, jsonTree, notice } from '../components.js';
import { transfersView } from './team.js';

export default async function playerView(el, { params, query }) {
  const id = Number(params.id);
  const season = Number(query.season) || defaultSeason();
  setHTML(el, loader());
  let res;
  try {
    res = await api('players', { id, season });
  } catch (e) {
    setHTML(el, html`${errorBox(e)}<div id="tabs"></div>`);
    res = null;
  }
  const item = res?.response?.[0];
  store.remember({ player: id });
  const P = item?.player;

  if (res) {
    setHTML(
      el,
      html`
      <div class="page-head league-head">
        <div class="title">${img(P?.photo, 'avatar xl')}<div><h1>${P?.name || `Joueur #${id}`}</h1>
          <p class="muted">${P ? `${P.firstname || ''} ${P.lastname || ''} · ${P.nationality || ''} · ${P.age ?? '?'} ans` : ''} · #${id}</p></div></div>
        <form id="sform" class="toolbar"><label>Saison <input name="season" type="number" min="1990" max="2100" value="${season}" style="width:6em"></label><button class="btn small">OK</button></form>
      </div>
      ${P ? kv([
        ['Naissance', `${P.birth?.date || ''} ${P.birth?.place || ''} ${P.birth?.country ? `(${P.birth.country})` : ''}`],
        ['Taille / poids', `${P.height || '—'} / ${P.weight || '—'}`],
        ['Blessé', P.injured ? 'oui' : 'non'],
      ]) : notice(`Aucune statistique pour la saison ${season}. Essayez une autre saison (onglet « Saisons ») ou le profil.`, 'warn')}
      ${sourceLine(res)}
      <div id="tabs"></div>`,
    );
    el.querySelector('#sform').addEventListener('submit', (e) => {
      e.preventDefault();
      go(`/player/${id}`, { season: new FormData(e.target).get('season'), tab: query.tab });
    });
  }

  const lz = (label, endpoint, p, renderFn) => (panel) =>
    lazy(panel, {
      label,
      load: (o) => api(endpoint, p, o),
      render: (x, r) => setHTML(x, html`${renderFn(r.response, r)}${sourceLine(r)}`),
    });

  tabs(
    el.querySelector('#tabs'),
    [
      { id: 'stats', label: `Stats ${season}`, render: (p) => setHTML(p, statsView(item?.statistics)) },
      { id: 'seasons', label: 'Saisons', render: lz('les saisons du joueur', 'players/seasons', { player: id }, (r) => seasonsView(r, id)) },
      { id: 'teams', label: 'Clubs', render: lz('ses équipes', 'players/teams', { player: id }, teamsView) },
      { id: 'trophies', label: 'Palmarès', render: lz('le palmarès', 'trophies', { player: id }, trophiesView) },
      { id: 'sidelined', label: 'Indisponibilités', render: lz('les indisponibilités', 'sidelined', { player: id }, sidelinedView) },
      { id: 'transfers', label: 'Transferts', render: lz('les transferts', 'transfers', { player: id }, (r) => transfersView(r)) },
      { id: 'profile', label: 'Profil', render: lz('le profil', 'players/profiles', { player: id }, (r) => html`<div class="json">${jsonTree(r)}</div>`) },
      { id: 'json', label: 'JSON', render: (p) => setHTML(p, item ? html`<div class="json">${jsonTree(item)}</div>` : empty('Rien à afficher.')) },
    ],
    { active: query.tab, onChange: (t) => replaceQuery({ tab: t === 'stats' ? null : t }) },
  );
}

function statsView(stats) {
  if (!stats?.length) return empty('Aucune statistique pour cette saison.');
  return table(
    ['Compétition', 'Équipe', 'MJ', 'Tit.', 'Min', 'Note', 'Buts', 'PD', 'Tirs (cadrés)', 'Passes (préc.)', 'Dribbles', 'Duels', 'Cartons'],
    stats.map((s) => [
      html`<a href="#/league/${s.league?.id}?season=${s.league?.season}">${img(s.league?.logo, 'logo sm')} ${s.league?.name}</a>`,
      html`<a href="#/team/${s.team?.id}">${img(s.team?.logo)} ${s.team?.name}</a>`,
      s.games?.appearences ?? 0,
      s.games?.lineups ?? 0,
      s.games?.minutes ?? 0,
      s.games?.rating ? Number(s.games.rating).toFixed(2) : '—',
      s.goals?.total ?? 0,
      s.goals?.assists ?? 0,
      `${s.shots?.total ?? 0} (${s.shots?.on ?? 0})`,
      `${s.passes?.total ?? 0} (${s.passes?.accuracy ?? '—'})`,
      `${s.dribbles?.success ?? 0}/${s.dribbles?.attempts ?? 0}`,
      `${s.duels?.won ?? 0}/${s.duels?.total ?? 0}`,
      `🟨 ${s.cards?.yellow ?? 0} · 🟥 ${s.cards?.red ?? 0}`,
    ]),
  );
}

function seasonsView(list, id) {
  if (!list?.length) return empty('Aucune saison.');
  return html`<div class="toolbar wrap">${[...list].reverse().map((y) => html`<a class="btn small" href="#/player/${id}?season=${y}">${y}</a>`)}</div>`;
}
function teamsView(list) {
  if (!list?.length) return empty('Aucune équipe.');
  return table(['Équipe', 'Saisons'], list.map((x) => [html`<a href="#/team/${x.team.id}">${img(x.team.logo)} ${x.team.name}</a>`, (x.seasons || []).join(', ')]));
}
function trophiesView(list) {
  if (!list?.length) return empty('Aucun trophée.');
  return table(['Compétition', 'Pays', 'Saison', 'Place'], list.map((t) => [t.league, t.country, t.season, t.place === 'Winner' ? html`<b>🏆 ${t.place}</b>` : t.place]));
}
function sidelinedView(list) {
  if (!list?.length) return empty('Aucune indisponibilité.');
  return table(['Type', 'Début', 'Fin'], list.map((s) => [s.type, s.start, s.end]));
}
