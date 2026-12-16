import { api } from '../api.js';
import { store } from '../store.js';
import { html, setHTML, byTime, go, replaceQuery, fmt } from '../util.js';
import { defaultSeason } from '../clock.js';
import {
  loader, errorBox, empty, img, table, kv, sourceLine, tabs, lazy, jsonTree, fixtureRow, bindOddsRefresh, formBadges, percentBar,
} from '../components.js';
import { injuriesTable } from './match.js';

const tz = () => store.get().settings.timezone;

export default async function teamView(el, { params, query }) {
  const id = Number(params.id);
  const season = Number(query.season) || Number(store.get().recent.season) || defaultSeason();
  const league = query.league ? Number(query.league) : null;
  setHTML(el, loader());
  let res;
  try {
    res = await api('teams', { id });
  } catch (e) {
    setHTML(el, errorBox(e));
    return;
  }
  const item = res.response?.[0];
  if (!item) {
    setHTML(el, empty(`Équipe #${id} introuvable.`));
    return;
  }
  const { team, venue } = item;
  store.remember({ team: id, venue: venue?.id, season });

  setHTML(
    el,
    html`
    <div class="page-head league-head">
      <div class="title">${img(team.logo, 'logo xl')}<div><h1>${team.name}</h1>
        <p class="muted">${team.country} · ${team.code || ''} · ${team.national ? 'Sélection nationale' : 'Club'}${team.founded ? ` · fondé en ${team.founded}` : ''} · #${id}</p></div></div>
      <form id="sform" class="toolbar"><label>Saison <input name="season" type="number" min="1990" max="2100" value="${season}" style="width:6em"></label><button class="btn small">OK</button></form>
    </div>
    ${venue?.id ? html`<div class="card venue">${img(venue.image, 'venue-img')}${kv([
      ['Stade', venue.name],
      ['Ville', venue.city],
      ['Adresse', venue.address],
      ['Capacité', fmt.num(venue.capacity)],
      ['Surface', venue.surface],
      ['ID stade', venue.id],
    ])}</div>` : ''}
    ${sourceLine(res)}
    <div id="tabs"></div>`,
  );
  el.querySelector('#sform').addEventListener('submit', (e) => {
    e.preventDefault();
    go(`/team/${id}`, { season: new FormData(e.target).get('season'), league, tab: query.tab });
  });

  const lz = (label, endpoint, p, renderFn) => (panel) =>
    lazy(panel, {
      label,
      load: (o) => api(endpoint, p, o),
      render: (x, r) => setHTML(x, html`${renderFn(r.response, r)}${sourceLine(r)}`),
    });

  tabs(
    el.querySelector('#tabs'),
    [
      { id: 'fixtures', label: `Matchs ${season}`, render: (p) => renderFixtures(p, id, season) },
      { id: 'stats', label: 'Statistiques', render: (p) => renderStats(p, id, season, league) },
      { id: 'squad', label: 'Effectif', render: lz("l'effectif", 'players/squads', { team: id }, squadView) },
      { id: 'coach', label: 'Entraîneur', render: lz("l'entraîneur", 'coachs', { team: id }, coachView) },
      { id: 'injuries', label: 'Absents', render: lz('les absents de la saison', 'injuries', { team: id, season, timezone: tz() }, injuriesTable) },
      { id: 'transfers', label: 'Transferts', render: lz('les transferts', 'transfers', { team: id }, (r) => transfersView(r, id)) },
      { id: 'leagues', label: 'Compétitions', render: lz('les compétitions de la saison', 'leagues', { team: id, season }, leaguesMini) },
      { id: 'seasons', label: 'Saisons', render: lz('les saisons disponibles', 'teams/seasons', { team: id }, (r) => seasonsView(r, id)) },
      { id: 'json', label: 'JSON', render: (p) => setHTML(p, html`<div class="json">${jsonTree(item)}</div>`) },
    ],
    { active: query.tab, onChange: (t) => replaceQuery({ tab: t === 'fixtures' ? null : t }) },
  );
}

async function renderFixtures(p, team, season) {
  setHTML(p, loader());
  const r = await api('fixtures', { team, season, timezone: tz() });
  const list = (r.response || []).sort(byTime);
  const byId = new Map(list.map((f) => [f.fixture.id, f]));
  setHTML(p, html`<div id="tl">${list.length ? list.map((f) => fixtureRow(f, { showDate: true })) : empty(`Aucun match en ${season}.`)}</div>${sourceLine(r)}`);
  bindOddsRefresh(p.querySelector('#tl'), byId);
}

/** /teams/statistics exige league + season + team : on propose les compétitions de l'équipe si league manque. */
async function renderStats(p, team, season, league) {
  if (!league) {
    return lazy(p, {
      label: 'les compétitions de cette saison',
      intro: '/teams/statistics a besoin d\'une compétition : choisissez-la (via /leagues?team=…&season=…).',
      load: (o) => api('leagues', { team, season }, o),
      render: (x, r) => {
        const ls = r.response || [];
        setHTML(
          x,
          html`${ls.length ? html`<div class="toolbar">${ls.map((l) => html`<button class="btn small" data-lg="${l.league.id}">${img(l.league.logo, 'logo sm')} ${l.league.name}</button>`)}</div>` : empty('Aucune compétition pour cette saison.')}
          <div id="st"></div>${sourceLine(r)}`,
        );
        x.querySelectorAll('[data-lg]').forEach((b) =>
          b.addEventListener('click', () => {
            replaceQuery({ league: b.dataset.lg, tab: 'stats' });
            statsBlock(x.querySelector('#st'), team, season, Number(b.dataset.lg));
          }),
        );
      },
    });
  }
  return statsBlock(p, team, season, league);
}

function statsBlock(p, team, season, league) {
  return lazy(p, {
    label: 'les statistiques',
    load: (o) => api('teams/statistics', { team, season, league }, o),
    render: (x, r) => setHTML(x, html`${teamStatsView(r.response)}${sourceLine(r)}`),
  });
}

function teamStatsView(s) {
  if (!s || Array.isArray(s) || !s.fixtures) return empty('Pas de statistiques.');
  const F = s.fixtures;
  const G = s.goals;
  const row = (label, o) => [label, o?.home ?? '—', o?.away ?? '—', o?.total ?? '—'];
  const minutes = (side) =>
    Object.entries(G?.[side]?.minute || {}).map(([k, v]) => html`<div class="pbar"><span class="pv">${v.total ?? 0}</span><div class="bar"><i style="width:${parseFloat(v.percentage) || 0}%"></i></div><span class="pv">${v.percentage ?? ''}</span><small>${k}'</small></div>`);
  return html`
    <div class="card"><h3>${img(s.league?.logo)} ${s.league?.name} ${s.league?.season}</h3>
      <p>Forme : ${formBadges(String(s.form || '').slice(-15))}</p>
      ${table(['', 'Domicile', 'Extérieur', 'Total'], [
        row('Joués', F.played),
        row('Victoires', F.wins),
        row('Nuls', F.draws),
        row('Défaites', F.loses),
        row('Buts marqués', G?.for?.total),
        row('Buts encaissés', G?.against?.total),
        row('Moy. marqués', G?.for?.average),
        row('Moy. encaissés', G?.against?.average),
        row('Clean sheets', s.clean_sheet),
        row('Sans marquer', s.failed_to_score),
      ])}
    </div>
    <div class="cols">
      <div class="card"><h3>Buts marqués par tranche</h3>${minutes('for')}</div>
      <div class="card"><h3>Buts encaissés par tranche</h3>${minutes('against')}</div>
    </div>
    <div class="cols">
      <div class="card"><h3>Records</h3>${kv([
        ['Série de victoires', s.biggest?.streak?.wins],
        ['Série de nuls', s.biggest?.streak?.draws],
        ['Série de défaites', s.biggest?.streak?.loses],
        ['Plus large victoire (dom. / ext.)', `${s.biggest?.wins?.home ?? '—'} / ${s.biggest?.wins?.away ?? '—'}`],
        ['Plus lourde défaite (dom. / ext.)', `${s.biggest?.loses?.home ?? '—'} / ${s.biggest?.loses?.away ?? '—'}`],
        ['Penaltys marqués / ratés', `${s.penalty?.scored?.total ?? '—'} / ${s.penalty?.missed?.total ?? '—'}`],
      ])}</div>
      <div class="card"><h3>Systèmes utilisés</h3>${(s.lineups || []).map((l) => percentBar(l.formation, l.played, 0))}</div>
    </div>`;
}

function squadView(list) {
  const sq = list?.[0];
  if (!sq?.players?.length) return empty('Effectif indisponible.');
  const order = ['Goalkeeper', 'Defender', 'Midfielder', 'Attacker'];
  const fr = { Goalkeeper: 'Gardiens', Defender: 'Défenseurs', Midfielder: 'Milieux', Attacker: 'Attaquants' };
  return order.map((pos) => {
    const ps = sq.players.filter((x) => x.position === pos);
    if (!ps.length) return '';
    return html`<h3>${fr[pos]}</h3><div class="cards">${ps.map(
      (x) => html`<a class="card link player-card" href="#/player/${x.id}">${img(x.photo, 'avatar lg')}<b>${x.number ?? ''} ${x.name}</b><small class="muted">${x.age ?? '?'} ans</small></a>`,
    )}</div>`;
  });
}

function coachView(list) {
  if (!list?.length) return empty('Aucun entraîneur.');
  return list.map(
    (c) => html`<div class="card"><h3>${img(c.photo, 'avatar lg')} ${c.name} <small class="muted">#${c.id}</small></h3>
      ${kv([['Âge', c.age], ['Nationalité', c.nationality], ['Naissance', `${c.birth?.date || ''} ${c.birth?.place || ''}`]])}
      ${table(['Équipe', 'Début', 'Fin'], (c.career || []).map((x) => [html`<a href="#/team/${x.team.id}">${img(x.team.logo)} ${x.team.name}</a>`, x.start, x.end || 'en poste']))}
    </div>`,
  );
}

export function transfersView(list, teamId) {
  const rows = [];
  for (const p of list || []) for (const t of p.transfers || []) rows.push({ player: p.player, ...t });
  rows.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  if (!rows.length) return empty('Aucun transfert.');
  return html`${table(
    ['Date', 'Joueur', 'Type', 'De', 'Vers'],
    rows.slice(0, 150).map((t) => [
      t.date,
      html`<a href="#/player/${t.player.id}">${t.player.name}</a>`,
      t.type,
      html`<a href="#/team/${t.teams.out?.id}" class="${t.teams.out?.id === teamId ? 'b' : ''}">${img(t.teams.out?.logo)} ${t.teams.out?.name}</a>`,
      html`<a href="#/team/${t.teams.in?.id}" class="${t.teams.in?.id === teamId ? 'b' : ''}">${img(t.teams.in?.logo)} ${t.teams.in?.name}</a>`,
    ]),
  )}${rows.length > 150 ? html`<p class="muted small">… ${rows.length - 150} de plus (voir l'onglet JSON de l'explorateur).</p>` : ''}`;
}

function leaguesMini(list) {
  if (!list?.length) return empty('Aucune compétition.');
  return html`<div class="cards">${list.map((l) => html`<a class="card link" href="#/league/${l.league.id}?season=${l.seasons?.[0]?.year ?? ''}">${img(l.league.logo, 'logo lg')}<b>${l.league.name}</b><small class="muted">${l.country?.name}</small></a>`)}</div>`;
}

function seasonsView(list, team) {
  if (!list?.length) return empty('Aucune saison.');
  return html`<div class="toolbar wrap">${[...list].reverse().map((y) => html`<a class="btn small" href="#/team/${team}?season=${y}">${y}</a>`)}</div>`;
}

