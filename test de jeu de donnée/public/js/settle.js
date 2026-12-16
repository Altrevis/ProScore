/** Règlement des paris à partir des résultats renvoyés par /fixtures. */
import { store } from './store.js';
import { api } from './api.js';
import { nowMs, simActive, MATCH_SPAN_MS, FINISHED, VOIDED } from './clock.js';
import { round2 } from './util.js';

const AUTO = new Set([
  'match winner',
  'fulltime result',
  '1x2',
  'home/away',
  'double chance',
  'both teams score',
  'both teams to score',
  'goals over/under',
  'over/under line',
  'goals over/under first half',
  'exact score',
  'first half winner',
  'second half winner',
  'odd/even',
  'total - home',
  'total - away',
]);
export const isAutoMarket = (name) => AUTO.has(String(name).toLowerCase());

function fixtureState(f) {
  const st = f.fixture.status.short;
  if (simActive() && nowMs() < f.fixture.timestamp * 1000 + MATCH_SPAN_MS) return 'pending';
  if (FINISHED.has(st)) return 'final';
  if (VOIDED.has(st)) return 'void';
  if (st === 'PST' && simActive()) return 'void';
  return 'pending';
}

/** Les bookmakers règlent sur le temps réglementaire : score.fulltime, à défaut goals. */
const score90 = (f) => (f.score?.fulltime?.home != null ? f.score.fulltime : f.goals);
const check = (cond) => (cond ? 'won' : 'lost');

function overUnder(value, total) {
  const m = String(value).match(/^(Over|Under)\s+([\d.]+)$/i);
  if (!m || total == null || Number.isNaN(total)) return 'manual';
  const line = parseFloat(m[2]);
  if ((line * 2) % 1 !== 0) return 'manual'; // lignes asiatiques (2.25, 2.75) : réglage manuel
  if (total === line) return 'void';
  return check(m[1].toLowerCase() === 'over' ? total > line : total < line);
}
function winner(value, h, a) {
  if (h == null || a == null) return 'manual';
  if (value === 'Home') return check(h > a);
  if (value === 'Draw') return check(h === a);
  if (value === 'Away') return check(h < a);
  return 'manual';
}

/** → 'won' | 'lost' | 'void' | 'pending' | 'manual' */
export function evaluateSelection(sel, f) {
  const state = fixtureState(f);
  if (state !== 'final') return state;
  const { home: h, away: a } = score90(f);
  const ht = f.score?.halftime || {};
  const v = String(sel.value);
  switch (String(sel.market).toLowerCase()) {
    case 'match winner':
    case 'fulltime result':
    case '1x2':
      return winner(v, h, a);
    case 'home/away':
      return h === a ? 'void' : winner(v, h, a);
    case 'double chance': {
      const parts = v.split('/');
      if (parts.length !== 2) return 'manual';
      return check(parts.some((p) => winner(p, h, a) === 'won'));
    }
    case 'both teams score':
    case 'both teams to score':
      return check((h > 0 && a > 0) === (v === 'Yes'));
    case 'goals over/under':
    case 'over/under line':
      return overUnder(v, h + a);
    case 'goals over/under first half':
      return overUnder(v, ht.home + ht.away);
    case 'exact score': {
      const [x, y] = v.split(':').map(Number);
      return Number.isNaN(x) || Number.isNaN(y) ? 'manual' : check(h === x && a === y);
    }
    case 'first half winner':
      return winner(v, ht.home, ht.away);
    case 'second half winner':
      return ht.home == null ? 'manual' : winner(v, h - ht.home, a - ht.away);
    case 'odd/even':
      return check(((h + a) % 2 === 0) === (v === 'Even'));
    case 'total - home':
      return overUnder(v, h);
    case 'total - away':
      return overUnder(v, a);
    default:
      return 'manual';
  }
}

/** Calcule le statut d'un pari à partir de ses sélections et crédite le portefeuille si besoin. */
export function settleBet(s, bet) {
  if (bet.status !== 'pending' && bet.status !== 'manual') return;
  const rs = bet.selections.map((x) => x.result);
  const finish = (status, payout) => {
    bet.status = status;
    bet.payout = round2(payout);
    bet.settledAt = new Date().toISOString();
    s.wallet.balance = round2(s.wallet.balance + bet.payout);
  };
  if (rs.includes('lost')) return finish('lost', 0);
  if (rs.includes('pending')) {
    bet.status = 'pending';
    return;
  }
  if (rs.includes('manual')) {
    bet.status = 'manual';
    return;
  }
  if (rs.every((r) => r === 'void')) return finish('void', bet.stake);
  const odd = bet.selections.reduce((acc, x) => acc * (x.result === 'won' ? x.odd : 1), 1);
  finish('won', bet.stake * odd);
}

export function setManualResult(betId, selId, result) {
  store.update((s) => {
    const bet = s.bets.find((b) => b.id === betId);
    if (!bet || (bet.status !== 'pending' && bet.status !== 'manual')) return;
    const sel = bet.selections.find((x) => x.id === selId);
    if (!sel) return;
    sel.result = result;
    sel.manual = true;
    settleBet(s, bet);
  });
}

/**
 * Récupère les matchs des paris en cours (par lots de 20 avec ?ids=, soit 1 requête / 20 matchs),
 * puis règle ce qui peut l'être. Si ?ids= est refusé, repli sur ?id= match par match.
 */
export async function checkResults() {
  const open = store.get().bets.filter((b) => b.status === 'pending' || b.status === 'manual');
  const ids = [...new Set(open.flatMap((b) => b.selections.filter((x) => x.result === 'pending').map((x) => x.fixtureId)))];
  const fixtures = new Map();
  const errors = [];
  for (let i = 0; i < ids.length; i += 20) {
    const chunk = ids.slice(i, i + 20);
    try {
      const r = await api('fixtures', chunk.length === 1 ? { id: chunk[0] } : { ids: chunk.join('-') });
      for (const f of r.response || []) fixtures.set(f.fixture.id, f);
    } catch (e) {
      errors.push(e);
      if (chunk.length > 1 && e.kind === 'api') {
        for (const id of chunk) {
          try {
            const r = await api('fixtures', { id });
            for (const f of r.response || []) fixtures.set(f.fixture.id, f);
          } catch (e2) {
            errors.push(e2);
            break;
          }
        }
      }
    }
  }
  let settled = 0;
  store.update((s) => {
    for (const bet of s.bets) {
      if (bet.status !== 'pending' && bet.status !== 'manual') continue;
      for (const sel of bet.selections) {
        const f = fixtures.get(sel.fixtureId);
        if (sel.result !== 'pending' || !f) continue;
        sel.result = evaluateSelection(sel, f);
        if (sel.result !== 'pending') {
          const sc = score90(f);
          sel.final = `${sc.home ?? '?'}-${sc.away ?? '?'}`;
        }
      }
      settleBet(s, bet);
      if (bet.settledAt && ['won', 'lost', 'void'].includes(bet.status)) settled++;
    }
  });
  return { checked: ids.length, found: fixtures.size, settled, errors };
}
