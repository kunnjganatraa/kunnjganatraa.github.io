/* Options desk: look-alike history, strategy search, diagnosis and improvements. Needs engine.js. */
(function (root) {
'use strict';
const OD = root.OD || (typeof require !== 'undefined' ? require('./engine.js') : null);

/* Walk-forward finding (Jan 2022 to Dec 2026): realised profit was about 0.3x of the modelled edge. */
OD.HAIRCUT = 0.3;

/* compressed scenario set for fast search: tails kept one by one, middle averaged in small groups */
OD.compress = function (sc, groups) {
  const M = sc.M, ix = Array.from({ length: M }, (_, i) => i).sort((a, b) => sc.m[a] - sc.m[b]), tail = 60, m = [], w = [];
  for (let i = 0; i < tail; i++) { m.push(sc.m[ix[i]]); w.push(1 / M); }
  const G = groups || 240, mid = M - 2 * tail; for (let g = 0; g < G; g++) { const a = tail + Math.floor(g * mid / G), b = tail + Math.floor((g + 1) * mid / G); let s = 0; for (let i = a; i < b; i++) s += sc.m[ix[i]]; if (b > a) { m.push(s / (b - a)); w.push((b - a) / M); } }
  for (let i = M - tail; i < M; i++) { m.push(sc.m[ix[i]]); w.push(1 / M); }
  return { m: Float64Array.from(m), w: Float64Array.from(w), n: m.length };
};

/* ---------------------------------------------------------------- history of look-alikes */
OD.twinSpec = function (legs, ctx) {
  const h = OD.horizon(legs), ch = ctx.chains[h]; if (!ch || legs.some(l => l.t === 'FUT')) return null;
  const N = Math.max(1, Math.round(ch.N)), far = [...new Set(legs.map(l => l.e))].filter(e => e !== h); if (far.length > 1) return null;
  const rules = legs.map(l => { const c = ctx.chains[l.e], s = Math.log(l.k / c.F) / (c.atm * Math.sqrt(c.T)); return l.e === h ? { t: l.t, q: l.q, s } : { t: l.t, q: l.q, s, x: 1 }; });
  /* far legs at the same strike as a near leg stay locked to it */
  legs.forEach((l, i) => { if (l.e !== h) { const j = legs.findIndex(x => x.e === h && x.k === l.k); if (j >= 0) rules[i] = { t: l.t, q: l.q, x: 1, same: j }; } });
  const m = N > 11 || ctx.und === 'BANKNIFTY' ? 'm' : 'w'; if (far.length && (N > 5 && m === 'w')) return null; if (N > 45) return null;
  return { rules, N, m };
};
OD.twin = function (legs, ctx, db, opt) {
  const s = OD.twinSpec(legs, ctx); if (!s || !db) return null;
  const r = OD.backtest(db, ctx.H, { ...s, ...(opt || {}) }, { ref: ctx.spot, lot: OD.UND[ctx.und].lot(legs[0].e) }); if (r.tr.length < 15) return null;
  const q = OD.summary(r.tr); q.zone = OD.zoneMean(r.tr, ctx.vix); q.near = r.tr.filter(t => Math.abs(Math.log(t.vix / ctx.vix)) < 0.2); q.tr = r.tr; q.spec = s; q.skip = r.skip; return q;
};
/* direction-adjusted average, weighted towards days whose VIX was close to today's and pulled towards the all-days average.
   Taking market direction out made this check a better predictor in walk-forward tests. */
OD.zoneMean = function (tr, vix, h, k) { h = h || .25; k = k == null ? 30 : k; let s = 0, w = 0, a = 0; for (const t of tr) { const u = Math.exp(-.5 * (Math.log(t.vix / vix) / h) ** 2); s += u * t.hn; w += u; a += t.hn; } return (s + k * a / tr.length) / (w + k); };
OD.zoneFromBuckets = function (b, vix, h, k) { h = h || .25; k = k == null ? 30 : k; let s = 0, w = 0, a = 0, n = 0; for (const [bn, bv, bs] of b) { const u = Math.exp(-.5 * (Math.log(bv / vix) / h) ** 2); s += u * bs; w += u * bn; a += bs; n += bn; } return (s + k * a / n) / (w + k); };

/* exit-rule comparison on the look-alikes, each rule paired with simply holding to expiry */
OD.exitTests = function (legs, ctx, db) {
  const s = OD.twinSpec(legs, ctx); if (!s || !db || s.N < 2) return null; const o = { ref: ctx.spot, lot: OD.UND[ctx.und].lot(legs[0].e) };
  const T = [['Hold to expiry', {}], ['Close 1 session before expiry', { exitN: 1 }]]; if (s.N > 3) T.push(['Close 2 sessions before expiry', { exitN: 2 }]);
  T.push(['Take profit at 50%', { tp: .5 }], ['Take profit at 70%', { tp: .7 }], ['Stop at 1x premium', { sl: 1 }], ['Stop at 2x premium', { sl: 2 }], ['50% target and 2x stop', { tp: .5, sl: 2 }]);
  let base = null; const out = [];
  for (const [n, x] of T) {
    const r = OD.backtest(db, ctx.H, { ...s, ...x }, o); if (r.tr.length < 15) return null; const q = OD.summary(r.tr), row = { n, x, avg: q.avg, win: q.win, worst: q.worst, dd: q.dd, cvar: q.cvar, t: q.t, n_: q.n };
    if (!base) base = new Map(r.tr.map(t => [t.e, t.net])); else { const d = r.tr.filter(t => base.has(t.e)).map(t => t.net - base.get(t.e)), m = OD.mean(d), sd = Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, d.length - 1)); row.diff = m; row.dt = sd ? m / sd * Math.sqrt(d.length) : 0; }
    out.push(row);
  }
  return out;
};

/* the two checks */
OD.keys = function (r, tw) { const live = r.ev > 0, hist = tw ? tw.zone > 0 : null; return { live, hist, n: (live ? 1 : 0) + (hist ? 1 : 0) }; };

/* ---------------------------------------------------------------- strategy search on the live chain */
OD.scan = function (ctx, exp, opt) {
  opt = opt || {}; const ch = ctx.chains[exp]; if (!ch) return []; const u = OD.UND[ctx.und], lot = u.lot(exp), F = ch.F, sd = ch.sd;
  /* rank as if the view were only 60% right, so that far-off lottery strikes do not win; show results for the full view */
  const V = opt.view, half = V ? { drift: (V.drift || 0) * .6, volMult: 1 + ((V.volMult || 1) - 1) * .6 } : null, sc = OD.sc(ctx, exp, V), cs = OD.compress(OD.sc(ctx, exp, half), 240), n = cs.n;
  const aim = !V ? [] : V.drift ? [F * (1 + V.drift)] : V.volMult < 1 ? [F] : [F + 1.3 * sd, F - 1.3 * sd];
  let ks = ch.strikes().filter(k => Math.abs(k - F) < 3 * sd); const st = ch.step * (sd / ch.step > 14 ? 2 : 1); ks = ks.filter(k => k % st === 0); if (ks.length > 46) { const s2 = st * 2; ks = ks.filter(k => k % s2 === 0); }
  if (ks.length < 6) return [];
  const ST = new Float64Array(n); for (let i = 0; i < n; i++) ST[i] = F * cs.m[i];
  const memo = {}; const opn = (t, k) => { const key = t + k; if (memo[key]) return memo[key]; const pay = new Float64Array(n); let e = 0; for (let i = 0; i < n; i++) { pay[i] = t === 'CE' ? Math.max(ST[i] - k, 0) : Math.max(k - ST[i], 0); e += pay[i] * cs.w[i]; } const p = ch.px(t, k); return memo[key] = { t, k, p, pay, e, itm: pay.reduce((a, x, i) => a + (x > 0 ? cs.w[i] : 0), 0) }; };
  const legCost = (o, q) => OD.orderCost(Math.sign(q), o.p, Math.abs(q) * lot, u.exch).total + OD.slip(o.p) * (ch.slipK || 1) * Math.abs(q) * lot + o.itm * OD.CFG.brokerage * 1.18;
  const res = []; const buf = new Float64Array(n);
  const add = (fam, view, L) => {
    for (const l of L) if ((l[0] === 'CE' ? F - l[1] : l[1] - F) > .55 * sd) return;
    const o = L.map(l => opn(l[0], l[1])); let ev = 0, c0 = 0, cost = 0; for (let j = 0; j < L.length; j++) { const q = L[j][2]; ev += q * (o[j].e - o[j].p) * lot; c0 += q * o[j].p * lot; cost += legCost(o[j], q); }
    ev -= cost; let up = 0, dn = 0; for (const l of L) { if (l[0] === 'CE') up += l[2]; else dn += l[2]; } const open = up < 0 || dn < 0;
    if (opt.risk === 'defined' && open) return;
    res.push({ fam, view, L, o, ev, c0, cost, open });
  };
  const OTMc = ks.filter(k => k >= F), OTMp = ks.filter(k => k < F), near = x => ks.reduce((b, k) => Math.abs(k - x) < Math.abs(b - x) ? k : b, ks[0]), atm = near(F), W = [.4, .6, .8, 1, 1.3, 1.7].map(x => Math.max(st, Math.round(x * sd / st) * st)).filter((x, i, a) => a.indexOf(x) === i), has = k => ks.includes(k);
  const want = opt.fams ? f => opt.fams.includes(f) : () => true;
  for (const k of ks) { const z = (k - F) / sd;
    if (z > -.6 && z < 1.6) { if (want('Long call')) add('Long call', 'up', [['CE', k, 1]]); }
    if (z < .6 && z > -1.6) { if (want('Long put')) add('Long put', 'down', [['PE', k, 1]]); }
    if (z > .4 && z < 2.6) add('Short call', 'down', [['CE', k, -1]]); if (z < -.4 && z > -2.6) add('Short put', 'up', [['PE', k, -1]]);
    for (const w of W) { const a = k + w, b = k - w;
      if (has(a) && z > -.6 && z < 2) { add('Bull call spread', 'up', [['CE', k, 1], ['CE', a, -1]]); if (z > .1) add('Bear call spread', 'down', [['CE', k, -1], ['CE', a, 1]]); }
      if (has(b) && z < .6 && z > -2) { add('Bear put spread', 'down', [['PE', k, 1], ['PE', b, -1]]); if (z < -.1) add('Bull put spread', 'up', [['PE', k, -1], ['PE', b, 1]]); }
      for (const w2 of W) { if (w2 < w || w2 > 2.5 * w) continue;
        if (has(k + w) && has(k + w + w2) && z > -1.2 && z < 1) add(w === w2 ? 'Call butterfly' : 'Broken-wing call fly', z + w / sd > .3 ? 'up' : 'flat', [['CE', k, 1], ['CE', k + w, -2], ['CE', k + w + w2, 1]]);
        if (has(k - w) && has(k - w - w2) && z < 1.2 && z > -1) add(w === w2 ? 'Put butterfly' : 'Broken-wing put fly', z - w / sd < -.3 ? 'down' : 'flat', [['PE', k, 1], ['PE', k - w, -2], ['PE', k - w - w2, 1]]); }
      if (has(a) && z > -.3 && z < 1.2) add('Call ratio 1x2', 'up', [['CE', k, 1], ['CE', a, -2]]); if (has(b) && z < .3 && z > -1.2) add('Put ratio 1x2', 'down', [['PE', k, 1], ['PE', b, -2]]);
    } }
  const pc = OTMp.filter(k => (F - k) / sd > .35 && (F - k) / sd < 2.3), cc = OTMc.filter(k => (k - F) / sd > .35 && (k - F) / sd < 2.3), thin = (a, m) => a.length > m ? a.filter((_, i) => i % Math.ceil(a.length / m) === 0) : a;
  for (const p of thin(pc, 11)) for (const c of thin(cc, 11)) { add('Short strangle', 'flat', [['PE', p, -1], ['CE', c, -1]]); for (const w of W) if (has(p - w) && has(c + w)) add('Iron condor', 'flat', [['PE', p - w, 1], ['PE', p, -1], ['CE', c, -1], ['CE', c + w, 1]]); }
  add('Short straddle', 'flat', [['PE', atm, -1], ['CE', atm, -1]]); add('Long straddle', 'big', [['PE', atm, 1], ['CE', atm, 1]]);
  for (const w of W.concat([Math.round(2 * sd / st) * st])) if (has(atm - w) && has(atm + w)) { add('Iron fly', 'flat', [['PE', atm - w, 1], ['PE', atm, -1], ['CE', atm, -1], ['CE', atm + w, 1]]); add('Reverse iron fly', 'big', [['PE', atm - w, -1], ['PE', atm, 1], ['CE', atm, 1], ['CE', atm + w, -1]]); }
  for (const x of [.3, .5, .8]) { const p = near(F - x * sd), c = near(F + x * sd); if (p < c) add('Long strangle', 'big', [['PE', p, 1], ['CE', c, 1]]); }
  /* second pass: tail loss and odds on the compressed set */
  const cand = opt.dir ? res.filter(r => opt.dir.includes(r.view)) : res; cand.sort((a, b) => b.ev - a.ev); const keep = [], perF = {};
  for (const r of cand) { perF[r.fam] = (perF[r.fam] || 0) + 1; if (perF[r.fam] <= 60) keep.push(r); }
  for (const r of keep) {
    buf.fill(-r.c0 - r.cost); for (let j = 0; j < r.L.length; j++) { const q = r.L[j][2] * lot, p = r.o[j].pay; for (let i = 0; i < n; i++) buf[i] += q * p[i]; }
    const ix = Array.from(buf.keys()).sort((a, b) => buf[a] - buf[b]); let w = 0, s = 0, pop = 0; for (const i of ix) { const t = Math.min(cs.w[i], .05 - w); if (t > 0) { s += t * buf[i]; w += t; } if (buf[i] > 0) pop += cs.w[i]; } r.cvar = s / .05; r.pop = pop; r.worst = buf[ix[0]]; r.best = buf[ix[ix.length - 1]];
    let v2 = 0, mu = 0; for (let i = 0; i < n; i++) mu += cs.w[i] * buf[i]; for (let i = 0; i < n; i++) v2 += cs.w[i] * (buf[i] - mu) ** 2; r.score = V ? r.ev / Math.max(300, Math.sqrt(v2)) : r.ev / Math.max(500, -r.cvar);
    r.aim = !aim.length || aim.some(f => OD.payoffAt(r.L.map(l => ({ t: l[0], k: l[1], q: l[2] })), f) * lot - r.c0 - r.cost > 0);
  }
  let ok = keep.filter(r => r.aim && (opt.minPop ? r.pop >= opt.minPop : true) && (opt.maxLoss ? -r.worst <= opt.maxLoss : true) && (opt.maxCost ? r.c0 <= opt.maxCost : true)); ok.sort((a, b) => b.score - a.score);
  const cnt = {}, out = []; for (const r of ok) { cnt[r.fam] = (cnt[r.fam] || 0) + 1; if (cnt[r.fam] > (opt.perFam || 1)) continue; const legs = r.L.map(l => ({ t: l[0], k: l[1], q: l[2], e: exp, px: ch.px(l[0], l[1]) })); out.push({ fam: r.fam, view: r.view, legs, open: r.open, r: OD.evaluate(legs, ctx, { sc }) }); if (out.length >= (opt.max || 12)) break; }
  out.tested = res.length; return out;
};

/* ---------------------------------------------------------------- naming */
OD.nameOf = function (legs) {
  const n = legs.length, same = legs.every(l => l.e === legs[0].e), C = legs.filter(l => l.t === 'CE').sort((a, b) => a.k - b.k), P = legs.filter(l => l.t === 'PE').sort((a, b) => a.k - b.k), sg = a => a.map(l => l.q > 0 ? '+' : '-').join('');
  if (!n) return 'No position'; if (legs.some(l => l.t === 'FUT')) return n === 1 ? (legs[0].q > 0 ? 'Long future' : 'Short future') : 'Futures with options';
  if (!same) { if (n === 2 && legs[0].t === legs[1].t && legs[0].k === legs[1].k) return legs[0].t === 'CE' ? 'Call calendar' : 'Put calendar'; if (n === 2 && legs[0].t === legs[1].t) return 'Diagonal spread'; return n === 4 ? 'Double calendar' : 'Multi-expiry position'; }
  const ab = legs.map(l => Math.abs(l.q)), eq = ab.every(x => x === ab[0]);
  if (n === 1) return (legs[0].q > 0 ? 'Long ' : 'Short ') + (legs[0].t === 'CE' ? 'call' : 'put');
  if (n === 2 && C.length === 1 && P.length === 1) { const s = legs[0].q > 0 === legs[1].q > 0; if (s) return (legs[0].q > 0 ? 'Long ' : 'Short ') + (C[0].k === P[0].k ? 'straddle' : 'strangle'); return C[0].q > 0 ? 'Bullish risk reversal' : 'Bearish risk reversal'; }
  if (n === 2) { const a = C.length ? C : P, g = sg(a); if (eq) return C.length ? (g === '+-' ? 'Bull call spread' : g === '-+' ? 'Bear call spread' : 'Call pair') : (g === '+-' ? 'Bull put spread' : g === '-+' ? 'Bear put spread' : 'Put pair'); const t = C.length ? 'Call' : 'Put', lo = legs.filter(l => l.q > 0).reduce((x, l) => x + l.q, 0), sh = -legs.filter(l => l.q < 0).reduce((x, l) => x + l.q, 0); return lo && sh ? t + (lo > sh ? ' backspread' : ' ratio spread') : t + ' pair'; }
  if (n === 3 && (C.length === 3 || P.length === 3)) { const a = C.length ? C : P; if (sg(a) === '+-+') return (a[1].k - a[0].k === a[2].k - a[1].k ? '' : 'Broken-wing ') + (C.length ? (a[1].k - a[0].k === a[2].k - a[1].k ? 'Call butterfly' : 'call fly') : (a[1].k - a[0].k === a[2].k - a[1].k ? 'Put butterfly' : 'put fly')); return 'Three-leg spread'; }
  if (n === 3) { if (sg(C) === '-+' && sg(P) === '-') return 'Jade lizard'; if (sg(P) === '+-' && sg(C) === '-') return 'Reverse lizard'; return 'Three-leg position'; }
  if (n === 4 && C.length === 2 && P.length === 2) { if (sg(P) === '+-' && sg(C) === '-+') return P[1].k === C[0].k ? 'Iron fly' : 'Iron condor'; if (sg(P) === '-+' && sg(C) === '+-') return P[1].k === C[0].k ? 'Reverse iron fly' : 'Reverse iron condor'; }
  return n + '-leg position';
};

/* a loss so large it is uncapped in practice (short puts can only lose down to zero) */
OD.isOpen = (r, ctx, lots) => !isFinite(r.maxL) || r.maxL < -.2 * ctx.spot * OD.UND[ctx.und].lot(r.h) * (lots || 1);

/* ---------------------------------------------------------------- diagnosis */
const inr = x => { const s = x < 0 ? '-' : '', v = Math.abs(Math.round(x)).toString(); const a = v.length > 3 ? v.slice(0, -3).replace(/\B(?=(\d\d)+(?!\d))/g, ',') + ',' + v.slice(-3) : v; return s + '₹' + a; };
OD.inr = inr; OD.inrK = x => { const a = Math.abs(x), s = x < 0 ? '-' : ''; return a >= 1e7 ? s + '₹' + (a / 1e7).toFixed(2) + ' cr' : a >= 1e5 ? s + '₹' + (a / 1e5).toFixed(2) + ' L' : inr(x); };
/* d: the date; r: the first session that can react (a 7 pm release moves the next day's open); w: 2 = can move the whole index, 1 = worth knowing.
   Checked on 25 December 2026 against bls.gov, mospi.gov.in, rbi.org.in, federalreserve.gov and company filings. */
OD.EVENTS = [
  { d: '2026-12-28', r: '2026-12-29', n: 'India factory output for November', w: 1 },
  { d: '2026-12-31', r: '2026-12-31', n: 'US Fed meeting minutes', w: 1 },
  { d: '2027-01-08', r: '2027-01-11', n: 'US jobs report, 7 pm', w: 1 },
  { d: '2027-01-12', r: '2027-01-13', n: 'India inflation for December', w: 2 },
  { d: '2027-01-12', r: '2027-01-13', n: 'TCS results', w: 1 },
  { d: '2027-01-13', r: '2027-01-14', n: 'US inflation for December, 7 pm', w: 2 },
  { d: '2027-01-13', r: '2027-01-14', n: 'Infosys results', w: 1 },
  { d: '2027-01-16', r: '2027-01-18', n: 'HDFC Bank results', w: 1 },
  { d: '2027-01-27', r: '2027-01-28', n: 'US Fed decision, after midnight', w: 2 },
  { d: '2027-02-01', r: '2027-02-01', n: 'Union Budget (expected date)', w: 2 },
  { d: '2027-02-05', r: '2027-02-05', n: 'RBI policy', w: 2 },
  { d: '2027-02-05', r: '2027-02-08', n: 'US jobs report, 7 pm', w: 1 },
  { d: '2027-02-11', r: '2027-02-12', n: 'US inflation for January, 7 pm', w: 2 },
  { d: '2027-02-12', r: '2027-02-15', n: 'India inflation for January', w: 2 },
  { d: '2027-03-17', r: '2027-03-18', n: 'US Fed decision, after midnight', w: 2 },
  { d: '2027-04-28', r: '2027-04-29', n: 'US Fed decision, after midnight', w: 2 },
  { d: '2027-06-09', r: '2027-06-10', n: 'US Fed decision, after midnight', w: 2 }
];
/* events whose first reaction falls between now and an expiry */
OD.eventsTo = (from, exp, w) => OD.EVENTS.filter(e => e.w >= (w || 1) && e.r > from && e.r <= exp);

OD.diagnose = function (legs, ctx, r, tw, set) {
  const out = [], add = (sev, t, d) => out.push({ sev, t, d }), lots = legs.reduce((a, l) => Math.max(a, Math.abs(l.q)), 0), ch = ctx.chains[r.h], open = OD.isOpen(r, ctx, lots);
  const cr = r.credit, short = cr > 0, name = OD.nameOf(legs);
  if (open) add('bad', 'The loss is not capped', `The worst replay since 2008 costs ${OD.inrK(-r.worst)}${cr > 0 ? `, ${Math.round(-r.worst / cr)} times what ${set && set.inIt ? 'is left to collect' : 'you collect'}` : ''}. A protective option further out would put a floor under it.`);
  else if (r.same && isFinite(r.maxP) && r.maxP > 0) { const need = -r.maxL / (r.maxP - r.maxL), rr = -r.maxL / r.maxP; if (rr > 4) add('warn', 'Small reward for the risk', `You risk ${inr(-r.maxL)} to make ${inr(r.maxP)}. Full wins must outnumber full losses about ${rr.toFixed(1)} to 1.`); }
  /* realised break-even odds from the scenario distribution */
  if (r.pl) { let w = 0, l = 0, nw = 0, nl = 0; for (const x of r.pl) if (x > 0) { w += x; nw++; } else { l -= x; nl++; } if (nw && nl) { const aw = w / nw, al = l / nl, be = al / (aw + al); r.beOdds = be; if (r.pop < be - .01) add('bad', 'The odds do not cover the payoff', `Average win ${inr(aw)}, average loss ${inr(al)}: you need to win ${(be * 100).toFixed(0)}% of the time and history says ${(r.pop * 100).toFixed(0)}%.`); else if (r.pop > be + .01) add('ok', 'The odds cover the payoff', `You need to win ${(be * 100).toFixed(0)}% of the time; history says ${(r.pop * 100).toFixed(0)}%.`); } }
  const paid = Math.max(Math.abs(cr), 1), drag = (r.entry + r.slip) / (short ? cr : paid);
  if (short && drag > .08) add(drag > .18 ? 'bad' : 'warn', 'Costs eat a big slice', `Charges and slippage take ${inr(r.entry + r.slip)} of the ${inr(cr)} you collect (${(drag * 100).toFixed(0)}%).`);
  /* direction */
  const one = r.greeks.d * ctx.spot * .01, cv = Math.max(1, -r.cvar), neutral = ['Short straddle', 'Short strangle', 'Iron condor', 'Iron fly', 'Long straddle', 'Long strangle', 'Call calendar', 'Put calendar', 'Double calendar', 'Reverse iron fly', 'Reverse iron condor'].includes(name);
  if (neutral && Math.abs(one) > .10 * cv && Math.abs(one) > 400 * lots) add('warn', `It leans ${one > 0 ? 'bullish' : 'bearish'}`, `A neutral structure, but a 1% ${one > 0 ? 'rise' : 'fall'} is worth about ${inr(Math.abs(one))} to you today. The short strikes are not the same distance away in expected moves.`);
  if (short && ch.N > 0 && ch.N <= 2.05) { const v0 = OD.valueAt(legs, ctx, 0, 1, 1), lot = OD.UND[ctx.und].lot(r.h), dn = (OD.valueAt(legs, ctx, 0, .99, 1.08) - v0) * lot, up = (OD.valueAt(legs, ctx, 0, 1.01, .97) - v0) * lot, w = Math.min(dn, up); if (w < -.35 * cr) add('warn', 'Little time left to be wrong', `${ch.N < 1 ? 'Under one session' : Math.round(ch.N) + ' session' + (Math.round(ch.N) > 1 ? 's' : '')} to expiry. A 1% ${w === dn ? 'drop' : 'rise'} right now would cost about ${inr(-w)}.`); }
  if (!short) { const be = r.be.length ? Math.min(...r.be.map(b => Math.abs(b / ch.F - 1))) * 100 : null, em = ch.sd / ch.F * 100; if (r.greeks.th < 0 && legs.some(l => l.q > 0)) add(-r.greeks.th / paid > .15 ? 'warn' : 'info', 'Time works against you', `It loses about ${inr(-r.greeks.th)} a session if nothing moves${be != null ? `. Break-even needs a ${be.toFixed(1)}% move; the market is pricing ${em.toFixed(1)}%` : ''}.`); }
  const ev = OD.eventsTo(ctx.date, r.h, 2); if (ev.length) add('info', `${ev.map(e => e.n).join(' and ')} before expiry`, `Premiums for this expiry already include ${ev.length > 1 ? 'them' : 'it'}. The odds from past moves do not.`);
  if (ch.liq !== 'ok') add(ch.liq === 'dead' ? 'bad' : 'warn', ch.liq === 'dead' ? 'This expiry barely trades' : 'A thinly traded expiry', `About ${inr(ch.oiNear).slice(1)} lots are open near the money. ${ch.liq === 'dead' ? 'The prices shown may be days old, so no grade is given.' : 'Spreads will be wide, so slippage is counted at three times the usual.'}`);
  const thin = legs.filter(l => { const c = ctx.chains[l.e]; return l.t !== 'FUT' && c.traded(l.t, l.k) == null; }); if (thin.length) add('warn', 'A strike barely trades', `${thin.map(l => l.k + ' ' + l.t).join(', ')}: no reliable traded price, so the figure here is a model estimate. Expect a wide spread.`);
  if (set && set.risk) { const bad = open ? -r.cvar : -r.maxL, k = bad / set.risk; if (k > 1.15) add(k > 3 ? 'bad' : 'warn', 'Bigger than your risk limit', `${open ? 'A bad outcome (worst 5%)' : 'Maximum loss'} is ${inr(bad)} against your ${inr(set.risk)} per-trade limit.`); else add('ok', 'Inside your risk limit', `${open ? 'A bad outcome (worst 5%)' : 'Maximum loss'} is ${inr(bad)} against ${inr(set.risk)}.`); }
  if (set && set.capital && r.margin > .6 * set.capital) add('warn', 'Ties up most of your capital', `Needs about ${OD.inrK(r.margin)} of margin out of ${OD.inrK(set.capital)}.`);
  const o = { bad: 0, warn: 1, info: 2, ok: 3 }; return out.sort((a, b) => o[a.sev] - o[b.sev]);
};

/* ---------------------------------------------------------------- improvements */
const keyOf = L => L.map(l => [l.e, l.t, l.k, l.q].join(':')).sort().join('|');
function tidy(L) { const m = {}; for (const l of L) { const k = l.e + l.t + l.k; if (m[k]) { m[k].q += l.q; } else m[k] = { ...l }; } return Object.values(m).filter(l => l.q !== 0).sort((a, b) => a.e < b.e ? -1 : a.e > b.e ? 1 : a.k - b.k || (a.t > b.t ? -1 : 1)); }
OD.tidy = tidy;
OD.diffLegs = function (a, b) { const m = {}; for (const l of b) m[l.e + '|' + l.t + '|' + l.k] = l.q; for (const l of a) { const k = l.e + '|' + l.t + '|' + l.k; m[k] = (m[k] || 0) - l.q; } return Object.entries(m).filter(x => x[1]).map(([k, q]) => { const [e, t, s] = k.split('|'); return { e, t, k: +s, q }; }).sort((x, y) => y.q - x.q); };

OD.improve = function (legs0, ctx, opt) {
  opt = opt || {}; const legs = tidy(legs0), h = OD.horizon(legs), ch = ctx.chains[h], u = OD.UND[ctx.und]; if (!ch || legs.some(l => l.e !== h || l.t === 'FUT')) return { pools: [], note: 'multi' };
  const open = !!opt.open, sc = OD.sc(ctx, h, opt.view), ks = ch.strikes(), st = ch.step, sd = ch.sd, F = ch.F;
  const at = x => ks.reduce((b, k) => Math.abs(k - x) < Math.abs(b - x) ? k : b, ks[0]);
  const ev = L => { const r = OD.evaluate(L.map(l => ({ ...l, px: open ? ctx.chains[l.e].px(l.t, l.k) : ctx.chains[l.e].px(l.t, l.k) })), ctx, { sc: L[0].e === h ? sc : undefined, fromNow: open ? 'hold' : false, view: opt.view }); let sw = 0; if (open) { for (const d of OD.diffLegs(legs, L)) { const p = ctx.chains[d.e].px(d.t, d.k), n = Math.abs(d.q) * u.lot(d.e); sw += OD.orderCost(Math.sign(d.q), p, n, u.exch).total + OD.slip(p) * n * (ctx.chains[d.e].slipK || 1); } r.ev -= sw; r.cvar -= sw; r.worst -= sw; if (isFinite(r.maxL)) r.maxL -= sw; if (isFinite(r.maxP)) r.maxP -= sw; } r.sw = sw; return r; };
  const base = ev(legs), C = [], seen = new Set([keyOf(legs)]), Lq = Math.max(...legs.map(l => Math.abs(l.q)));
  const MOVES = ['shift', 'short', 'long', 'side', 'wider', 'closer', 'roll'], pat = L => ['PE', 'CE'].map(t => t + L.filter(l => l.t === t).sort((a, b) => a.k - b.k).map(l => l.q).join(',')).join('|'); const push = (why, L) => { L = tidy(L); if (!L.length || L.length > 6) return; if (MOVES.includes(why) && pat(L) !== pat(legs)) return; const k = keyOf(L); if (seen.has(k)) return; if (L.some(l => ctx.chains[l.e].traded(l.t, l.k) == null)) return; seen.add(k); C.push({ why, legs: L.map(l => ({ ...l, px: ctx.chains[l.e].px(l.t, l.k) })) }); };
  const net = t => legs.filter(l => l.t === t).reduce((a, l) => a + l.q, 0), sC = legs.filter(l => l.t === 'CE' && l.q < 0).sort((a, b) => b.k - a.k)[0], sP = legs.filter(l => l.t === 'PE' && l.q < 0).sort((a, b) => a.k - b.k)[0], nkC = net('CE') < 0 ? -net('CE') : 0, nkP = net('PE') < 0 ? -net('PE') : 0;
  const longOnly = legs.every(l => l.q > 0), W = [.3, .45, .6, .8, 1, 1.3, 1.7, 2.2];
  /* wings on uncovered shorts */
  for (const w of W) { const c = sC && at(sC.k + w * sd), p = sP && at(sP.k - w * sd), a = []; if (nkC && c > sC.k) a.push({ t: 'CE', k: c, q: nkC, e: h }); if (nkP && p < sP.k) a.push({ t: 'PE', k: p, q: nkP, e: h }); if (a.length) push('wing', legs.concat(a)); if (a.length === 2) { push('wing', legs.concat(a[0])); push('wing', legs.concat(a[1])); } }
  /* move shorts and longs */
  const move = (f, d) => legs.map(l => f(l) ? { ...l, k: at(l.k + d) } : l);
  for (const s of [-4, -3, -2, -1, 1, 2, 3, 4]) { const d = s * Math.max(st, Math.round(.2 * sd / st) * st); push('shift', move(() => true, d)); push('short', move(l => l.q < 0, d)); push('short', move(l => l.q < 0 && l.t === 'CE', d)); push('short', move(l => l.q < 0 && l.t === 'PE', d)); push('long', move(l => l.q > 0 && l.t === 'CE', d)); push('long', move(l => l.q > 0 && l.t === 'PE', d)); push('side', move(l => l.t === 'CE', d)); push('side', move(l => l.t === 'PE', d)); if (s > 0) { push('wider', legs.map(l => ({ ...l, k: at(l.k + (l.t === 'CE' ? d : -d)) }))); } else push('closer', legs.map(l => ({ ...l, k: at(l.k + (l.t === 'CE' ? d : -d)) }))); }
  /* add or drop a side */
  const cs = legs.filter(l => l.t === 'CE'), ps = legs.filter(l => l.t === 'PE'); if (cs.length && ps.length) { push('drop', cs); push('drop', ps); }
  if (cs.length === 2 && !ps.length || ps.length === 2 && !cs.length) { for (const z of [.6, .8, 1, 1.25, 1.5]) for (const w of [.5, .8, 1]) { const q = Lq, isC = cs.length > 0; if (legs.some(l => l.q < 0) && base.credit > 0) push('other', legs.concat(isC ? [{ t: 'PE', k: at(F - z * sd), q: -q, e: h }, { t: 'PE', k: at(F - (z + w) * sd), q, e: h }] : [{ t: 'CE', k: at(F + z * sd), q: -q, e: h }, { t: 'CE', k: at(F + (z + w) * sd), q, e: h }])); } }
  /* cheapen long premium */
  if (longOnly || base.credit < 0) for (const l of legs.filter(l => l.q > 0)) for (const w of W) { const k = at(l.k + (l.t === 'CE' ? w : -w) * sd); push('finance', legs.concat({ t: l.t, k, q: -l.q, e: h })); }
  if (longOnly && cs.length && ps.length) for (const w of W) push('finance', legs.concat({ t: 'CE', k: at(cs[0].k + w * sd), q: -cs[0].q, e: h }, { t: 'PE', k: at(ps[0].k - w * sd), q: -ps[0].q, e: h }));
  /* same shape, next expiry */
  const nx = Object.keys(ctx.chains).filter(e => e > h && ctx.chains[e]).sort()[0]; if (nx) { const c2 = ctx.chains[nx], a2 = c2.strikes(); push('roll', legs.map(l => { const x = c2.F * Math.exp(Math.log(l.k / F) / (ch.atm * Math.sqrt(ch.T)) * c2.atm * Math.sqrt(c2.T)); return { ...l, e: nx, k: a2.reduce((b, k) => Math.abs(k - x) < Math.abs(b - x) ? k : b, a2[0]) }; })); }
  const R = C.map(c => { try { return { ...c, r: ev(c.legs) }; } catch (e) { return null; } }).filter(x => x && isFinite(x.r.ev));
  const openRisk = r => OD.isOpen(r, ctx, Lq), bO = openRisk(base), eff = r => r.ev / Math.max(300, -r.cvar), pools = [];
  /* keep the trader's idea: a directional trade stays pointed the same way, a neutral one stays neutral */
  const lean = r => r.greeks.d * ctx.spot * .01, dirOK = x => { const a0 = lean(base), b0 = lean(x.r), big = Math.abs(a0) > .12 * Math.max(1, -base.cvar); return big ? a0 * b0 > 0 && Math.abs(b0) > .25 * Math.min(Math.abs(a0), .5 * Math.max(1, -x.r.cvar)) : Math.abs(b0) <= Math.max(1.5 * Math.abs(a0), .14 * Math.max(1, -x.r.cvar)); };
  const take = (goal, title, list, score) => { const c = list.sort((a, b) => score(b) - score(a)).slice(0, goal === 'roll' ? 1 : 3); if (c.length) pools.push({ goal, title, c }); };
  const near = R.filter(x => x.why !== 'roll' && x.why !== 'drop' && x.why !== 'other');
  const over = opt.limit && (bO || -base.maxL > opt.limit * 1.05); if (over) take('fit', 'Fit your ' + inr(opt.limit) + ' limit', near.filter(x => !openRisk(x.r) && -x.r.maxL <= opt.limit && dirOK(x)), x => eff(x.r) + .02 * x.r.pop);
  if (bO) take('cap', 'Put a floor under the loss', near.filter(x => !openRisk(x.r) && dirOK(x)), x => x.r.ev - base.ev + .06 * (x.r.cvar - base.cvar));
  take('paid', 'Get paid better for the same idea', near.filter(x => dirOK(x) && x.r.cvar >= base.cvar * 1.25 && eff(x.r) > eff(base) + .004 && (bO || !openRisk(x.r))), x => eff(x.r));
  take('odds', 'Raise the chance of a profit', near.filter(x => dirOK(x) && x.r.pop > base.pop + .04 && x.r.ev >= base.ev - .02 * Math.abs(base.cvar) && (bO || !openRisk(x.r))), x => x.r.pop + 2 * eff(x.r));
  if (base.margin > 30000) take('margin', 'Free up margin', near.filter(x => dirOK(x) && x.r.margin < .72 * base.margin && x.r.ev > base.ev - .03 * Math.abs(base.cvar) && (bO || !openRisk(x.r))), x => x.r.ev / x.r.margin * 1e4 - x.r.margin / 1e6);
  if (base.credit < 0) take('cheap', 'Cut what you pay', near.filter(x => dirOK(x) && -x.r.credit < .75 * -base.credit && x.r.credit < 0 && !openRisk(x.r)), x => eff(x.r));
  const one = r => Math.abs(r.greeks.d) * ctx.spot * .01; if (cs.length && ps.length && one(base) > .08 * Math.max(1, -base.cvar)) take('tilt', 'Take out the accidental lean', near.filter(x => one(x.r) < .4 * one(base) && (bO || !openRisk(x.r))), x => eff(x.r));
  take('other', 'Collect from the other side too', R.filter(x => x.why === 'other' && x.r.ev > base.ev && !openRisk(x.r)), x => eff(x.r));
  take('drop', 'Keep only the better side', R.filter(x => x.why === 'drop' && eff(x.r) > eff(base) + .004 && (bO || !openRisk(x.r))), x => eff(x.r));
  take('roll', 'Same shape, next expiry', R.filter(x => x.why === 'roll'), x => 1);
  return { base, pools, tested: R.length, sc };
};

if (typeof module !== 'undefined') module.exports = OD;
})(typeof window !== 'undefined' ? window : globalThis);
