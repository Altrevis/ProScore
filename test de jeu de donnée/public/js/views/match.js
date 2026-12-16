import { api } from '../api.js';
import { store } from '../store.js';
import { html, raw, setHTML, fmt, replaceQuery } from '../util.js';
import { maskFixture, bettable, simActive, nowMs, LIVE, MATCH_SPAN_MS } from '../clock.js';
import {
  loader, errorBox, empty, notice, img, table, sourceLine, statusBadge, tabs, lazy, jsonTree,
  marketsGrid, fixtureRow, explorerHref, percentBar, formBadges, kv,
} from '../components.js';
import { loadFixtureOdds, loadLiveOdds, loadPredictionOdds, loadModelOdds } from '../oddsLoaders.js';
import { getOdds } from '../odds.js';

const tz = () => store.get().settings.timezone;

export default async function matchView(el, { params, query }) {
  const id = Number(params.id);
  setHTML(el, loader('Chargement du match…'));
  let res;
  try {
    res = await api('fixtures', { id, timezone: tz() });
  } catch (e) {
    setHTML(el, errorBox(e));
    return;
  }
  const rawF = res.response?.[0];
  if (!rawF) {
    setHTML(el, html`${empty(`Aucun match avec l'id ${id}.`)}${sourceLine(res)}`);
    return;
  }
  store.remember({ fixture: id, team: rawF.teams.home.id, league: rawF.league.id, season: rawF.league.season, venue: rawF.fixture.venue?.id });
  const f = maskFixture(rawF);
  let reveal = false;

  setHTML(el, html`${matchHeader(f)}${sourceLine(res)}<div id="tabs"></div>`);

  const spoiler = (p, fn) => {
    if (!f._masked || reveal) return fn(p);
    setHTML(p, notice(html`Match pas encore terminé dans la simulation : contenu masqué pour éviter les spoilers.
      <button class="btn small" data-reveal>Révéler quand même</button>`));
    p.querySelector('[data-reveal]').addEventListener('click', () => {
      reveal = true;
      fn(p);
    });
  };

  tabs(
    el.querySelector('#tabs'),
    [
      { id: 'paris', label: 'Paris', render: (p) => renderBetting(p, f, rawF) },
      { id: 'events', label: 'Résumé', render: (p) => spoiler(p, (x) => embedded(x, rawF, 'events', 'fixtures/events', renderEvents)) },
      { id: 'lineups', label: 'Compositions', render: (p) => spoiler(p, (x) => embedded(x, rawF, 'lineups', 'fixtures/lineups', renderLineups)) },
      { id: 'stats', label: 'Statistiques', render: (p) => spoiler(p, (x) => embedded(x, rawF, 'statistics', 'fixtures/statistics', renderStats)) },
      { id: 'players', label: 'Joueurs', render: (p) => spoiler(p, (x) => embedded(x, rawF, 'players', 'fixtures/players', renderPlayers)) },
      { id: 'h2h', label: 'Face-à-face', render: (p) => renderH2H(p, rawF) },
      {
        id: 'pred',
        label: 'Prédictions',
        render: (p) =>
          lazy(p, {
            label: 'les prédictions',
            load: (o) => api('predictions', { fixture: id }, o),
            render: (x, r) => setHTML(x, html`${predictionsView(r.response?.[0])}${sourceLine(r)}`),
          }),
      },
      {
        id: 'inj',
        label: 'Absents',
        render: (p) =>
          lazy(p, {
            label: 'les blessés / suspendus',
            load: (o) => api('injuries', { fixture: id, timezone: tz() }, o),
            render: (x, r) => setHTML(x, html`${injuriesTable(r.response)}${sourceLine(r)}`),
          }),
      },
      { id: 'json', label: 'JSON', render: (p) => setHTML(p, html`<p class="muted small">Réponse brute de /fixtures?id=${id} (non masquée).</p><div class="json">${jsonTree(rawF)}</div>`) },
    ],
    { active: query.tab, onChange: (t) => replaceQuery({ tab: t === 'paris' ? null : t }) },
  );
}

/* ---------------- En-tête ---------------- */
function matchHeader(f) {
  const g = f.goals;
  const sc = f.score || {};
  const lines = [];
  if (sc.halftime?.home != null) lines.push(`MT ${sc.halftime.home}-${sc.halftime.away}`);
  if (sc.extratime?.home != null) lines.push(`Prol. ${sc.extratime.home}-${sc.extratime.away}`);
  if (sc.penalty?.home != null) lines.push(`T.a.b. ${sc.penalty.home}-${sc.penalty.away}`);
  const L = f.league;
  const T = f.teams;
  const teamLink = (t) => `#/team/${t.id}?league=${L.id}&season=${L.season}`;
  return html`<div class="match-head">
    <div class="mh-league"><a href="#/league/${L.id}?season=${L.season}">${img(L.flag, 'flag')} ${img(L.logo, 'logo sm')} ${L.country} · ${L.name}</a> <span class="muted">· ${L.round} · saison ${L.season}</span></div>
    <div class="mh-main">
      <a class="mh-team" href="${teamLink(T.home)}">${img(T.home.logo, 'logo xl')}<span>${T.home.name}</span></a>
      <div class="mh-score">
        <div class="big">${g.home ?? '–'} : ${g.away ?? '–'}</div>
        ${statusBadge(f)}
        <div class="muted small">${lines.join(' · ')}</div>
      </div>
      <a class="mh-team" href="${teamLink(T.away)}">${img(T.away.logo, 'logo xl')}<span>${T.away.name}</span></a>
    </div>
    <div class="mh-meta muted small">
      ${fmt.dateTime(f.fixture.timestamp)} · ${f.fixture.venue?.name || 'Stade inconnu'}${f.fixture.venue?.city ? `, ${f.fixture.venue.city}` : ''}
      · Arbitre : ${f.fixture.referee || '—'} · Match #${f.fixture.id}
    </div>
  </div>`;
}

/* ---------------- Paris ---------------- */
function renderBetting(p, f, rawF) {
  const id = f.fixture.id;
  const canBet = bettable(rawF);
  const isLive = LIVE.has(rawF.fixture.status.short) && !simActive();
  setHTML(
    p,
    html`
    ${!canBet ? notice(isLive ? 'Match en cours : seules les cotes live permettent de parier.' : 'Match commencé ou terminé : paris avant-match fermés (cotes consultables).', 'warn') : ''}
    <section class="card"><h3>Cotes bookmakers <code>/odds?fixture=${id}</code></h3><div id="o-real"></div></section>
    ${isLive ? html`<section class="card"><h3>Cotes live <code>/odds/live?fixture=${id}</code></h3><div id="o-live"></div></section>` : ''}
    <section class="card"><h3>Cotes synthétiques depuis les prédictions <code>/predictions?fixture=${id}</code></h3><div id="o-pred"></div></section>
    <section class="card"><h3>Cotes du modèle maison <code>/standings?league=${f.league.id}&amp;season=${f.league.season}</code></h3><div id="o-model"></div></section>
    <p class="muted small">✓ = marché réglé automatiquement à la fin du match · ✋ = à régler à la main dans « Mes paris ».
      Les cotes synthétiques appliquent une marge de ${Math.round(store.get().settings.margin * 100)} %.</p>`,
  );

  lazy(p.querySelector('#o-real'), {
    label: 'les cotes bookmakers',
    intro: "D'après la doc, les cotes pré-match existent de 1 à 14 jours avant le match et restent 7 jours : rien pour les vieux matchs.",
    load: (o) => loadFixtureOdds(id, o),
    render: (x, r) => renderRealOdds(x, r, f, canBet),
  });
  if (isLive) {
    lazy(p.querySelector('#o-live'), {
      label: 'les cotes live',
      load: (o) => loadLiveOdds({ fixture: id }, o),
      render: (x, { res }) => {
        const e = getOdds(id);
        setHTML(x, html`${e?.kind === 'live' ? marketsGrid(f, e.markets, 'Cotes live', true, { live: true }) : empty('Pas de cotes live pour ce match.')}${sourceLine(res)}`);
      },
    });
  }
  lazy(p.querySelector('#o-pred'), {
    label: 'les prédictions',
    load: (o) => loadPredictionOdds(id, o),
    render: (x, { res, entry }) =>
      setHTML(x, html`${entry ? marketsGrid(f, entry.markets, entry.source, canBet) : empty('Pas de pourcentages de prédiction pour ce match.')}${sourceLine(res)}`),
  });
  lazy(p.querySelector('#o-model'), {
    label: 'le classement',
    intro: 'Modèle simple : points par match + avantage du terrain. Utile quand le plan gratuit ne donne pas de cotes réelles.',
    load: (o) => loadModelOdds(f.league.id, f.league.season, [rawF], o),
    render: (x, { res, entries }) =>
      setHTML(x, html`${entries[0] ? marketsGrid(f, entries[0].markets, entries[0].source, canBet) : empty('Pas de classement pour cette compétition.')}${sourceLine(res)}`),
  });
}

function renderRealOdds(el, { res, item }, f, canBet) {
  if (!item) {
    setHTML(el, html`${empty('Aucune cote bookmaker pour ce match.')}${sourceLine(res)}`);
    return;
  }
  const bks = item.bookmakers || [];
  const pref = store.get().settings.bookmaker;
  let bkId = bks.some((b) => String(b.id) === String(pref)) ? pref : bks[0]?.id;
  const draw = () => {
    const bk = bks.find((b) => String(b.id) === String(bkId));
    setHTML(
      el,
      html`<div class="toolbar">
        <label>Bookmaker <select data-bk>${bks.map((b) => html`<option value="${b.id}" ${String(b.id) === String(bkId) ? raw('selected') : ''}>${b.name} (${b.bets.length} marchés)</option>`)}</select></label>
        <span class="muted small">${bks.length} bookmaker(s) · MAJ ${fmt.iso(item.update)}</span>
      </div>
      ${bk ? marketsGrid(f, bk.bets.map((b) => ({ name: b.name, values: b.values })), bk.name, canBet) : ''}
      ${sourceLine(res)}`,
    );
    el.querySelector('[data-bk]').addEventListener('change', (e) => {
      bkId = e.target.value;
      draw();
    });
  };
  draw();
}

/* ---------------- Données incluses dans /fixtures?id= ---------------- */
function embedded(p, rawF, key, endpoint, renderFn) {
  const id = rawF.fixture.id;
  const data = rawF[key];
  if (Array.isArray(data) && data.length) {
    setHTML(p, html`${renderFn(data, rawF)}<div class="source">Inclus dans <code>GET /fixtures?id=${id}</code> (0 requête de plus) ·
      <a href="${explorerHref(endpoint, { fixture: id })}">tester /${endpoint}</a></div>`);
    return;
  }
  return lazy(p, {
    label: `via /${endpoint}`,
    intro: Array.isArray(data) ? 'La réponse /fixtures ne contient aucune donnée pour ce bloc (match à venir ou non couvert).' : "La réponse /fixtures n'inclut pas ce bloc.",
    load: (o) => api(endpoint, { fixture: id }, o),
    render: (x, r) => setHTML(x, html`${r.response?.length ? renderFn(r.response, rawF) : empty('Aucune donnée pour ce match.')}${sourceLine(r)}`),
  });
}

function evIcon(ev) {
  const d = String(ev.detail || '');
  if (ev.type === 'Goal') return d.includes('Missed') ? '❌' : d.includes('Own') ? '⚽ csc' : d.includes('Penalty') ? '⚽ p' : '⚽';
  if (ev.type === 'Card') return d.includes('Red') ? '🟥' : d.includes('Second') ? '🟨🟥' : '🟨';
  if (ev.type === 'subst') return '🔁';
  if (ev.type === 'Var') return '📺';
  return '•';
}

function renderEvents(events, fx) {
  const homeId = fx.teams.home.id;
  return html`<div class="timeline">${events.map((ev) => {
    const side = ev.team?.id === homeId ? 'home' : 'away';
    return html`<div class="ev ${side}">
      <span class="ev-min">${ev.time?.elapsed}'${ev.time?.extra ? `+${ev.time.extra}` : ''}</span>
      <span class="ev-ic">${evIcon(ev)}</span>
      <span class="ev-txt"><b>${ev.player?.name || ''}</b>${ev.assist?.name ? html` <small>${ev.type === 'subst' ? '⇄ ' : 'passe : '}${ev.assist.name}</small>` : ''}
        <br><small class="muted">${ev.type} · ${ev.detail}${ev.comments ? ` · ${ev.comments}` : ''} · ${ev.team?.name}</small></span>
    </div>`;
  })}</div>`;
}

function renderLineups(lineups) {
  const plist = (arr) => html`<ol class="plist">${(arr || []).map(({ player: x }) => html`<li><span class="num">${x.number ?? ''}</span> <a href="#/player/${x.id}">${x.name}</a> <small class="muted">${x.pos || ''}</small></li>`)}</ol>`;
  return html`<div class="cols">${lineups.map(
    (l) => html`<div class="card">
      <h3>${img(l.team?.logo)} ${l.team?.name} <span class="badge">${l.formation || '?'}</span></h3>
      <p class="muted small">Entraîneur : ${l.coach?.name || '—'}</p>
      <h4>Titulaires</h4>${plist(l.startXI)}
      <h4>Remplaçants</h4>${plist(l.substitutes)}
    </div>`,
  )}</div>`;
}

function renderStats(stats) {
  if (stats.length < 2) return html`<div class="json">${jsonTree(stats)}</div>`;
  const [h, a] = stats;
  const get = (t, type) => t.statistics.find((s) => s.type === type)?.value;
  return html`<div class="card">
    <div class="stat-head"><span>${img(h.team.logo)} ${h.team.name}</span><span>${a.team.name} ${img(a.team.logo)}</span></div>
    ${h.statistics.map((s) => percentBar(s.type, get(h, s.type) ?? 0, get(a, s.type) ?? 0))}
  </div>`;
}

function renderPlayers(teams) {
  return teams.map(
    (t) => html`<div class="card"><h3>${img(t.team.logo)} ${t.team.name}</h3>${table(
      ['Joueur', 'Poste', 'Min', 'Note', 'Buts', 'PD', 'Tirs (cadrés)', 'Passes (clés)', 'Duels gagnés', 'Cartons'],
      (t.players || []).map(({ player, statistics: [st = {}] }) => [
        html`<a href="#/player/${player.id}">${img(player.photo, 'avatar')} ${player.name}</a>`,
        st.games?.position ?? '',
        st.games?.minutes ?? 0,
        st.games?.rating ?? '—',
        st.goals?.total ?? 0,
        st.goals?.assists ?? 0,
        `${st.shots?.total ?? 0} (${st.shots?.on ?? 0})`,
        `${st.passes?.total ?? 0} (${st.passes?.key ?? 0})`,
        `${st.duels?.won ?? 0}/${st.duels?.total ?? 0}`,
        `${st.cards?.yellow ? '🟨'.repeat(st.cards.yellow) : ''}${st.cards?.red ? '🟥' : ''}`,
      ]),
    )}</div>`,
  );
}

/* ---------------- Face-à-face ---------------- */
function renderH2H(p, rawF) {
  const H = rawF.teams.home;
  const A = rawF.teams.away;
  return lazy(p, {
    label: 'les confrontations',
    load: (o) => api('fixtures/headtohead', { h2h: `${H.id}-${A.id}`, timezone: tz() }, o),
    render: (x, r) => {
      let list = (r.response || []).filter((m) => m.fixture.id !== rawF.fixture.id);
      if (simActive()) list = list.filter((m) => m.fixture.timestamp * 1000 + MATCH_SPAN_MS < nowMs());
      list.sort((a, b) => b.fixture.timestamp - a.fixture.timestamp);
      const tally = { [H.id]: 0, [A.id]: 0, draw: 0 };
      for (const m of list) {
        if (m.goals.home == null) continue;
        if (m.goals.home === m.goals.away) tally.draw++;
        else tally[m.goals.home > m.goals.away ? m.teams.home.id : m.teams.away.id]++;
      }
      setHTML(
        x,
        html`<div class="kpis">
          <div class="kpi"><b>${tally[H.id] ?? 0}</b><span>Victoires ${H.name}</span></div>
          <div class="kpi"><b>${tally.draw}</b><span>Nuls</span></div>
          <div class="kpi"><b>${tally[A.id] ?? 0}</b><span>Victoires ${A.name}</span></div>
        </div>
        ${list.length ? list.slice(0, 25).map((m) => fixtureRow(m, { showDate: true })) : empty('Aucune confrontation trouvée.')}
        ${simActive() ? html`<p class="muted small">Les confrontations postérieures à la date simulée sont masquées.</p>` : ''}
        ${sourceLine(r)}`,
      );
    },
  });
}

/* ---------------- Prédictions ---------------- */
const CMP_LABEL = { form: 'Forme', att: 'Attaque', def: 'Défense', poisson_distribution: 'Loi de Poisson', h2h: 'Face-à-face', goals: 'Buts', total: 'Total' };

function predictionsView(pr) {
  if (!pr) return empty('Pas de prédiction disponible pour ce match.');
  const P = pr.predictions || {};
  const pc = P.percent || {};
  const teamCard = (t) =>
    t
      ? html`<div class="card"><h3>${img(t.logo)} ${t.name}</h3>${kv([
          ['Forme (5 derniers)', t.last_5?.form],
          ['Attaque / défense (5 derniers)', `${t.last_5?.att ?? '—'} / ${t.last_5?.def ?? '—'}`],
          ['Buts marqués / encaissés (5 derniers)', `${t.last_5?.goals?.for?.total ?? '—'} / ${t.last_5?.goals?.against?.total ?? '—'}`],
          ['Forme en championnat', formBadges(t.league?.form?.slice(-10))],
        ])}</div>`
      : '';
  return html`
    <div class="card">
      <h3>Conseil : ${P.advice || '—'}</h3>
      ${kv([
        ['Vainqueur pressenti', P.winner?.name ? `${P.winner.name}${P.winner.comment ? ` (${P.winner.comment})` : ''}` : '—'],
        ['Gagne ou nul', P.win_or_draw == null ? '—' : P.win_or_draw ? 'oui' : 'non'],
        ['Plus/moins de buts', P.under_over ?? '—'],
        ['Buts attendus (dom. / ext.)', `${P.goals?.home ?? '—'} / ${P.goals?.away ?? '—'}`],
      ])}
      <div class="tri"><span style="flex:${parseFloat(pc.home) || 1}">1 · ${pc.home ?? '—'}</span><span class="d" style="flex:${parseFloat(pc.draw) || 1}">N · ${pc.draw ?? '—'}</span><span class="a" style="flex:${parseFloat(pc.away) || 1}">2 · ${pc.away ?? '—'}</span></div>
    </div>
    <div class="card"><h3>Comparaison</h3>${Object.entries(pr.comparison || {}).map(([k, v]) => percentBar(CMP_LABEL[k] || k, v.home, v.away))}</div>
    <div class="cols">${teamCard(pr.teams?.home)}${teamCard(pr.teams?.away)}</div>`;
}

export function injuriesTable(list) {
  if (!list?.length) return empty('Aucun absent signalé.');
  return table(
    ['Joueur', 'Équipe', 'Type', 'Raison', 'Match'],
    list.map((x) => [
      html`<a href="#/player/${x.player.id}">${img(x.player.photo, 'avatar')} ${x.player.name}</a>`,
      html`${img(x.team.logo)} ${x.team.name}`,
      x.player.type,
      x.player.reason,
      x.fixture?.id ? html`<a href="#/match/${x.fixture.id}">${x.fixture.timestamp ? fmt.dateShort(x.fixture.timestamp) : `#${x.fixture.id}`}</a>` : '',
    ]),
  );
}
