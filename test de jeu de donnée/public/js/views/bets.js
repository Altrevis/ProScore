import { store } from '../store.js';
import { html, setHTML, fmt, round2 } from '../util.js';
import { simActive, nowMs, shiftSim } from '../clock.js';
import { checkResults, setManualResult, isAutoMarket } from '../settle.js';
import { empty, notice, errorBox } from '../components.js';
import { toast } from '../toast.js';

const STATUS = {
  pending: ['En cours', ''],
  manual: ['À régler à la main', 'warn'],
  won: ['Gagné', 'ok'],
  lost: ['Perdu', 'bad'],
  void: ['Remboursé', 'muted'],
};
const RES_ICON = { pending: '⏳', won: '✅', lost: '❌', void: '↩️', manual: '✋' };

function betCard(b) {
  const [label, cls] = STATUS[b.status] || [b.status, ''];
  const open = b.status === 'pending' || b.status === 'manual';
  const potential = round2(b.stake * b.totalOdd);
  return html`<div class="card bet ${cls}">
    <div class="bet-head">
      <b>${b.type === 'combo' ? `Combiné ×${b.selections.length}` : 'Simple'}</b>
      <span class="badge ${cls}">${label}</span>
      <span class="muted small">placé le ${fmt.iso(b.placedAt)}${b.simAt ? ` · date simulée ${fmt.iso(b.simAt)}` : ''}</span>
    </div>
    <ul class="bet-sels">${b.selections.map(
      (x) => html`<li>
        <span class="ri" title="${x.result}">${RES_ICON[x.result] || '?'}</span>
        <a href="#/match/${x.fixtureId}">${x.home} – ${x.away}</a>
        <span class="muted">${x.market}${isAutoMarket(x.market) ? '' : ' ✋'} :</span> <b>${x.label}</b> @ ${fmt.odd(x.odd)}
        <small class="muted">${x.source}${x.final ? ` · score ${x.final}` : ''}${x.manual ? ' · réglé à la main' : ''}</small>
        ${open && (x.result === 'pending' || x.result === 'manual')
          ? html`<span class="manual-btns" title="Forcer le résultat">
              <button class="btn tiny" data-man="won" data-bet="${b.id}" data-sel="${x.id}">✓</button>
              <button class="btn tiny" data-man="lost" data-bet="${b.id}" data-sel="${x.id}">✗</button>
              <button class="btn tiny" data-man="void" data-bet="${b.id}" data-sel="${x.id}">↩</button></span>`
          : ''}
      </li>`,
    )}</ul>
    <div class="bet-foot">
      <span>Mise <b>${fmt.money(b.stake)}</b></span>
      <span>Cote <b>${fmt.odd(b.totalOdd)}</b></span>
      ${open ? html`<span>Gain potentiel <b>${fmt.money(potential)}</b></span>` : html`<span>Retour <b>${fmt.money(b.payout)}</b></span>`}
    </div>
  </div>`;
}

export default function betsView(el) {
  let lastCheck = null;
  const draw = () => {
    const s = store.get();
    const bets = s.bets;
    const open = bets.filter((b) => b.status === 'pending' || b.status === 'manual');
    const done = bets.filter((b) => !open.includes(b));
    const staked = done.reduce((a, b) => a + b.stake, 0);
    const back = done.reduce((a, b) => a + (b.payout || 0), 0);
    const won = done.filter((b) => b.status === 'won').length;
    const openIds = new Set(open.flatMap((b) => b.selections.filter((x) => x.result === 'pending').map((x) => x.fixtureId)));
    setHTML(
      el,
      html`
      <div class="page-head">
        <h1>Mes paris</h1>
        <div class="toolbar">
          <button class="btn primary" data-act="check" ${openIds.size ? '' : 'disabled'}>Vérifier les résultats (≈ ${Math.ceil(openIds.size / 20)} req.)</button>
          <button class="btn ghost" data-act="reset">Réinitialiser</button>
        </div>
      </div>
      <div class="kpis">
        <div class="kpi"><b>${fmt.money(s.wallet.balance)}</b><span>Solde</span></div>
        <div class="kpi"><b>${fmt.money(open.reduce((a, b) => a + b.stake, 0))}</b><span>En jeu (${open.length})</span></div>
        <div class="kpi"><b>${fmt.money(staked)}</b><span>Misé (réglés)</span></div>
        <div class="kpi"><b class="${back - staked >= 0 ? 'pos' : 'neg'}">${fmt.money(back - staked)}</b><span>Bénéfice</span></div>
        <div class="kpi"><b>${staked ? `${Math.round(((back - staked) / staked) * 100)} %` : '—'}</b><span>ROI</span></div>
        <div class="kpi"><b>${done.length ? `${Math.round((won / done.length) * 100)} %` : '—'}</b><span>Réussite</span></div>
      </div>
      ${simActive()
        ? notice(html`Simulation : nous sommes le <b>${new Date(nowMs()).toLocaleString('fr-FR')}</b>. Un match est réglable ~2 h après son coup d'envoi.
            <span class="toolbar inline"><button class="btn tiny" data-shift="10800000">+3 h</button><button class="btn tiny" data-shift="86400000">+1 j</button><button class="btn tiny" data-shift="604800000">+1 sem.</button></span>`)
        : ''}
      ${lastCheck ? html`<div id="check-res">${lastCheck}</div>` : ''}
      <h2>En cours (${open.length})</h2>
      ${open.length ? open.map(betCard) : empty('Aucun pari en cours. Cliquez sur une cote pour remplir le coupon.')}
      <h2>Historique (${done.length})</h2>
      ${done.length ? done.map(betCard) : empty('Aucun pari réglé.')}`,
    );
  };
  draw();
  const off = store.subscribe(() => {
    if (!el.isConnected) return off();
    draw();
  });

  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.act === 'check') {
      b.disabled = true;
      b.textContent = 'Vérification…';
      try {
        const r = await checkResults();
        lastCheck = html`${notice(`${r.checked} match(s) vérifié(s), ${r.found} trouvé(s), ${r.settled} pari(s) réglé(s).`, r.settled ? 'ok' : '')}${r.errors.slice(0, 2).map(errorBox)}`;
        toast(`${r.settled} pari(s) réglé(s)`, r.settled ? 'success' : 'info');
      } catch (err) {
        lastCheck = errorBox(err);
      }
      draw();
    }
    if (b.dataset.act === 'reset') {
      if (!confirm('Remettre le solde à 1 000 € et effacer tous les paris ?')) return;
      store.update((s) => {
        s.wallet.balance = s.wallet.initial;
        s.bets = [];
      });
    }
    if (b.dataset.man) setManualResult(b.dataset.bet, b.dataset.sel, b.dataset.man);
    if (b.dataset.shift) shiftSim(Number(b.dataset.shift));
  });
}
