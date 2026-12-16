import { api } from '../api.js';
import { store } from '../store.js';
import { html, raw, setHTML, byTime, go, replaceQuery, isoDay } from '../util.js';
import { nowMs, simActive } from '../clock.js';
import { learned } from '../local.js';
import {
  loader, errorBox, empty, img, table, sourceLine, tabs, lazy, jsonTree, fixtureRow, bindOddsRefresh, formBadges, notice,
} from '../components.js';
import { coverageIcons } from './competitions.js';
import { injuriesTable } from './match.js';
import { oddsBrowser } from './odds.js';
import { loadModelOdds } from '../oddsLoaders.js';
import { toast } from '../toast.js';

const tz = () => store.get().settings.timezone;

/** Saison par défaut : celle de l'horloge simulée, sinon la courante (ramenée dans la plage autorisée par le plan). */
function pickSeason(seasons) {
  if (simActive()) {
    const day = isoDay(new Date(nowMs()));
    const s = seasons.find((x) => x.start <= day && day <= x.end);
    if (s) return s.year;
  }
  const cur = seasons.find((s) => s.current) || seasons[0];
  const L = learned().seasons;
  if (L && cur && (cur.year > L.to || cur.year < L.from)) {
    const ok = seasons.find((s) => s.year <= L.to && s.year >= L.from);
    if (ok) return ok.year;
  }
  return cur?.year;
}

export default async function leagueView(el, { params, query }) {
  const id = Number(params.id);
  setHTML(el, loader());
  let res;
  try {
    res = await api('leagues', { id });
  } catch (e) {
    setHTML(el, errorBox(e));
    return;
  }
  const item = res.response?.[0];
  if (!item) {
    setHTML(el, empty(`Compétition #${id} introuvable.`));
    return;
  }
  const seasons = [...(item.seasons || [])].sort((a, b) => b.year - a.year);
  const season = Number(query.season) || pickSeason(seasons);
  const cur = seasons.find((s) => s.year === season);
  const L = learned().seasons;
  store.remember({ league: id, season });

  setHTML(
    el,
    html`
    <div class="page-head league-head">
      <div class="title">${img(item.league.logo, 'logo xl')}<div><h1>${item.league.name}</h1>
        <p class="muted">${img(item.country?.flag, 'flag')} ${item.country?.name} · ${item.league.type} · #${id}</p></div></div>
      <label>Saison
        <select id="season">${seasons.map(
          (s) => html`<option value="${s.year}" ${s.year === season ? raw('selected') : ''}>${s.year}-${s.year + 1}${s.current ? ' (courante)' : ''}${L && (s.year < L.from || s.year > L.to) ? ' 🔒' : ''}</option>`,
        )}</select>
      </label>
    </div>
    ${cur ? html`<p class="small">Couverture ${season} : ${coverageIcons(cur.coverage)} <span class="muted">(${cur.start} → ${cur.end})</span></p>` : notice(`La saison ${season} n'est pas listée pour cette compétition.`, 'warn')}
    ${L ? html`<p class="muted small">Plan : saisons ${L.from} → ${L.to} accessibles (🔒 = probablement bloquée).</p>` : ''}
    ${sourceLine(res)}
    <div id="tabs"></div>`,
  );
  el.querySelector('#season').addEventListener('change', (e) => go(`/league/${id}`, { season: e.target.value, tab: query.tab }));

  const lz = (label, endpoint, p, renderFn) => (panel) =>
    lazy(panel, {
      label,
      load: (o) => api(endpoint, p, o),
      render: (x, r) => setHTML(x, html`${renderFn(r.response, r)}${sourceLine(r)}`),
    });

  tabs(
    el.querySelector('#tabs'),
    [
      { id: 'standings', label: 'Classement', render: (p) => renderStandings(p, id, season) },
      { id: 'fixtures', label: 'Calendrier', render: (p) => renderCalendar(p, id, season) },
      { id: 'scorers', label: 'Buteurs', render: lz('les buteurs', 'players/topscorers', { league: id, season }, (r) => topPlayers(r, 'goals')) },
      { id: 'assists', label: 'Passeurs', render: lz('les passeurs', 'players/topassists', { league: id, season }, (r) => topPlayers(r, 'assists')) },
      { id: 'yellow', label: 'Jaunes', render: lz('les cartons jaunes', 'players/topyellowcards', { league: id, season }, (r) => topPlayers(r, 'yellow')) },
      { id: 'red', label: 'Rouges', render: lz('les cartons rouges', 'players/topredcards', { league: id, season }, (r) => topPlayers(r, 'red')) },
      { id: 'teams', label: 'Équipes', render: lz('les équipes', 'teams', { league: id, season }, (r) => teamsGrid(r, id, season)) },
      { id: 'injuries', label: 'Absents', render: lz('les blessés de la saison', 'injuries', { league: id, season, timezone: tz() }, injuriesTable) },
      { id: 'rounds', label: 'Tours', render: lz('les tours', 'fixtures/rounds', { league: id, season, dates: 'true' }, roundsList) },
      { id: 'odds', label: 'Cotes', render: (p) => oddsBrowser(p, { league: id, season }) },
      { id: 'coverage', label: 'Couverture', render: (p) => setHTML(p, coverageTable(seasons, id)) },
      { id: 'json', label: 'JSON', render: (p) => setHTML(p, html`<div class="json">${jsonTree(item)}</div>`) },
    ],
    { active: query.tab, onChange: (t) => replaceQuery({ tab: t === 'standings' ? null : t }) },
  );
}

/* ---------------- Classement ---------------- */
async function renderStandings(p, league, season) {
  setHTML(p, loader());
  const r = await api('standings', { league, season });
  const lg = r.response?.[0]?.league;
  if (!lg) {
    setHTML(p, html`${empty('Pas de classement (compétition à élimination directe, ou saison non couverte).')}${sourceLine(r)}`);
    return;
  }
  setHTML(
    p,
    html`${lg.standings.map(
      (group) => html`<div class="card">${group[0]?.group && lg.standings.length > 1 ? html`<h3>${group[0].group}</h3>` : ''}
      ${table(
        ['#', 'Équipe', 'J', 'G', 'N', 'P', 'BP', 'BC', 'Diff', 'Pts', 'Forme'],
        group.map((row) => [
          html`<span class="rank" title="${row.description || ''}">${row.rank}</span>`,
          html`<a href="#/team/${row.team.id}?league=${league}&season=${season}">${img(row.team.logo)} ${row.team.name}</a>`,
          row.all.played,
          row.all.win,
          row.all.draw,
          row.all.lose,
          row.all.goals.for,
          row.all.goals.against,
          row.goalsDiff,
          html`<b>${row.points}</b>`,
          formBadges(row.form),
        ]),
        'standings',
      )}
      ${[...new Set(group.map((x) => x.description).filter(Boolean))].map((d) => html`<p class="muted small">• ${d}</p>`)}
    </div>`,
    )}${sourceLine(r)}`,
  );
}

/* ---------------- Calendrier (1 seule requête pour toute la saison) ---------------- */
async function renderCalendar(p, league, season) {
  setHTML(p, loader('Chargement de toute la saison (1 requête)…'));
  const r = await api('fixtures', { league, season, timezone: tz() });
  const fixtures = (r.response || []).sort(byTime);
  if (!fixtures.length) {
    setHTML(p, html`${empty('Aucun match.')}${sourceLine(r)}`);
    return;
  }
  const rounds = [...new Set(fixtures.map((f) => f.league.round))];
  const next = fixtures.find((f) => f.fixture.timestamp * 1000 > nowMs());
  let round = next ? next.league.round : rounds[rounds.length - 1];
  const byId = new Map(fixtures.map((f) => [f.fixture.id, f]));

  setHTML(
    p,
    html`<div class="toolbar">
      <button class="btn small" data-step="-1">◀</button>
      <select id="round">${rounds.map((x) => html`<option ${x === round ? raw('selected') : ''}>${x}</option>`)}</select>
      <button class="btn small" data-step="1">▶</button>
      <span class="grow"></span>
      <button class="btn small" id="model">Cotes modèle (classement)</button>
      <span class="muted small">${fixtures.length} matchs · ${rounds.length} tours</span>
    </div>
    <div id="rlist"></div>${sourceLine(r)}`,
  );
  const sel = p.querySelector('#round');
  const list = p.querySelector('#rlist');
  const draw = () => setHTML(list, fixtures.filter((f) => f.league.round === round).map((f) => fixtureRow(f, { showDate: true })));
  draw();
  bindOddsRefresh(list, byId);
  sel.addEventListener('change', () => {
    round = sel.value;
    draw();
  });
  p.querySelectorAll('[data-step]').forEach((b) =>
    b.addEventListener('click', () => {
      const i = Math.min(rounds.length - 1, Math.max(0, rounds.indexOf(round) + Number(b.dataset.step)));
      round = rounds[i];
      sel.value = round;
      draw();
    }),
  );
  p.querySelector('#model').addEventListener('click', async (e) => {
    e.target.disabled = true;
    try {
      const { entries } = await loadModelOdds(league, season, fixtures);
      toast(entries.length ? `Cotes modèle calculées pour ${entries.length} matchs` : 'Pas de classement exploitable', entries.length ? 'success' : 'warn');
    } catch (err) {
      toast(err.message, 'error', 6000);
      e.target.disabled = false;
    }
  });
}

/* ---------------- Autres onglets ---------------- */
function topPlayers(list, kind) {
  if (!list?.length) return empty('Aucune donnée.');
  const col = { goals: 'Buts', assists: 'Passes D.', yellow: 'Jaunes', red: 'Rouges' }[kind];
  const val = (st) =>
    ({ goals: st.goals?.total, assists: st.goals?.assists, yellow: st.cards?.yellow, red: st.cards?.red })[kind] ?? 0;
  return table(
    ['#', 'Joueur', 'Équipe', 'Nationalité', 'MJ', 'Minutes', col],
    list.map((x, i) => {
      const st = x.statistics?.[0] || {};
      return [
        i + 1,
        html`<a href="#/player/${x.player.id}?season=${st.league?.season ?? ''}">${img(x.player.photo, 'avatar')} ${x.player.name}</a>`,
        html`${img(st.team?.logo)} ${st.team?.name}`,
        x.player.nationality,
        st.games?.appearences ?? '—',
        st.games?.minutes ?? '—',
        html`<b>${val(st)}</b>`,
      ];
    }),
  );
}

function teamsGrid(list, league, season) {
  if (!list?.length) return empty('Aucune équipe.');
  return html`<div class="cards">${list.map(
    ({ team, venue }) => html`<a class="card link team-card" href="#/team/${team.id}?league=${league}&season=${season}">
      ${img(team.logo, 'logo lg')}<b>${team.name}</b><small class="muted">${venue?.name || ''}${venue?.city ? ` · ${venue.city}` : ''}</small>
      <small class="muted">#${team.id}${team.founded ? ` · fondé en ${team.founded}` : ''}</small></a>`,
  )}</div>`;
}

function roundsList(list) {
  if (!list?.length) return empty('Aucun tour.');
  // Avec dates=true, chaque élément est { round, dates: [] } ; sinon une simple chaîne.
  return table(
    ['Tour', 'Dates'],
    list.map((x) => (typeof x === 'string' ? [x, ''] : [x.round, (x.dates || []).join(', ')])),
  );
}

function coverageTable(seasons, league) {
  const y = (b) => (b ? html`<i class="y">oui</i>` : html`<i class="n">non</i>`);
  return table(
    ['Saison', 'Début → fin', 'Events', 'Compos', 'Stats match', 'Stats joueurs', 'Classement', 'Joueurs', 'Buteurs', 'Blessures', 'Prédictions', 'Cotes'],
    seasons.map((s) => {
      const c = s.coverage || {};
      const fx = c.fixtures || {};
      return [
        html`<a href="#/league/${league}?season=${s.year}">${s.year}</a>${s.current ? ' ★' : ''}`,
        `${s.start} → ${s.end}`,
        y(fx.events),
        y(fx.lineups),
        y(fx.statistics_fixtures),
        y(fx.statistics_players),
        y(c.standings),
        y(c.players),
        y(c.top_scorers),
        y(c.injuries),
        y(c.predictions),
        y(c.odds),
      ];
    }),
    'cov-table',
  );
}
