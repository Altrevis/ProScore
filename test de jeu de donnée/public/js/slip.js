/** Coupon de paris (simple / combiné), argent fictif. */
import { store } from './store.js';
import { nowMs, simActive } from './clock.js';
import { html, setHTML, fmt, round2, uid } from './util.js';
import { toast } from './toast.js';

const DEFAULT_STAKE = 10;
const MAX_SELECTIONS = 20;
const registry = new Map();

export const selId = (fixtureId, market, value) => `${fixtureId}|${market}|${value}`;
export function registerSel(sel) {
  registry.set(sel.id, sel);
  return sel.id;
}
export const isSelected = (id) => store.get().slip.selections.some((s) => s.id === id);

export function toggleSel(id) {
  const sel = registry.get(id);
  if (!sel) return;
  store.update((s) => {
    const list = s.slip.selections;
    const i = list.findIndex((x) => x.id === id);
    if (i >= 0) {
      list.splice(i, 1);
      delete s.slip.stakes[id];
      return;
    }
    // Une seule issue par marché et par match : on remplace l'ancienne.
    const j = list.findIndex((x) => x.fixtureId === sel.fixtureId && x.market === sel.market);
    if (j >= 0) {
      delete s.slip.stakes[list[j].id];
      list.splice(j, 1);
    }
    if (list.length >= MAX_SELECTIONS) {
      toast(`Maximum ${MAX_SELECTIONS} sélections`, 'warn');
      return;
    }
    list.push({ ...sel, addedAt: Date.now() });
  });
}

const started = (x) => !x.live && x.kickoff * 1000 <= nowMs();

function makeBet(type, stake, sels) {
  return {
    id: uid(),
    type,
    stake: round2(stake),
    placedAt: new Date().toISOString(),
    simAt: simActive() ? new Date(nowMs()).toISOString() : null,
    selections: sels.map((x) => ({ ...x, result: 'pending' })),
    totalOdd: round2(sels.reduce((a, x) => a * x.odd, 1)),
    status: 'pending',
    payout: null,
  };
}

export function placeBets() {
  const s = store.get();
  const sels = s.slip.selections;
  if (!sels.length) return toast('Le coupon est vide', 'warn');
  const late = sels.filter(started);
  if (late.length) return toast(`Match déjà commencé : ${late.map((x) => `${x.home} – ${x.away}`).join(', ')}`, 'error');

  const bets = [];
  if (s.slip.mode === 'combo') {
    if (sels.length < 2) return toast('Un combiné demande au moins 2 sélections', 'warn');
    if (new Set(sels.map((x) => x.fixtureId)).size !== sels.length)
      return toast('Combiné impossible : plusieurs sélections sur un même match', 'error');
    bets.push(makeBet('combo', Number(s.slip.comboStake), sels));
  } else {
    for (const sel of sels) bets.push(makeBet('single', Number(s.slip.stakes[sel.id] ?? DEFAULT_STAKE), [sel]));
  }
  if (bets.some((b) => !(b.stake > 0))) return toast('Mise invalide', 'warn');
  const total = round2(bets.reduce((a, b) => a + b.stake, 0));
  if (total > s.wallet.balance + 1e-9) return toast(`Solde insuffisant (${fmt.money(s.wallet.balance)})`, 'error');

  store.update((st) => {
    st.wallet.balance = round2(st.wallet.balance - total);
    st.bets.unshift(...bets);
    st.slip.selections = [];
    st.slip.stakes = {};
  });
  toast(`${bets.length} pari${bets.length > 1 ? 's' : ''} placé${bets.length > 1 ? 's' : ''} · ${fmt.money(total)}`, 'success');
}

function footer() {
  const { slip, wallet } = store.get();
  const sels = slip.selections;
  if (!sels.length) return '';
  if (slip.mode === 'combo') {
    const odd = sels.reduce((a, x) => a * x.odd, 1);
    const dup = new Set(sels.map((x) => x.fixtureId)).size !== sels.length;
    return html`
      <div class="row"><span>Cote totale</span><b>${fmt.odd(odd)}</b></div>
      <label class="row"><span>Mise</span><span><input type="number" min="0.1" step="0.5" data-combo-stake value="${slip.comboStake}"> €</span></label>
      <div class="row gain"><span>Gain potentiel</span><b>${fmt.money(odd * Number(slip.comboStake || 0))}</b></div>
      ${dup ? html`<p class="warn small">Deux sélections sur le même match : combiné impossible.</p>` : ''}
      ${sels.length < 2 ? html`<p class="muted small">Ajoutez au moins 2 sélections.</p>` : ''}
      <button class="btn primary block" data-slip="place" ${dup || sels.length < 2 ? 'disabled' : ''}>Placer le combiné</button>`;
  }
  const stakes = sels.map((x) => Number(slip.stakes[x.id] ?? DEFAULT_STAKE));
  const total = stakes.reduce((a, b) => a + b, 0);
  const gain = sels.reduce((a, x, i) => a + x.odd * stakes[i], 0);
  return html`
    <div class="row"><span>Mise totale</span><b>${fmt.money(total)}</b></div>
    <div class="row gain"><span>Gain potentiel max.</span><b>${fmt.money(gain)}</b></div>
    ${total > wallet.balance ? html`<p class="warn small">Solde insuffisant.</p>` : ''}
    <button class="btn primary block" data-slip="place">Placer ${sels.length} pari${sels.length > 1 ? 's' : ''}</button>`;
}

export function renderSlip(el) {
  const s = store.get();
  const { slip } = s;
  const sels = slip.selections;
  const combo = slip.mode === 'combo';
  const open = s.bets.filter((b) => b.status === 'pending' || b.status === 'manual').length;
  setHTML(
    el,
    html`
    <div class="slip-head">
      <h2>Coupon <span class="count">${sels.length}</span></h2>
      ${sels.length ? html`<button class="btn tiny ghost" data-slip="clear">Vider</button>` : ''}
      <button class="btn tiny ghost only-narrow" data-slip="close">✕</button>
    </div>
    <div class="seg">
      <button data-slip="mode" data-mode="single" class="${combo ? '' : 'active'}">Simple</button>
      <button data-slip="mode" data-mode="combo" class="${combo ? 'active' : ''}">Combiné</button>
    </div>
    ${sels.length ? '' : html`<p class="muted small">Cliquez sur une cote pour l'ajouter. Argent fictif uniquement.</p>`}
    <ul class="slip-list">
      ${sels.map(
        (x) => html`<li class="slip-item ${started(x) ? 'late' : ''}">
          <button class="x" data-slip="remove" data-id="${x.id}" title="Retirer">×</button>
          <a class="si-match" href="#/match/${x.fixtureId}">${x.home} – ${x.away}</a>
          <div class="si-pick"><small>${x.market}</small> <b>${x.label}</b></div>
          <div class="si-meta"><span class="src">${x.source}${x.live ? ' · live' : ''}</span><span>${fmt.dateTime(x.kickoff)}</span><b class="si-odd">${fmt.odd(x.odd)}</b></div>
          ${started(x) ? html`<p class="warn small">Match commencé : retirez cette sélection.</p>` : ''}
          ${combo ? '' : html`<label class="stake">Mise <input type="number" min="0.1" step="0.5" data-stake="${x.id}" value="${slip.stakes[x.id] ?? DEFAULT_STAKE}"> €</label>`}
        </li>`,
      )}
    </ul>
    <div class="slip-foot">${footer()}</div>
    <div class="slip-wallet">Solde : <b>${fmt.money(s.wallet.balance)}</b> · <a href="#/bets">Mes paris (${open} en cours)</a></div>`,
  );
}

/** Délégation d'événements, à appeler une seule fois sur le conteneur du coupon. */
export function bindSlip(el) {
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-slip]');
    if (!b) return;
    const act = b.dataset.slip;
    if (act === 'remove') store.update((s) => {
      s.slip.selections = s.slip.selections.filter((x) => x.id !== b.dataset.id);
      delete s.slip.stakes[b.dataset.id];
    });
    if (act === 'clear') store.update((s) => {
      s.slip.selections = [];
      s.slip.stakes = {};
    });
    if (act === 'mode') store.update((s) => {
      s.slip.mode = b.dataset.mode;
    });
    if (act === 'place') placeBets();
    if (act === 'close') document.body.classList.remove('slip-open');
  });
  el.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.stake) store.update((s) => (s.slip.stakes[t.dataset.stake] = Number(t.value)), { silent: true });
    else if (t.hasAttribute('data-combo-stake')) store.update((s) => (s.slip.comboStake = Number(t.value)), { silent: true });
    else return;
    setHTML(el.querySelector('.slip-foot'), footer());
  });
}
