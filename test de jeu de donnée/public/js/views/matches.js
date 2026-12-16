import { api } from '../api.js';
import { store } from '../store.js';
import { html, setHTML, isoDay, addDays, fmt, debounce, byTime, go, attr } from '../util.js';
import { nowMs, simActive } from '../clock.js';
import { loader, errorBox, empty, sourceLine, fixtureGroups, fixtureRow, groupHeader, bindOddsRefresh, notice } from '../components.js';
import { loadRealOddsPage, loadModelOdds } from '../oddsLoaders.js';
import { toast } from '../toast.js';

/** Affiche une liste de matchs groupés par compétition, avec bouton "Cotes modèle" par groupe. */
export function renderGroupedFixtures(list, fixtures, { filter = '', onlyPopular = false } = {}) {
  const groups = fixtureGroups(fixtures, { filter, onlyPopular });
  setHTML(
    list,
    groups.length
      ? groups.map(
          (g) => html`<section class="grp">
            ${groupHeader(g.league, html`<button class="btn tiny ghost" data-action="model-odds" data-league="${g.league.id}" data-season="${g.league.season}" title="1 requête /standings → cotes pour tous les matchs de la compétition">Cotes modèle</button>`)}
            ${g.fixtures.sort(byTime).map((f) => fixtureRow(f))}
          </section>`,
        )
      : empty(fixtures.length ? 'Aucun match ne correspond au filtre.' : 'Aucun match.'),
  );
}

/** Gestion du bouton "Cotes modèle" (délégation). */
export function bindModelOdds(container, getFixtures) {
  container.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-action="model-odds"]');
    if (!b) return;
    const league = Number(b.dataset.league);
    const season = Number(b.dataset.season);
    b.disabled = true;
    b.textContent = '…';
    try {
      const { entries } = await loadModelOdds(league, season, getFixtures().filter((f) => f.league.id === league));
      b.textContent = entries.length ? `Modèle ✓ (${entries.length})` : 'Pas de classement';
      if (!entries.length) toast('Pas de classement exploitable (coupe ou compétition sans standings).', 'warn');
    } catch (err) {
      toast(err.message, 'error', 6000);
      b.textContent = 'Cotes modèle';
      b.disabled = false;
    }
  });
}

export default async function matchesView(el, { query }) {
  const s = store.get().settings;
  const today = isoDay(new Date(nowMs()));
  const date = /^\d{4}-\d{2}-\d{2}$/.test(query.date || '') ? query.date : today;

  setHTML(
    el,
    html`
    <div class="page-head">
      <div>
        <h1>Matchs du ${fmt.dayLabel(date)}</h1>
        ${simActive() ? html`<p class="muted small">Simulation : on est le ${new Date(nowMs()).toLocaleString('fr-FR')}. Les résultats postérieurs sont masqués.</p>` : ''}
      </div>
      <div class="datebar">
        <a class="btn" href="#/?date=${addDays(date, -1)}" title="Veille">◀</a>
        <input type="date" id="date-input" value="${date}">
        <a class="btn" href="#/?date=${addDays(date, 1)}" title="Lendemain">▶</a>
        <a class="btn ghost" href="#/?date=${today}">${simActive() ? "Aujourd'hui (simulé)" : "Aujourd'hui"}</a>
      </div>
    </div>
    <div class="toolbar">
      <input id="flt" type="search" placeholder="Filtrer : ligue, pays, équipe">
      <label class="chk"><input type="checkbox" id="pop" ${attr(s.onlyPopular, 'checked')}> Ligues populaires</label>
      <span class="grow"></span>
      <button class="btn small" id="real-odds" title="/odds?date=… (1 requête par page)">Cotes bookmakers du jour</button>
      <span class="muted small" id="odds-info"></span>
    </div>
    <div id="src"></div>
    <div id="list">${loader('Chargement des matchs…')}</div>`,
  );
  el.querySelector('#date-input').addEventListener('change', (e) => e.target.value && go('/', { date: e.target.value }));
  const list = el.querySelector('#list');

  let res;
  try {
    res = await api('fixtures', { date, timezone: s.timezone });
  } catch (e) {
    setHTML(list, errorBox(e));
    return;
  }
  setHTML(el.querySelector('#src'), sourceLine(res));
  const fixtures = res.response || [];
  const byId = new Map(fixtures.map((f) => [f.fixture.id, f]));
  const flt = el.querySelector('#flt');
  const pop = el.querySelector('#pop');
  const draw = () => renderGroupedFixtures(list, fixtures, { filter: flt.value, onlyPopular: pop.checked });
  draw();
  bindOddsRefresh(list, byId);
  bindModelOdds(list, () => fixtures);
  flt.addEventListener('input', debounce(draw, 150));
  pop.addEventListener('change', () => {
    store.update((st) => (st.settings.onlyPopular = pop.checked), { silent: true });
    draw();
  });

  // Cotes bookmakers paginées : page 1 depuis le cache si dispo (gratuit), puis bouton "page suivante".
  const btn = el.querySelector('#real-odds');
  const info = el.querySelector('#odds-info');
  let nextPage = 1;
  let total = null;
  const loadPage = async (opts = {}) => {
    const { count, paging } = await loadRealOddsPage({ date, timezone: s.timezone }, nextPage, opts);
    total = paging?.total ?? 1;
    setHTML(info, `page ${nextPage}/${total} chargée · ${count} match(s) avec cotes`);
    nextPage++;
    btn.textContent = nextPage > total ? 'Toutes les pages chargées' : `Page suivante (${nextPage}/${total})`;
    btn.disabled = nextPage > total;
  };
  loadPage({ cacheOnly: true }).catch(() => {});
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      await loadPage();
    } catch (e) {
      btn.disabled = false;
      setHTML(info, '');
      toast(e.message, 'error', 7000);
      if (e.plan) setHTML(el.querySelector('#src'), html`${sourceLine(res)}${notice(`Cotes : ${e.message}`, 'warn')}`);
    }
  });
}
