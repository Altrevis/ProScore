import { api } from '../api.js';
import { store } from '../store.js';
import { html, setHTML, fmt } from '../util.js';
import { simActive } from '../clock.js';
import { loader, errorBox, sourceLine, bindOddsRefresh, notice } from '../components.js';
import { loadLiveOdds } from '../oddsLoaders.js';
import { renderGroupedFixtures, bindModelOdds } from './matches.js';
import { toast } from '../toast.js';

export default async function liveView(el, { isCurrent }) {
  setHTML(
    el,
    html`
    <div class="page-head">
      <h1>En direct</h1>
      <div class="toolbar">
        <button class="btn" id="refresh">Rafraîchir</button>
        <label class="chk"><input type="checkbox" id="auto"> Auto (60 s)</label>
        <button class="btn" id="live-odds" title="/odds/live : 1 requête pour tous les matchs en cours">Cotes live</button>
      </div>
    </div>
    <p class="muted small">/fixtures?live=all est mis en cache 60 s : en mode auto, comptez ~60 requêtes par heure. Désactivez-le quand vous avez fini.</p>
    ${simActive() ? notice("L'horloge de simulation est active, mais cette page montre le direct réel.", 'warn') : ''}
    <div id="src"></div>
    <div id="list">${loader('Chargement des matchs en cours…')}</div>`,
  );
  const list = el.querySelector('#list');
  const fixtures = [];
  const byId = new Map();
  bindOddsRefresh(list, byId);
  bindModelOdds(list, () => fixtures);

  async function load(refresh = false) {
    try {
      const res = await api('fixtures', { live: 'all', timezone: store.get().settings.timezone }, { refresh });
      fixtures.length = 0;
      fixtures.push(...(res.response || []));
      byId.clear();
      fixtures.forEach((f) => byId.set(f.fixture.id, f));
      setHTML(el.querySelector('#src'), html`${sourceLine(res)} <span class="muted small">· ${fixtures.length} match(s) · ${fmt.iso(Date.now())}</span>`);
      renderGroupedFixtures(list, fixtures);
    } catch (e) {
      setHTML(list, errorBox(e));
    }
  }
  await load();

  el.querySelector('#refresh').addEventListener('click', () => load(true));
  el.querySelector('#live-odds').addEventListener('click', async (e) => {
    e.target.disabled = true;
    try {
      const { entries, res } = await loadLiveOdds();
      toast(`${entries.length} match(s) avec cotes live (${res.meta.cache})`, 'success');
    } catch (err) {
      toast(err.message, 'error', 7000);
    } finally {
      e.target.disabled = false;
    }
  });
  const timer = setInterval(() => {
    if (!isCurrent()) return clearInterval(timer);
    if (el.querySelector('#auto')?.checked) load(false);
  }, 60_000);
}
