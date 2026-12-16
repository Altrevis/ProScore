import { api } from '../api.js';
import { html, setHTML, debounce, stripAccents } from '../util.js';
import { loader, errorBox, empty, img, table, sourceLine, POPULAR } from '../components.js';

const COV_KEYS = [
  ['standings', 'Classement'],
  ['players', 'Joueurs'],
  ['top_scorers', 'Buteurs'],
  ['injuries', 'Blessures'],
  ['predictions', 'Prédictions'],
  ['odds', 'Cotes'],
];

export function coverageIcons(cov) {
  if (!cov) return '';
  const fx = cov.fixtures || {};
  const items = [
    ['events', 'Événements', fx.events],
    ['lineups', 'Compos', fx.lineups],
    ['stats', 'Stats match', fx.statistics_fixtures],
    ['pstats', 'Stats joueurs', fx.statistics_players],
    ...COV_KEYS.map(([k, label]) => [k, label, cov[k]]),
  ];
  return html`<span class="cov">${items.map(([k, label, ok]) => html`<i class="${ok ? 'y' : 'n'}" title="${label} : ${ok ? 'oui' : 'non'}">${label}</i>`)}</span>`;
}

export function leaguesTable(list) {
  if (!list?.length) return empty('Aucune compétition.');
  return table(
    ['', 'Compétition', 'Type', 'Pays', 'Saisons', 'Saison courante', 'Couverture (saison courante)'],
    list.map((x) => {
      const cur = x.seasons?.find((s) => s.current) || x.seasons?.[x.seasons.length - 1];
      return [
        img(x.league.logo),
        html`<a href="#/league/${x.league.id}"><b>${x.league.name}</b></a> <small class="muted">#${x.league.id}</small>`,
        x.league.type,
        html`${img(x.country?.flag, 'flag')} ${x.country?.name}`,
        x.seasons?.length ?? 0,
        cur?.year ?? '—',
        coverageIcons(cur?.coverage),
      ];
    }),
  );
}

export default async function competitionsView(el, { params, query }) {
  if (params.country) return countryLeagues(el, params.country);
  setHTML(
    el,
    html`
    <div class="page-head"><h1>Compétitions</h1></div>
    <section>
      <h2>Raccourcis</h2>
      <div class="cards">${POPULAR.map((l) => html`<a class="card link" href="#/league/${l.id}"><b>${l.name}</b><small class="muted">${l.country} · #${l.id}</small></a>`)}</div>
    </section>
    <section>
      <h2>Rechercher une compétition</h2>
      <form id="lsearch" class="toolbar">
        <input name="q" minlength="3" placeholder="ex : Ligue, Premier, Cup" value="${query.q || ''}">
        <select name="type"><option value="">Tous types</option><option value="league">Championnats</option><option value="cup">Coupes</option></select>
        <button class="btn">Rechercher (1 req.)</button>
      </form>
      <div id="lres"></div>
    </section>
    <section>
      <h2>Par pays <small class="muted">(/countries)</small></h2>
      <input id="cflt" type="search" placeholder="Filtrer les pays">
      <div id="countries">${loader()}</div>
    </section>`,
  );

  const lres = el.querySelector('#lres');
  const search = async (q, type) => {
    setHTML(lres, loader());
    try {
      const r = await api('leagues', { search: stripAccents(q), type });
      setHTML(lres, html`${leaguesTable(r.response)}${sourceLine(r)}`);
    } catch (e) {
      setHTML(lres, errorBox(e));
    }
  };
  el.querySelector('#lsearch').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const q = String(fd.get('q') || '').trim();
    if (q.length < 3) return setHTML(lres, empty('3 caractères minimum.'));
    search(q, fd.get('type'));
  });
  if (query.q?.length >= 3) search(query.q);

  const box = el.querySelector('#countries');
  try {
    const r = await api('countries');
    const all = r.response || [];
    const draw = (f = '') => {
      const q = f.toLowerCase();
      setHTML(
        box,
        html`<div class="country-grid">${all
          .filter((c) => !q || c.name.toLowerCase().includes(q))
          .map((c) => html`<a href="#/competitions/${encodeURIComponent(c.name)}">${img(c.flag, 'flag')} ${c.name}</a>`)}</div>${sourceLine(r)}`,
      );
    };
    draw();
    el.querySelector('#cflt').addEventListener('input', debounce((e) => draw(e.target.value), 120));
  } catch (e) {
    setHTML(box, errorBox(e));
  }
}

async function countryLeagues(el, country) {
  setHTML(el, html`<div class="page-head"><h1>Compétitions · ${country}</h1><a class="btn ghost" href="#/competitions">← Tous les pays</a></div>
    <div class="toolbar"><label class="chk"><input type="checkbox" id="cur"> Seulement les saisons en cours (current=true)</label></div>
    <div id="lst">${loader()}</div>`);
  const lst = el.querySelector('#lst');
  const load = async (current) => {
    setHTML(lst, loader());
    try {
      const r = await api('leagues', { country, current: current ? 'true' : undefined });
      setHTML(lst, html`${leaguesTable(r.response)}${sourceLine(r)}`);
    } catch (e) {
      setHTML(lst, errorBox(e));
    }
  };
  el.querySelector('#cur').addEventListener('change', (e) => load(e.target.checked));
  await load(false);
}

