import { api } from '../api.js';
import { store } from '../store.js';
import { html, raw, setHTML, fmt, replaceQuery } from '../util.js';
import { local, learned } from '../local.js';
import { CATALOG, GROUPS, findEndpoint } from '../catalog.js';
import { loader, errorBox, jsonTree, cacheBadge, kv, notice } from '../components.js';
import { toast } from '../toast.js';

const RECENT_LABEL = { fixture: 'match', team: 'équipe', player: 'joueur', league: 'compétition', season: 'saison', coach: 'entraîneur', venue: 'stade' };

function paramInput(p, value = '') {
  const id = `p-${p.name}`;
  const input = p.options
    ? html`<select name="${p.name}" id="${id}"><option value=""></option>${p.options.map((o) => html`<option ${String(o) === String(value) ? raw('selected') : ''}>${o}</option>`)}</select>`
    : html`<input name="${p.name}" id="${id}" type="${p.type === 'date' ? 'date' : 'text'}" ${p.type === 'int' ? raw('inputmode="numeric"') : ''} value="${value}" placeholder="${p.placeholder || ''}">`;
  return html`<div class="field"><label for="${id}"><code>${p.name}</code>${p.req ? html`<b class="req" title="obligatoire">*</b>` : ''} <small class="muted">${p.type}</small></label>${input}<small class="muted">${p.desc}</small></div>`;
}

function curlFor(endpoint, params) {
  const cfg = local()?.config || {};
  const base = (cfg.baseUrl || 'https://v3.football.api-sports.io').replace(/\/+$/, '');
  const qs = new URLSearchParams(params).toString();
  const url = `${base}/${endpoint}${qs ? `?${qs}` : ''}`;
  const hdr =
    cfg.provider === 'rapidapi'
      ? `-H "x-rapidapi-key: $API_FOOTBALL_KEY" -H "x-rapidapi-host: ${new URL(base).host}"`
      : '-H "x-apisports-key: $API_FOOTBALL_KEY"';
  return { url, curl: `curl -s "${url}" ${hdr}` };
}

export default function explorerView(el, { query }) {
  const path = query._e || 'status';
  const def = findEndpoint(path) || { path, params: [], desc: 'Endpoint hors catalogue : tous les paramètres passent par le champ libre.' };
  const preset = Object.fromEntries(Object.entries(query).filter(([k]) => !k.startsWith('_')));
  const known = new Set(def.params.map((p) => p.name));
  const extra = Object.entries(preset).filter(([k]) => !known.has(k)).map(([k, v]) => `${k}=${v}`).join('\n');
  const recent = store.get().recent;
  const L = learned();

  setHTML(
    el,
    html`
    <div class="page-head"><h1>Explorateur API</h1>
      <p class="muted small">Chaque requête passe par le proxy local : cache, limiteur ${local()?.quota?.throttle?.limit ?? 10} req/min et réserve de quota.</p></div>
    <div class="explorer">
      <aside class="ex-list">
        ${GROUPS.map((g) => html`<h4>${g}</h4>${CATALOG.filter((e) => e.group === g).map((e) => html`<a class="${e.path === def.path ? 'active' : ''}" href="#/explorer?_e=${e.path}">/${e.path}</a>`)}`)}
      </aside>
      <section class="ex-main">
        <h2><code>GET /${def.path}</code></h2>
        <p>${def.desc}</p>
        ${def.note ? notice(def.note) : ''}
        ${Object.keys(L.params || {}).length ? notice(html`Paramètres refusés par votre plan (détectés) : <b>${Object.keys(L.params).join(', ')}</b>`, 'warn') : ''}
        <form id="ex-form" autocomplete="off">
          <div class="ex-params">${def.params.length ? def.params.map((p) => paramInput(p, preset[p.name])) : html`<p class="muted">Aucun paramètre.</p>`}</div>
          <label class="field">Paramètres supplémentaires <small class="muted">(un par ligne : clé=valeur)</small>
            <textarea name="_extra" rows="2" placeholder="ex : page=2">${extra}</textarea></label>
          ${Object.keys(recent).length
            ? html`<div class="recent-ids"><small class="muted">IDs récents :</small> ${Object.entries(recent).map(
                ([k, v]) => html`<button type="button" class="chip" data-fill="${k}" data-val="${v}">${RECENT_LABEL[k] || k} ${v}</button>`,
              )}</div>`
            : ''}
          <div class="toolbar">
            <label class="chk"><input type="checkbox" name="_refresh"> Ignorer le cache</label>
            <label class="chk"><input type="checkbox" name="_cacheonly"> Cache uniquement (0 requête)</label>
            <label class="chk"><input type="checkbox" name="_override"> Ignorer la réserve</label>
            <span class="grow"></span>
            ${def.example ? html`<button type="button" class="btn ghost" data-example>Exemple</button>` : ''}
            <button class="btn primary">Envoyer</button>
          </div>
          <div class="ex-url"><code id="ex-url"></code><button type="button" class="btn tiny" data-copy="curl">Copier curl</button></div>
        </form>
        <div id="ex-out"></div>
        <h3>Historique</h3>
        <div id="ex-hist"></div>
      </section>
    </div>`,
  );

  const form = el.querySelector('#ex-form');
  const out = el.querySelector('#ex-out');

  const collect = () => {
    const fd = new FormData(form);
    const params = {};
    for (const p of def.params) {
      const v = String(fd.get(p.name) ?? '').trim();
      if (v) params[p.name] = v;
    }
    for (const line of String(fd.get('_extra') || '').split('\n')) {
      const i = line.indexOf('=');
      if (i > 0) params[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
    return { params, refresh: fd.has('_refresh'), cacheOnly: fd.has('_cacheonly'), override: fd.has('_override') };
  };
  const updateUrl = () => {
    const { params } = collect();
    el.querySelector('#ex-url').textContent = `GET ${curlFor(def.path, params).url}`;
  };
  form.addEventListener('input', updateUrl);
  updateUrl();

  form.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-fill]');
    if (chip) {
      const k = chip.dataset.fill;
      const target = form.elements[k] || (def.entity === k ? form.elements.id : null) || (k === 'fixture' && form.elements.ids ? form.elements.ids : null);
      if (target) target.value = chip.dataset.val;
      else toast(`Pas de paramètre « ${k} » pour cet endpoint`, 'warn');
      updateUrl();
    }
    if (e.target.closest('[data-example]')) {
      for (const [k, v] of Object.entries(def.example)) {
        const val = k === 'season' && L.seasons ? L.seasons.to : v; // saison accessible si connue
        if (form.elements[k]) form.elements[k].value = val;
      }
      updateUrl();
    }
    if (e.target.closest('[data-copy]')) {
      navigator.clipboard?.writeText(curlFor(def.path, collect().params).curl).then(
        () => toast('Commande curl copiée (clé à fournir via $API_FOOTBALL_KEY)', 'success'),
        () => toast('Copie impossible', 'error'),
      );
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { params, refresh, cacheOnly, override } = collect();
    const missing = def.params.filter((p) => p.req && !params[p.name]).map((p) => p.name);
    replaceQuery({ ...Object.fromEntries(def.params.map((p) => [p.name, null])), ...params, _e: def.path });
    setHTML(out, html`${missing.length ? notice(`Paramètre(s) obligatoire(s) manquant(s) : ${missing.join(', ')} — envoi quand même pour voir la réponse de l'API.`, 'warn') : ''}${loader('Requête en cours…')}`);
    const t0 = performance.now();
    try {
      const r = await api(def.path, params, { refresh, cacheOnly, override, allowErrors: true });
      renderResult(out, r, Math.round(performance.now() - t0));
      pushHistory(def.path, params, r);
    } catch (err) {
      setHTML(out, errorBox(err));
    }
    drawHistory();
  });

  const hist = el.querySelector('#ex-hist');
  const drawHistory = () => {
    const h = store.get().explorerHistory;
    setHTML(
      hist,
      h.length
        ? html`<ul class="hist">${h.map(
            (x) => html`<li><a href="#/explorer?${new URLSearchParams({ _e: x.endpoint, ...x.params })}"><code>/${x.endpoint}${Object.keys(x.params).length ? `?${new URLSearchParams(x.params)}` : ''}</code></a>
              <small class="muted">${fmt.ago(x.at)} · ${x.cache} · ${x.results ?? '?'} résultat(s)${x.errors ? ` · ${x.errors} erreur(s)` : ''}</small></li>`,
          )}</ul>`
        : html`<p class="muted small">Vide.</p>`,
    );
  };
  drawHistory();
}

function pushHistory(endpoint, params, r) {
  store.update(
    (s) => {
      s.explorerHistory = [
        { endpoint, params, at: Date.now(), cache: r.meta?.cache, results: r.body?.results, errors: r.errors.length },
        ...s.explorerHistory.filter((x) => !(x.endpoint === endpoint && JSON.stringify(x.params) === JSON.stringify(params))),
      ].slice(0, 30);
    },
    { silent: true },
  );
}

function renderResult(out, r, clientMs) {
  const m = r.meta || {};
  const b = r.body || {};
  const q = m.quota || {};
  let rawMode = false;
  const draw = () => {
    setHTML(
      out,
      html`
      <div class="card ex-meta">
        <div class="toolbar">${cacheBadge(m)} <span class="badge">HTTP ${m.httpStatus}</span>
          <span class="badge">${b.results ?? '?'} résultat(s)</span>
          ${b.paging ? html`<span class="badge">page ${b.paging.current}/${b.paging.total}</span>` : ''}
          <span class="muted small">${clientMs} ms côté navigateur${m.upstreamMs != null ? ` · ${m.upstreamMs} ms API` : ''}</span></div>
        ${kv([
          ['URL appelée', html`<code>${m.upstreamUrl}</code>`],
          ['Obtenue', m.fetchedAt ? `${fmt.iso(m.fetchedAt)} (${fmt.ago(m.fetchedAt)})` : '—'],
          ['Expire', m.expiresAt ? `${fmt.iso(m.expiresAt)} (TTL ${fmt.dur(m.ttl || 0)})` : 'non mise en cache'],
          ['Quota du jour', `${q.remainingDay ?? '?'} / ${q.limitDay ?? '?'} restantes`],
          ['Limite minute', `${q.perMinuteRemaining ?? '?'} / ${q.perMinuteLimit ?? '?'} (limiteur local : ${q.throttle?.inLastMinute ?? '?'}/${q.throttle?.limit ?? '?'})`],
          ['get / parameters', html`<code>${b.get}</code> <code>${JSON.stringify(b.parameters ?? {})}</code>`],
        ])}
        ${m.note ? notice(m.note, 'warn') : ''}
        ${r.errors.length ? html`<div class="error-box plan"><b>errors</b>${r.errors.map(([k, v]) => html`<p><code>${k}</code> : ${v}</p>`)}</div>` : ''}
      </div>
      <div class="toolbar">
        <button class="btn small" data-mode>${rawMode ? 'Vue arbre' : 'JSON brut'}</button>
        <button class="btn small" data-copyjson>Copier le JSON</button>
        <button class="btn small" data-dl>Télécharger</button>
      </div>
      <div class="json">${rawMode ? html`<pre>${JSON.stringify(b, null, 2)}</pre>` : jsonTree(b)}</div>`,
    );
    out.querySelector('[data-mode]').addEventListener('click', () => {
      rawMode = !rawMode;
      draw();
    });
    out.querySelector('[data-copyjson]').addEventListener('click', () => navigator.clipboard?.writeText(JSON.stringify(b, null, 2)).then(() => toast('JSON copié', 'success')));
    out.querySelector('[data-dl]').addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(b, null, 2)], { type: 'application/json' }));
      a.download = `${String(b.get || r.endpoint).replace(/\W+/g, '_')}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
  };
  draw();
}
