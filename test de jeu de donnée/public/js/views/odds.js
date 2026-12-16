import { api } from '../api.js';
import { store } from '../store.js';
import { html, setHTML, fmt, replaceQuery } from '../util.js';
import { loader, errorBox, empty, table, sourceLine, tabs, lazy, fixtureRow, bindOddsRefresh, notice } from '../components.js';
import { loadRealOddsPage, loadLiveOdds } from '../oddsLoaders.js';
import { isAutoMarket } from '../settle.js';
import { toast } from '../toast.js';

/**
 * Navigateur de /odds paginé, réutilisé par la page Cotes et l'onglet Cotes d'une compétition.
 * /odds ne renvoie pas le nom des équipes : un bouton résout les matchs via /fixtures?ids= (1 req / 20 matchs).
 */
export async function oddsBrowser(el, baseParams) {
  let page = 1;
  const fixturesById = new Map();
  setHTML(el, html`<div class="odds-browser"><div class="toolbar ob-nav"></div><div class="ob-list"></div><div class="ob-src"></div></div>`);
  const nav = el.querySelector('.ob-nav');
  const list = el.querySelector('.ob-list');
  const src = el.querySelector('.ob-src');
  bindOddsRefresh(list, fixturesById);

  const render = ({ res, paging }) => {
    const items = res.response || [];
    const total = paging?.total ?? 1;
    setHTML(
      nav,
      html`<button class="btn small" data-p="${page - 1}" ${page <= 1 ? 'disabled' : ''}>◀</button>
      <span>Page ${page} / ${total}</span>
      <button class="btn small" data-p="${page + 1}" ${page >= total ? 'disabled' : ''}>▶</button>
      <span class="muted small">${res.body?.results ?? items.length} match(s) sur cette page · chaque page = 1 requête</span>
      <span class="grow"></span>
      ${items.length ? html`<button class="btn small" data-resolve>Afficher les équipes (+${Math.ceil(items.length / 20)} req.)</button>` : ''}`,
    );
    setHTML(src, sourceLine(res));
    if (!items.length) return setHTML(list, empty('Aucune cote pour ces critères (rappel : fenêtre de 1 à 14 jours avant le match selon la doc).'));
    setHTML(
      list,
      items.map((it) => {
        const f = fixturesById.get(it.fixture.id);
        if (f) return fixtureRow(f, { showDate: true });
        const bk = it.bookmakers?.[0];
        const mw = bk?.bets?.find((b) => /match winner/i.test(b.name));
        return html`<div class="fx-row">
          <div class="fx-time"><small>${fmt.dateShort(it.fixture.timestamp)}</small></div>
          <a class="fx-teams" href="#/match/${it.fixture.id}"><span class="muted">Match #${it.fixture.id} · ${it.league?.name || ''}</span></a>
          <div class="fx-odds small muted">${it.bookmakers?.length || 0} bookmaker(s)${mw ? ` · 1X2 ${mw.values.map((v) => v.odd).join(' / ')}` : ''}</div>
        </div>`;
      }),
    );
  };

  const load = async (opts = {}) => {
    setHTML(list, loader());
    try {
      render(await loadRealOddsPage(baseParams, page, opts));
    } catch (e) {
      setHTML(list, errorBox(e));
    }
  };

  nav.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.p) {
      page = Number(b.dataset.p);
      return load();
    }
    if (b.hasAttribute('data-resolve')) {
      const ids = [...list.querySelectorAll('a[href^="#/match/"]')].map((a) => Number(a.getAttribute('href').split('/').pop()));
      b.disabled = true;
      try {
        for (let i = 0; i < ids.length; i += 20) {
          const chunk = ids.slice(i, i + 20);
          const r = await api('fixtures', chunk.length === 1 ? { id: chunk[0] } : { ids: chunk.join('-') });
          (r.response || []).forEach((f) => fixturesById.set(f.fixture.id, f));
        }
        await load({ cacheOnly: true });
      } catch (err) {
        toast(err.message, 'error', 6000);
        b.disabled = false;
      }
    }
  });

  // Page 1 : gratuite si déjà en cache, sinon bouton.
  try {
    render(await loadRealOddsPage(baseParams, 1, { cacheOnly: true }));
  } catch (e) {
    if (!e.notCached) return setHTML(list, errorBox(e));
    setHTML(list, html`<div class="lazy"><button class="btn" data-first>Charger les cotes (page 1)</button><span class="cost">≈ 1 requête</span></div>`);
    list.querySelector('[data-first]').addEventListener('click', () => load(), { once: true });
  }
}

/* ---------------- Page Cotes ---------------- */
export default function oddsView(el, { query }) {
  setHTML(el, html`<div class="page-head"><h1>Cotes</h1></div>
    <p class="muted small">Toutes les routes /odds de l'API. Les cotes d'un match précis se trouvent aussi sur sa fiche (onglet Paris).</p>
    <div id="tabs"></div>`);
  const simpleList = (label, endpoint, cols, row, params = {}) => (p) =>
    lazy(p, {
      label,
      load: (o) => api(endpoint, params, o),
      render: (x, r) => setHTML(x, html`${r.response?.length ? table(cols, r.response.map(row)) : empty('Aucun résultat.')}${sourceLine(r)}`),
    });

  tabs(
    el.querySelector('#tabs'),
    [
      { id: 'search', label: 'Recherche', render: renderSearch },
      {
        id: 'bookmakers',
        label: 'Bookmakers',
        render: (p) =>
          lazy(p, {
            label: 'les bookmakers',
            load: (o) => api('odds/bookmakers', {}, o),
            render: (x, r) => {
              const draw = () => {
                const pref = String(store.get().settings.bookmaker || '');
                setHTML(
                  x,
                  html`${table(
                    ['ID', 'Bookmaker', 'Préféré'],
                    (r.response || []).map((b) => [
                      b.id,
                      b.name,
                      String(b.id) === pref ? html`<b>★ préféré</b>` : html`<button class="btn tiny" data-pref="${b.id}">Choisir</button>`,
                    ]),
                  )}${sourceLine(r)}`,
                );
              };
              draw();
              x.addEventListener('click', (e) => {
                const b = e.target.closest('[data-pref]');
                if (!b) return;
                store.update((s) => (s.settings.bookmaker = b.dataset.pref), { silent: true });
                toast('Bookmaker préféré enregistré', 'success');
                draw();
              });
            },
          }),
      },
      {
        id: 'bets',
        label: 'Types de paris',
        render: simpleList('les types de paris', 'odds/bets', ['ID', 'Nom', 'Réglage'], (b) => [b.id, b.name, isAutoMarket(b.name) ? '✓ auto' : '✋ manuel']),
      },
      { id: 'livebets', label: 'Types live', render: simpleList('les types de paris live', 'odds/live/bets', ['ID', 'Nom'], (b) => [b.id, b.name]) },
      { id: 'live', label: 'Cotes live', render: renderLive },
      { id: 'mapping', label: 'Mapping', render: renderMapping },
    ],
    { active: query.tab, onChange: (t) => replaceQuery({ tab: t === 'search' ? null : t }) },
  );
}

function renderSearch(p) {
  const r = store.get().recent;
  setHTML(
    p,
    html`<form class="grid-form" id="osearch">
      <label>Date <input type="date" name="date"></label>
      <label>Compétition (id) <input name="league" inputmode="numeric" value="${r.league || ''}"></label>
      <label>Saison <input name="season" inputmode="numeric" value="${r.season || ''}"></label>
      <label>Match (id) <input name="fixture" inputmode="numeric"></label>
      <label>Bookmaker (id) <input name="bookmaker" inputmode="numeric" value="${store.get().settings.bookmaker || ''}"></label>
      <label>Type de pari (id) <input name="bet" inputmode="numeric"></label>
      <button class="btn primary">Chercher</button>
    </form>
    <p class="muted small">Il faut au moins un critère : date, compétition + saison, ou match. Exemple de recherche économe : date du jour + bookmaker.</p>
    <div id="ores"></div>`,
  );
  p.querySelector('#osearch').addEventListener('submit', (e) => {
    e.preventDefault();
    const params = Object.fromEntries([...new FormData(e.target)].filter(([, v]) => String(v).trim() !== ''));
    if (params.date) params.timezone = store.get().settings.timezone;
    if (!params.date && !params.fixture && !params.league) return setHTML(p.querySelector('#ores'), notice('Indiquez au moins une date, une compétition ou un match.', 'warn'));
    oddsBrowser(p.querySelector('#ores'), params);
  });
}

function renderLive(p) {
  return lazy(p, {
    label: 'toutes les cotes live',
    load: (o) => loadLiveOdds({}, o),
    render: (x, { res }) => {
      const items = res.response || [];
      setHTML(
        x,
        html`${items.length
          ? table(
              ['Match', 'Minute', 'Score', 'Statut cotes', 'Marchés', 'MAJ'],
              items.map((it) => [
                html`<a href="#/match/${it.fixture.id}">#${it.fixture.id}</a>`,
                it.fixture?.status?.elapsed != null ? `${it.fixture.status.elapsed}'` : '—',
                `${it.teams?.home?.goals ?? '?'} - ${it.teams?.away?.goals ?? '?'}`,
                it.status?.blocked ? 'bloquées' : it.status?.stopped ? 'arrêtées' : 'ouvertes',
                (it.odds || []).length,
                fmt.iso(it.update),
              ]),
            )
          : empty('Aucun match avec cotes live en ce moment.')}
        <p class="muted small">Les noms d'équipes ne sont pas dans /odds/live : la page « En direct » croise /fixtures?live=all et ces cotes.</p>${sourceLine(res)}`,
      );
    },
  });
}

function renderMapping(p) {
  let page = 1;
  const load = (o = {}) =>
    lazy(p, {
      label: `le mapping (page ${page})`,
      auto: !o.ask,
      load: (opts) => api('odds/mapping', { page }, opts),
      render: (x, r) => {
        const total = r.body?.paging?.total ?? 1;
        setHTML(
          x,
          html`<div class="toolbar"><button class="btn small" data-mp="-1" ${page <= 1 ? 'disabled' : ''}>◀</button><span>Page ${page} / ${total}</span>
            <button class="btn small" data-mp="1" ${page >= total ? 'disabled' : ''}>▶</button></div>
          ${table(
            ['Match', 'Compétition', 'Saison', 'Date', 'MAJ'],
            (r.response || []).map((m) => [
              html`<a href="#/match/${m.fixture.id}">#${m.fixture.id}</a>`,
              html`<a href="#/league/${m.league.id}?season=${m.league.season}">#${m.league.id}</a>`,
              m.league.season,
              m.fixture.date ? fmt.iso(m.fixture.date) : '—',
              fmt.iso(m.update),
            ]),
          )}${sourceLine(r)}`,
        );
        x.querySelectorAll('[data-mp]').forEach((b) =>
          b.addEventListener('click', () => {
            page += Number(b.dataset.mp);
            load();
          }),
        );
      },
    });
  load({ ask: true });
}
