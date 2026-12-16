import { api } from '../api.js';
import { html, setHTML, stripAccents } from '../util.js';
import { loader, errorBox, empty, img, table, sourceLine, lazy, notice } from '../components.js';
import { leaguesTable } from './competitions.js';

export default async function searchView(el, { query }) {
  const q = stripAccents(String(query.q || '').trim());
  setHTML(
    el,
    html`<div class="page-head"><h1>Recherche « ${q} »</h1></div>
    ${q.length < 3
      ? notice("L'API exige au moins 3 caractères pour le paramètre search.", 'warn')
      : html`
        <section class="card"><h3>Équipes <code>/teams?search=</code></h3><div id="r-teams">${loader()}</div></section>
        <section class="card"><h3>Compétitions <code>/leagues?search=</code></h3><div id="r-leagues">${loader()}</div></section>
        <section class="card"><h3>Joueurs <code>/players/profiles?search=</code></h3><div id="r-players"></div></section>
        <section class="card"><h3>Entraîneurs <code>/coachs?search=</code></h3><div id="r-coachs"></div></section>
        <section class="card"><h3>Stades <code>/venues?search=</code></h3><div id="r-venues"></div></section>`}`,
  );
  if (q.length < 3) return;

  const auto = async (sel, endpoint, renderFn) => {
    const box = el.querySelector(sel);
    try {
      const r = await api(endpoint, { search: q });
      setHTML(box, html`${r.response?.length ? renderFn(r.response) : empty('Aucun résultat.')}${sourceLine(r)}`);
    } catch (e) {
      setHTML(box, errorBox(e));
    }
  };
  const later = (sel, label, endpoint, renderFn) =>
    lazy(el.querySelector(sel), {
      label,
      load: (o) => api(endpoint, { search: q }, o),
      render: (x, r) => setHTML(x, html`${r.response?.length ? renderFn(r.response, r) : empty('Aucun résultat.')}${sourceLine(r)}`),
    });

  await Promise.all([
    auto('#r-teams', 'teams', (list) =>
      html`<div class="cards">${list.map(({ team, venue }) => html`<a class="card link team-card" href="#/team/${team.id}">${img(team.logo, 'logo lg')}<b>${team.name}</b><small class="muted">${team.country} · ${venue?.city || ''} · #${team.id}</small></a>`)}</div>`,
    ),
    auto('#r-leagues', 'leagues', leaguesTable),
  ]);
  later('#r-players', 'les joueurs', 'players/profiles', (list, r) =>
    html`${table(
      ['Joueur', 'Nationalité', 'Âge', 'Poste', 'ID'],
      list.map(({ player: p }) => [html`<a href="#/player/${p.id}">${img(p.photo, 'avatar')} ${p.name}</a>`, p.nationality, p.age, p.position, p.id]),
    )}${r.body?.paging?.total > 1 ? html`<p class="muted small">Page 1/${r.body.paging.total} — les pages suivantes sont dans l'explorateur.</p>` : ''}`,
  );
  later('#r-coachs', 'les entraîneurs', 'coachs', (list) =>
    table(['Entraîneur', 'Nationalité', 'Équipe actuelle'], list.map((c) => [html`${img(c.photo, 'avatar')} ${c.name}`, c.nationality, c.team?.name ? html`<a href="#/team/${c.team.id}">${c.team.name}</a>` : '—'])),
  );
  later('#r-venues', 'les stades', 'venues', (list) =>
    table(['Stade', 'Ville', 'Pays', 'Capacité', 'Surface'], list.map((v) => [v.name, v.city, v.country, v.capacity, v.surface])),
  );
}
