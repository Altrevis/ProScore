import { api } from '../api.js';
import { store } from '../store.js';
import { html, setHTML, fmt, isoDay, attr } from '../util.js';
import { refreshLocal, localCall, saveServerSettings, local, learned } from '../local.js';
import { loader, errorBox, empty, table, kv, notice, explorerHref } from '../components.js';
import { defaultSeason, seasonOf, suggestedSimDate } from '../clock.js';
import { toast } from '../toast.js';

/**
 * Sondes du diagnostic : chacune teste une capacité du plan (≈ 1 requête, puis gratuite grâce au cache).
 * Le serveur apprend les restrictions à partir des messages d'erreur renvoyés.
 */
function probes() {
  const today = isoDay(new Date());
  const cur = seasonOf(Date.now());
  const recentFixture = store.get().recent.fixture;
  return [
    { id: 'status', label: 'Compte et quota', endpoint: 'status', params: {}, cost: 0 },
    { id: 'today', label: "Matchs d'aujourd'hui (vraie date)", endpoint: 'fixtures', params: { date: today } },
    { id: 'live', label: 'Matchs en direct', endpoint: 'fixtures', params: { live: 'all' } },
    { id: 'season-cur', label: `Saison en cours (${cur}) — classement Ligue 1`, endpoint: 'standings', params: { league: 61, season: cur } },
    { id: 'season-prev', label: `Saison ${cur - 1} — classement Ligue 1`, endpoint: 'standings', params: { league: 61, season: cur - 1 } },
    { id: 'season-old', label: 'Saison 2022 — classement Ligue 1', endpoint: 'standings', params: { league: 61, season: 2022 } },
    { id: 'next', label: 'Paramètre next (5 prochains matchs du PSG)', endpoint: 'fixtures', params: { team: 85, next: 5 } },
    { id: 'last', label: 'Paramètre last (5 derniers matchs du PSG)', endpoint: 'fixtures', params: { team: 85, last: 5 } },
    { id: 'odds-today', label: "Cotes d'aujourd'hui", endpoint: 'odds', params: { date: today } },
    { id: 'odds-live', label: 'Cotes live', endpoint: 'odds/live', params: {} },
    { id: 'profiles', label: 'Recherche de joueur (players/profiles)', endpoint: 'players/profiles', params: { search: 'mbappe' } },
    ...(recentFixture ? [{ id: 'pred', label: `Prédictions (dernier match consulté #${recentFixture})`, endpoint: 'predictions', params: { fixture: recentFixture } }] : []),
  ];
}

export default async function quotaView(el) {
  setHTML(
    el,
    html`
    <div class="page-head"><h1>Quota, cache &amp; diagnostic</h1><button class="btn" id="reload">Actualiser</button></div>
    <div class="cols">
      <section class="card" id="q-status"><h3>Compte <code>/status</code></h3>${loader()}</section>
      <section class="card" id="q-local"><h3>Compteurs du proxy local</h3>${loader()}</section>
    </div>
    <section class="card" id="q-learned"><h3>Restrictions détectées automatiquement</h3></section>
    <section class="card" id="q-diag"><h3>Diagnostic du plan</h3></section>
    <section class="card" id="q-settings"><h3>Réglages</h3></section>
    <section class="card" id="q-cache"><h3>Cache disque</h3>${loader()}</section>
    <section class="card" id="q-log"><h3>Journal des appels</h3>${loader()}</section>`,
  );
  el.querySelector('#reload').addEventListener('click', () => quotaView(el));
  const $ = (s) => el.querySelector(s);

  await refreshLocal();
  drawLocal($('#q-local'));
  drawLearned($('#q-learned'), el);
  drawDiag($('#q-diag'), el);
  drawSettings($('#q-settings'), el);
  drawCache($('#q-cache'));
  drawLog($('#q-log'));

  try {
    const r = await api('status');
    const s = Array.isArray(r.response) ? r.response[0] : r.response;
    const used = s?.requests?.current ?? 0;
    const lim = s?.requests?.limit_day ?? 0;
    setHTML(
      $('#q-status'),
      html`<h3>Compte <code>/status</code></h3>
      ${kv([
        ['Titulaire', `${s?.account?.firstname || ''} ${s?.account?.lastname || ''}`.trim() || '—'],
        ['Plan', s?.subscription?.plan],
        ['Actif', s?.subscription?.active ? 'oui' : 'non'],
        ['Fin', s?.subscription?.end ? fmt.iso(s.subscription.end) : '—'],
        ['Requêtes aujourd\'hui', `${used} / ${lim}`],
      ])}
      <div class="meter"><i style="width:${lim ? Math.min(100, (used / lim) * 100) : 0}%"></i></div>
      <p class="muted small">Source officielle. Le quota est supposé repartir à zéro à 00:00 UTC.</p>`,
    );
    await refreshLocal();
    drawLocal($('#q-local'));
  } catch (e) {
    setHTML($('#q-status'), html`<h3>Compte <code>/status</code></h3>${errorBox(e)}`);
  }
}

function drawLocal(box) {
  const s = local();
  if (!s) return setHTML(box, html`<h3>Compteurs du proxy local</h3>${errorBox({ message: 'Serveur local injoignable.' })}`);
  const q = s.quota;
  setHTML(
    box,
    html`<h3>Compteurs du proxy local</h3>
    ${!s.config.hasKey ? notice('Aucune clé API configurée : renseignez API_FOOTBALL_KEY dans .env puis relancez le serveur.', 'bad') : ''}
    ${q.offline ? notice('Mode hors-ligne actif : seules les réponses en cache sont servies.', 'warn') : ''}
    ${kv([
      ['Fournisseur', `${s.config.provider} — ${s.config.baseUrl}`],
      ['Restant aujourd\'hui (en-têtes API)', q.remainingDay != null ? `${q.remainingDay} / ${q.limitDay ?? '?'}` : 'inconnu (aucun appel encore)'],
      ['Limite par minute (API)', q.perMinuteLimit != null ? `${q.perMinuteRemaining ?? '?'} / ${q.perMinuteLimit}` : 'inconnue'],
      ['Limiteur local', `${q.throttle.inLastMinute} appel(s) sur la dernière minute / ${q.throttle.limit} · ${q.throttle.waiting} en attente`],
      ['Appels envoyés aujourd\'hui', q.upstreamToday],
      ['Servis par le cache (économisés)', q.hitsToday],
      ['Servis expirés (secours)', q.staleToday],
      ['Réserve', `${q.reserve} requête(s)`],
      ['Plan', q.plan || '—'],
      ['Dernière MAJ', q.updatedAt ? fmt.iso(q.updatedAt) : '—'],
    ])}
    ${q.limitDay ? html`<div class="meter"><i style="width:${Math.min(100, ((q.limitDay - (q.remainingDay ?? q.limitDay)) / q.limitDay) * 100)}%"></i></div>` : ''}`,
  );
}

function drawLearned(box, root) {
  const L = learned();
  const params = Object.entries(L.params || {});
  setHTML(
    box,
    html`<h3>Restrictions détectées automatiquement</h3>
    <p class="muted small">Le serveur lit les messages d'erreur de l'API (ex. « Free plans do not have access to this season, try from 2021 to 2023 ») et s'en sert pour choisir des saisons et dates accessibles.</p>
    ${kv([
      ['Saisons accessibles', L.seasons ? html`<b>${L.seasons.from} → ${L.seasons.to}</b> <small class="muted">${L.seasons.text}</small>` : 'pas encore détecté'],
      ['Dates accessibles', L.dates ? html`<b>${L.dates.from} → ${L.dates.to}</b> <small class="muted">${L.dates.text}</small>` : 'pas encore détecté'],
      ['Paramètres refusés', params.length ? params.map(([k, v]) => html`<div><code>${k}</code> <small class="muted">${v.text}</small></div>`) : 'aucun détecté'],
      ['Saison par défaut utilisée', defaultSeason()],
    ])}
    ${L.seasons ? html`<button class="btn small" data-action="sim-season" data-season="${L.seasons.to}">Simuler le ${suggestedSimDate(L.seasons.to).toLocaleDateString('fr-FR')} (saison ${L.seasons.to})</button>` : ''}
    ${L.messages?.length
      ? html`<details><summary>Messages d'erreur reçus (${L.messages.length})</summary>${table(
          ['Quand', 'Requête', 'Clé', 'Message'],
          L.messages.map((m) => [fmt.iso(m.at), html`<a href="${explorerHref(m.endpoint, m.params)}"><code>/${m.endpoint}</code></a>`, m.key, m.text]),
        )}</details>`
      : ''}
    <button class="btn tiny ghost" data-reset-learned>Oublier ces restrictions</button>`,
  );
  box.querySelector('[data-reset-learned]').addEventListener('click', async () => {
    await localCall('/local/learned/reset', { method: 'POST' });
    await refreshLocal();
    drawLearned(box, root);
  });
}

function drawDiag(box, root) {
  const list = probes();
  const results = store.get().diagnostics || {};
  const cell = (r) => {
    if (!r) return html`<span class="muted">non testé</span>`;
    const cls = { ok: 'ok', empty: 'muted', plan: 'bad', error: 'warn' }[r.state];
    const label = { ok: `OK · ${r.results} résultat(s)`, empty: 'OK mais vide', plan: 'Bloqué par le plan', error: 'Erreur' }[r.state];
    return html`<span class="badge ${cls}">${label}</span> <small class="muted">${r.message || ''} · ${fmt.ago(r.at)} · ${r.cache || ''}</small>`;
  };
  setHTML(
    box,
    html`<h3>Diagnostic du plan</h3>
    <p class="muted small">Testez ce que votre clé peut vraiment faire. Chaque sonde coûte ≈ 1 requête la première fois (0 ensuite grâce au cache, sauf « ignorer le cache »).</p>
    <form id="diag-form">
      ${table(
        ['', 'Test', 'Requête', 'Résultat'],
        list.map((p) => [
          html`<input type="checkbox" name="probe" value="${p.id}" ${attr(!results[p.id], 'checked')}>`,
          p.label,
          html`<a href="${explorerHref(p.endpoint, p.params)}"><code>/${p.endpoint}${Object.keys(p.params).length ? `?${new URLSearchParams(p.params)}` : ''}</code></a>`,
          cell(results[p.id]),
        ]),
      )}
      <div class="toolbar"><label class="chk"><input type="checkbox" name="refresh"> Ignorer le cache</label>
        <button class="btn primary">Lancer les tests cochés</button><span class="muted small" id="diag-prog"></span></div>
    </form>`,
  );
  box.querySelector('#diag-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const chosen = list.filter((p) => fd.getAll('probe').includes(p.id));
    const refresh = fd.has('refresh');
    const prog = box.querySelector('#diag-prog');
    for (const [i, p] of chosen.entries()) {
      setHTML(prog, `${i + 1}/${chosen.length} : ${p.label}…`);
      let r;
      try {
        const res = await api(p.endpoint, p.params, { refresh, allowErrors: true });
        const planErr = res.errors.find(([k, v]) => k === 'plan' || /plan|subscription/i.test(v));
        if (planErr) r = { state: 'plan', message: planErr[1] };
        else if (res.errors.length) r = { state: 'error', message: res.errors.map(([k, v]) => `${k}: ${v}`).join(' · ') };
        else r = { state: res.body?.results ? 'ok' : 'empty', results: res.body?.results ?? 0 };
        r.cache = res.meta?.cache;
      } catch (err) {
        r = { state: 'error', message: err.message };
      }
      r.at = Date.now();
      store.update((s) => (s.diagnostics[p.id] = r), { silent: true });
    }
    await refreshLocal();
    toast('Diagnostic terminé', 'success');
    drawDiag(box, root);
    drawLearned(root.querySelector('#q-learned'), root);
    drawLocal(root.querySelector('#q-local'));
  });
}

function drawSettings(box, root) {
  const s = local()?.settings || {};
  const c = store.get().settings;
  setHTML(
    box,
    html`<h3>Réglages</h3>
    <form id="set-form" class="grid-form">
      <fieldset><legend>Serveur (proxy)</legend>
        <label class="chk"><input type="checkbox" name="offline" ${attr(s.offline, 'checked')}> Mode hors-ligne (cache uniquement, 0 requête)</label>
        <label>Réserve quotidienne <input type="number" name="reserve" min="0" value="${s.reserve ?? 5}"></label>
        <label>Limite par minute <input type="number" name="ratePerMinute" min="1" value="${s.ratePerMinute ?? 10}"></label>
      </fieldset>
      <fieldset><legend>Navigateur</legend>
        <label class="chk"><input type="checkbox" name="autoLoad" ${attr(c.autoLoad, 'checked')}> Charger automatiquement les blocs secondaires (consomme du quota)</label>
        <label>Fuseau horaire <input name="timezone" value="${c.timezone}"></label>
        <label>Marge des cotes synthétiques (%) <input type="number" name="margin" min="0" max="30" step="0.5" value="${Math.round(c.margin * 1000) / 10}"></label>
        <label>Bookmaker préféré (id) <input name="bookmaker" value="${c.bookmaker}"></label>
      </fieldset>
      <div class="toolbar"><button class="btn primary">Enregistrer</button>
        <button type="button" class="btn ghost" data-wipe>Effacer les données du navigateur (paris, réglages)</button></div>
    </form>`,
  );
  const form = box.querySelector('#set-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    try {
      await saveServerSettings({ offline: fd.has('offline'), reserve: Number(fd.get('reserve')), ratePerMinute: Number(fd.get('ratePerMinute')) });
      store.update((st) => {
        st.settings.autoLoad = fd.has('autoLoad');
        st.settings.timezone = String(fd.get('timezone') || 'Europe/Paris').trim();
        st.settings.margin = Math.max(0, Number(fd.get('margin')) / 100 || 0);
        st.settings.bookmaker = String(fd.get('bookmaker') || '').trim();
      });
      toast('Réglages enregistrés', 'success');
      drawLocal(root.querySelector('#q-local'));
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  box.querySelector('[data-wipe]').addEventListener('click', () => {
    if (confirm('Effacer paris, coupon, réglages et historique de l\'explorateur stockés dans ce navigateur ?')) {
      store.resetAll();
      toast('Données du navigateur effacées', 'success');
    }
  });
}

async function drawCache(box) {
  try {
    const c = await localCall('/local/cache');
    const eps = Object.entries(c.byEndpoint).sort((a, b) => b[1].count - a[1].count);
    setHTML(
      box,
      html`<h3>Cache disque <small class="muted">(data/cache)</small></h3>
      <p>${c.count} réponse(s) · ${fmt.bytes(c.size)} · ${c.expired} expirée(s) (gardées comme secours hors-ligne)</p>
      ${eps.length
        ? table(
            ['Endpoint', 'Réponses', 'Expirées', 'Taille', ''],
            eps.map(([ep, v]) => [html`<code>/${ep}</code>`, v.count, v.expired, fmt.bytes(v.size), html`<button class="btn tiny ghost" data-clear="${ep}">Vider</button>`]),
          )
        : empty('Cache vide.')}
      <div class="toolbar"><button class="btn small" data-clear-expired>Supprimer les expirées</button><button class="btn small ghost" data-clear-all>Tout vider</button></div>
      ${c.entries.length ? html`<details><summary>Dernières entrées</summary>${table(
        ['Clé', 'Obtenue', 'Expire', 'Résultats', 'Erreurs'],
        c.entries.slice(0, 100).map((x) => [html`<code>${x.key}</code>`, fmt.ago(x.fetchedAt), x.expiresAt > Date.now() ? `dans ${fmt.dur((x.expiresAt - Date.now()) / 1000)}` : 'expirée', x.results ?? '—', x.errors || ''] ),
      )}</details>` : ''}`,
    );
    box.onclick = async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      let q = null;
      if (b.dataset.clear) q = `?endpoint=${encodeURIComponent(b.dataset.clear)}`;
      else if (b.hasAttribute('data-clear-expired')) q = '?expired=1';
      else if (b.hasAttribute('data-clear-all')) {
        if (!confirm('Vider tout le cache ? Les prochaines pages consommeront du quota.')) return;
        q = '';
      } else return;
      const r = await localCall(`/local/cache${q}`, { method: 'DELETE' });
      toast(`${r.removed} entrée(s) supprimée(s)`, 'success');
      drawCache(box);
    };
  } catch (e) {
    setHTML(box, html`<h3>Cache disque</h3>${errorBox(e)}`);
  }
}

async function drawLog(box) {
  try {
    const { entries } = await localCall('/local/log?limit=150');
    const misses = entries.filter((x) => x.cache === 'MISS');
    setHTML(
      box,
      html`<h3>Journal des appels <small class="muted">(${misses.length} appels API, ${entries.length - misses.length} réponses du cache sur les ${entries.length} dernières lignes)</small></h3>
      <label class="chk"><input type="checkbox" id="only-miss" checked> Seulement les vrais appels API</label>
      <div id="log-table"></div>
      <button class="btn tiny ghost" data-clear-log>Vider le journal</button>`,
    );
    const draw = (onlyMiss) =>
      setHTML(
        box.querySelector('#log-table'),
        table(
          ['Heure', 'Requête', 'Source', 'HTTP', 'Résultats', 'Erreurs', 'ms', 'Restant'],
          (onlyMiss ? misses : entries).map((x) => [
            new Date(x.at).toLocaleTimeString('fr-FR'),
            html`<a href="${explorerHref(x.endpoint, x.params)}"><code>${x.key}</code></a>`,
            x.cache === 'MISS' ? html`<span class="badge warn">API</span>` : html`<span class="badge ok">cache</span>`,
            x.httpStatus,
            x.results ?? '—',
            (x.errors || []).map(([k, v]) => html`<div class="small"><code>${k}</code> ${v}</div>`),
            x.ms,
            x.remainingDay ?? '',
          ]),
          'log',
        ),
      );
    draw(true);
    box.querySelector('#only-miss').addEventListener('change', (e) => draw(e.target.checked));
    box.querySelector('[data-clear-log]').addEventListener('click', async () => {
      await localCall('/local/log', { method: 'DELETE' });
      drawLog(box);
    });
  } catch (e) {
    setHTML(box, html`<h3>Journal des appels</h3>${errorBox(e)}`);
  }
}
