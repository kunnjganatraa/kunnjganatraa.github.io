/* Options desk: market state, grading, trade parsing, choosing between improvements. No page code here. Needs engine.js and doctor.js. */
(function (root) {
'use strict';
const OD = root.OD || (typeof require !== 'undefined' ? require('./doctor.js') : null);
const gcd = (a, b) => b ? gcd(b, a % b) : a;
OD.setLots = legs => legs.reduce((g, l) => gcd(g, Math.abs(l.q)), 0) || 1;

/* Likely edge, from a walk-forward fit on 78,015 simulated weekly entries, 2022 to 2026:
   realised profit = 0.35 x modelled edge + 0.25 x look-alike history at this VIX.
   Grade cut-off: 0.012 of one expected move, about the best sixth of all entries. */
OD.W = { model: .35, hist: .25, cut: .012 };
OD.grade = function (r, zone, ctx, legs) {
  /* look-alikes were priced in their own time, so they can average more than this trade could ever make or lose: hold them to what is possible today */
  if (zone != null) zone = Math.max(isFinite(r.maxL) ? r.maxL : -Infinity, Math.min(isFinite(r.maxP) ? r.maxP : Infinity, zone));
  const ch = ctx.chains[r.h], n = OD.setLots(legs), unit = ch.sd * OD.UND[ctx.und].lot(r.h) * n, likely = OD.W.model * r.ev + OD.W.hist * (zone == null ? 0 : zone), q = likely / unit;
  return { likely, q, zone: zone == null ? null : zone, live: r.ev > 0, hist: zone == null ? null : zone > 0, g: ch.liq === 'dead' ? 'none' : q >= OD.W.cut ? 'fav' : q > 0 ? 'thin' : 'against', nohist: zone == null };
};

/* room for error: how much bigger (or smaller) index moves could run than history before today's price edge is gone.
   Returns {pct, bigger, edge}: with an edge, the change that removes it; without one, the change needed to break even. */
OD.room = function (legs, ctx, open) {
  const h = OD.horizon(legs), ev = m => OD.evaluate(legs, ctx, { sc: OD.sc(ctx, h, { volMult: m }), fromNow: open ? 'hold' : false }).ev, pos = ev(1) > 0; let best = null;
  for (const dir of [1, -1]) { let a = 1; for (let i = 1; i <= 10; i++) { const b = 1 + dir * i * .04; if ((ev(b) > 0) !== pos) { let lo = a, hi = b; for (let z = 0; z < 7; z++) { const m = (lo + hi) / 2; if ((ev(m) > 0) === pos) lo = m; else hi = m; } const d = Math.abs((lo + hi) / 2 - 1); if (!best || d < best.pct) best = { pct: d, bigger: dir > 0, edge: pos }; break; } a = b; } }
  return best || { pct: .4, bigger: null, edge: pos };
};

/* how a scoreboard strategy did when VIX was near a level; no level means all markets */
OD.nearVix = function (row, vix) { if (!vix) return { avg: row.avg, win: row.win, n: row.n, h: row.h }; let n = 0, s = 0, w = 0, h = 0; for (const [bn, bv, hn, net, win] of row.b) { const k = Math.exp(-.5 * (Math.log(bv / vix) / .16) ** 2); n += k * bn; s += k * net; h += k * hn; w += k * win; } return { avg: s / n, win: w / n, n: Math.round(n), h: h / n }; };

/* Luck, judged against fairly priced options. Every past day's option prices imply a spread of outcomes; drawing expiries from those spreads gives a
   market where nobody has an edge. row.q holds -100 log10 of the chance that such a market does as well as the record did, at each VIX level in facts.levels. */
const lvl = (L, q, vix) => { if (!vix) return q[0]; const v = Math.min(L[L.length - 1], Math.max(L[1], vix)); for (let i = 1; i + 1 < L.length; i++) if (v <= L[i + 1]) { const a = q[i], b = q[i + 1], t = (v - L[i]) / (L[i + 1] - L[i]); return a == null ? b : b == null ? a : a + (b - a) * t; } return q[q.length - 1]; };
OD.luckOf = (facts, row, vix) => { const x = row.q && lvl(facts.levels, row.q, vix); return x == null ? null : Math.pow(10, -x / 100); };
OD.luckBar = (facts, key, vix) => { const B = facts.luck[key].bars, at = j => Math.pow(10, -lvl(facts.levels, facts.levels.map(l => { const r = B.find(x => x[0] === l); return r ? r[j] : null; }), vix) / 100); return { n: facts.luck[key].n, typical: at(1), ten: at(2), twenty: at(3) }; };

/* the same test for any run of trades held to expiry: how often would fairly priced options have done this well? */
const NQ = (() => { const n = 4096, a = new Float32Array(n), c = [2.515517, .802853, .010328, 1.432788, .189269, .001308]; for (let i = 0; i < n; i++) { const u = (i + .5) / n, p = u < .5 ? u : 1 - u, t = Math.sqrt(-2 * Math.log(p)), z = t - (c[0] + c[1] * t + c[2] * t * t) / (1 + c[3] * t + c[4] * t * t + c[5] * t * t * t); a[i] = u < .5 ? -z : z; } return a; })();
const cdf = x => { const t = 1 / (1 + .2316419 * Math.abs(x)), p = .3989423 * Math.exp(-x * x / 2) * t * (.3193815 + t * (-.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
OD.fairLuck = async function (db, tr, o) {
  o = o || {}; const B = o.n || 2000, rec = new Map(db.r.map(r => [r.e, r])), T = tr.map(t => ({ t, r: rec.get(t.e) })).filter(x => x.r && x.t.legs.every(l => !l.x)); if (T.length < 5 || T.length < tr.length) return null;
  let x0 = 0x9E3779B9 | 0, x1 = 0x243F6A88 | 0, x2 = 0xB7E15162 | 0, x3 = 7; const u32 = () => { const t = (((x0 + x1) | 0) + x3) | 0; x3 = (x3 + 1) | 0; x0 = x1 ^ (x1 >>> 9); x1 = (x2 + (x2 << 3)) | 0; x2 = (x2 << 21) | (x2 >>> 11); x2 = (x2 + t) | 0; return t >>> 0; }, nr = () => NQ[u32() >>> 20]; for (let i = 0; i < 20; i++) u32();
  T.sort((a, b) => a.r.i - b.r.i); const live = new Set(); for (const x of T) for (let i = x.t.i + 1; i <= x.r.i; i++) live.add(i);
  const cum = new Map(), days = [...live].sort((a, b) => a - b); let run = new Float32Array(B), cnt = 0, beat = 0; const seen = new Map(), tot = new Float64Array(B), v = new Float64Array(B), out = new Float32Array(B); let at = 0, last = performance.now();
  /* running sum of one shock a session, so overlapping trades share the same days */
  const base = new Map(); let j = 0; const need = new Set(T.flatMap(x => [x.t.i, x.r.i])); let cur = new Float32Array(B); if (need.has(days[0] - 1)) cum.set(days[0] - 1, cur.slice());
  for (const d of days) { for (let k = 0; k < B; k++) cur[k] += nr(); if (need.has(d)) cum.set(d, cur.slice()); if (o.tick && performance.now() - last > 24) { await o.tick(); last = performance.now(); } }
  for (const x of T) if (!cum.has(x.t.i)) { /* entry day not itself inside a window: same running sum as the last live day before it */ let d = x.t.i; while (d > days[0] && !live.has(d)) d--; cum.set(x.t.i, cum.get(d) || new Float32Array(B)); }
  let obs = 0; for (const { t, r } of T) {
    const N = r.i - t.i, ch = db.chain(r, N) || db.chain(r, Math.max(1, N)); if (!ch) return null; const a = cum.get(t.i), c = cum.get(r.i), G = 140, sd = ch.sd / ch.F, lo = ch.F * Math.exp(-8 * sd), hi = ch.F * Math.exp(6 * sd), C = new Float64Array(G + 1), h = ch.F * 3e-4; let p = 0; for (let i = 0; i <= G; i++) { const K = lo + (hi - lo) * i / G; p = Math.min(1, Math.max(p, 1 + (ch.model('CE', K + h) - ch.model('CE', K - h)) / (2 * h))); C[i] = p; }
    /* invert once onto an even grid of chances, then draw */
    const Q = 1024, inv = new Float64Array(Q + 1); let g = 0; for (let i = 0; i <= Q; i++) { const u = C[0] + (C[G] - C[0]) * i / Q; while (g < G - 1 && C[g + 1] < u) g++; inv[i] = lo + (hi - lo) * (g + (C[g + 1] > C[g] ? Math.min(1, Math.max(0, (u - C[g]) / (C[g + 1] - C[g]))) : .5)) / G; }
    const q = 1 / Math.sqrt(N); for (let k = 0; k < B; k++) { const u = cdf((c[k] - a[k]) * q) * Q, i = Math.min(Q - 1, u | 0); out[k] = inv[i] + (inv[i + 1] - inv[i]) * (u - i); }
    const f = Math.abs(t.credit) > 0 ? t.credit / -t.legs.reduce((s, l) => s + l.q * l.px, 0) : 1, un = isFinite(f) && f > 0 ? f : 65; v.fill(0); let mu = 0;
    for (const l of t.legs) { const K = l.k, ce = l.t === 'CE'; let e = 0; for (let k = 0; k < B; k++) { const y = ce ? out[k] - K : K - out[k]; if (y > 0) e += y; } e /= B; const w = l.q * un * (e > 0 ? Math.min(2.5, Math.max(.4, l.px / e)) : 1); for (let k = 0; k < B; k++) { const y = ce ? out[k] - K : K - out[k]; if (y > 0) v[k] += w * y; } }
    for (let k = 0; k < B; k++) mu += v[k]; mu /= B; for (let k = 0; k < B; k++) tot[k] += v[k] - mu; obs += t.net; if (o.tick && performance.now() - last > 24) { await o.tick(); last = performance.now(); }
  }
  for (let k = 0; k < B; k++) if (tot[k] >= obs) beat++; const s = tot.slice().sort(), n = T.length; return { p: (beat + 1) / (B + 1), below: 1 - beat / B, lo: s[Math.floor(.05 * B)] / n, hi: s[Math.floor(.95 * B)] / n, obs: obs / n, n };
};

/* a run of trades on a fixed sum of capital, same number of lots throughout, nothing reinvested */
OD.onCapital = function (tr, cap, lots) {
  const d0 = new Date(tr[0].d || tr[0].e), d1 = new Date(tr[tr.length - 1].e), yrs = Math.max(.25, (d1 - d0) / 31557600000), M = {}; let eq = 0, pk = 0, dd = 0, low = 0;
  for (const t of tr) { eq += t.net * lots; pk = Math.max(pk, eq); dd = Math.min(dd, eq - pk); low = Math.min(low, eq); const m = t.e.slice(0, 7); M[m] = (M[m] || 0) + t.net * lots; }
  const span = []; for (let y = +tr[0].e.slice(0, 4), m = +tr[0].e.slice(5, 7); `${y}-${String(m).padStart(2, '0')}` <= tr[tr.length - 1].e.slice(0, 7); m === 12 ? (y++, m = 1) : m++) span.push(M[`${y}-${String(m).padStart(2, '0')}`] || 0);
  const srt = span.slice().sort((a, b) => a - b); return { yrs, total: eq, end: cap + eq, year: eq / yrs, yearPct: eq / yrs / cap, dd, ddPct: dd / cap, low: cap + low, month: OD.mean(span), median: OD.median(span), worstMonth: srt[0], bestMonth: srt[srt.length - 1], up: Object.values(M).filter(v => v > 0).length / Object.keys(M).length, months: Object.keys(M).length };
};
/* lots allowed by the risk limit and by margin (at most 60% of capital tied up in one trade) */
OD.lotsFor = function (r, legs, ctx, cfg) { const f = OD.fitLots(r, legs, ctx, cfg.risk), m = r.margin / f.n; return { ...f, margin: m, byMargin: Math.floor(.6 * cfg.capital / Math.max(1, m)), max: Math.min(f.fit, Math.floor(.6 * cfg.capital / Math.max(1, m))) }; };

/* ---------------------------------------------------------------- market state from raw chain records */
OD.BNVOL = 1.21; /* Bank Nifty option volatility relative to Nifty's, late 2026 */
OD.buildCtx = function (und, recs, H) {
  const mine = recs.filter(r => r.und === und); if (!mine.length) return null;
  const key = r => r.at.date + String(r.at.min).padStart(4, '0'), last = mine.reduce((a, b) => key(b) > key(a) ? b : a), chains = {}, stale = [];
  for (const r of mine) { if (r.at.date !== last.at.date || Math.abs(r.at.min - last.at.min) > 45) { stale.push(r.exp); continue; } if (OD.sessionsLeft(r.exp, r.at) <= 0) continue; const c = OD.liveChain(und, r.exp, r.spot, r.rows, r.at, r.vix); if (c) chains[r.exp] = c; }
  if (!Object.keys(chains).length) return null;
  return { und, chains, stale, H, vix: last.vix, vixEq: und === 'BANKNIFTY' ? last.vix * OD.BNVOL : last.vix, spot: last.spot, psr: OD.psr(H), date: last.at.date, at: last.at, src: last.src };
};
OD.histDb = und => und === 'BANKNIFTY' ? 'BANKNIFTY' : 'NIFTY';

/* share of past outcomes above a level, and the share today's option prices imply */
OD.odds = function (ctx, exp, K, sc) {
  const c = ctx.chains[exp]; sc = sc || OD.sc(ctx, exp); let n = 0; for (const m of sc.m) if (c.F * m > K) n++;
  const h = c.F * .0005; return { hist: n / sc.M, priced: Math.min(1, Math.max(0, (c.model('CE', K - h) - c.model('CE', K + h)) / (2 * h))) };
};
/* furthest reach up and down before expiry, scaled to today's VIX, for touch odds */
OD.reach = function (H, N, vix) {
  const n = Math.max(1, Math.round(N)), sc = Math.sqrt(Math.max(N, .02) / n) * vix / 100, M = H.n - n, up = new Float64Array(M), dn = new Float64Array(M);
  for (let i = 0; i < M; i++) { let a = 0, b = 0; const f = sc / (H.v[i] / 100); for (let j = 1; j <= n; j++) { a = Math.max(a, Math.log(H.h[i + j]) - H.lc[i]); b = Math.min(b, Math.log(H.l[i + j]) - H.lc[i]); } up[i] = Math.exp(a * f); dn[i] = Math.exp(b * f); }
  return { M, up, dn };
};
OD.touch = (rc, F, K) => { let n = 0; if (K >= F) { for (const x of rc.up) if (F * x >= K) n++; } else for (const x of rc.dn) if (F * x <= K) n++; return n / rc.M; };

/* where today's premium sits against the 2020 to 2026 record for the same time to expiry, 0 to 100 */
OD.premRank = function (facts, und, ch, vix) {
  const T = facts.prem[OD.histDb(und)], Ns = Object.keys(T).map(Number), n = Ns.reduce((a, b) => Math.abs(b - ch.N) < Math.abs(a - ch.N) ? b : a), q = T[n], f = ch.atm * 100 / vix;
  if (f <= q[0]) return { f, pct: 4, typical: q[9] }; if (f >= q[18]) return { f, pct: 97, typical: q[9] };
  return { f, pct: Math.round(OD.interp(f, q, q.map((_, i) => (i + 1) * 5))), typical: q[9] };
};
OD.rank = (a, x) => a.filter(v => v <= x).length / a.length * 100;

/* the past stretches that would hurt this position most, no two overlapping */
OD.worstReplays = function (r, H, k) {
  const sc = r.sc, ix = Array.from(sc.idx.keys()).sort((a, b) => r.pl[a] - r.pl[b]), out = [];
  for (const i of ix) { if (out.some(o => Math.abs(o.i - i) < Math.max(5, sc.n0))) continue; out.push({ i, from: H.d[i], to: H.d[i + sc.n0], pl: r.pl[i], now: sc.m[i] - 1, then: H.c[i + sc.n0] / H.c[i] - 1 }); if (out.length >= (k || 5)) break; }
  return out;
};

/* what a position earns at a spread of index moves: today, half-way, at expiry */
OD.stress = function (legs, ctx, moves) {
  const h = OD.horizon(legs), N = ctx.chains[h].N, u = OD.UND[ctx.und], v = (p, m, vr) => legs.reduce((a, l) => a + u.lot(l.e) * (OD.valueIx([l], ctx, p, ctx.spot * m, vr) - l.q * l.px), 0);
  return moves.map(m => { const vr = Math.exp(-3.2 * m); return { m, now: v(0, 1 + m, vr), mid: v(N / 2, 1 + m, vr), exp: v(N, 1 + m, 1) }; });
};

/* ---------------------------------------------------------------- choose the best improvement per goal using both checks */
OD.refine = async function (im, legs0, ctx, db, tick, open) {
  const legs = OD.tidy(legs0), used = new Set(), key = L => L.map(l => [l.e, l.t, l.k, l.q].join(':')).sort().join('|'), cost = open ? (im.base.entry + im.base.slip) : 0;
  const look = L => { const t = db ? OD.twin(L, ctx, db) : null; return t; };
  const t0 = look(legs), base = { legs, r: im.base, tw: t0, gr: OD.grade(im.base, t0 ? t0.zone + cost : null, ctx, legs) }, out = [];
  for (const p of im.pools) {
    const c = []; for (const x of p.c) { if (used.has(key(x.legs))) continue; if (tick) await tick(); const t = look(x.legs); c.push({ ...x, tw: t, gr: OD.grade(x.r, t ? t.zone + (open ? cost : 0) : null, ctx, x.legs) }); }
    if (!c.length) continue; const sc = x => x.gr.likely / Math.max(500, -x.r.cvar) + (p.goal === 'odds' ? .25 * x.r.pop : 0) + (p.goal === 'margin' ? -x.r.margin / 5e6 : 0); c.sort((a, b) => sc(b) - sc(a));
    const x = c[0]; used.add(key(x.legs)); out.push({ goal: p.goal, title: p.title, legs: x.legs, r: x.r, tw: x.tw, gr: x.gr, changes: OD.diffLegs(legs, x.legs), better: x.gr.q > base.gr.q });
  }
  /* drop swaps that are neither better nor safer */
  const safer = x => x.r.cvar > .85 * im.base.cvar || x.goal === 'fit' || x.goal === 'cap'; for (let i = out.length - 1; i >= 0; i--) if (!out[i].better && (out[i].goal === 'roll' || !safer(out[i]))) out.splice(i, 1);
  out.sort((a, b) => ((b.goal === 'fit') - (a.goal === 'fit')) || (b.better - a.better) || (b.gr.likely / Math.max(500, -b.r.cvar) - a.gr.likely / Math.max(500, -a.r.cvar)));
  return { base, list: out, tested: im.tested };
};

/* lots that keep the bad case inside a rupee limit */
OD.fitLots = function (r, legs, ctx, limit) { const n = OD.setLots(legs), lots = Math.max(...legs.map(l => Math.abs(l.q))), bad = OD.isOpen(r, ctx, lots) ? -r.cvar : -r.maxL, per = bad / n; return { n, per, bad, open: OD.isOpen(r, ctx, lots), fit: Math.floor(limit / Math.max(1, per)) }; };

/* ---------------------------------------------------------------- read a trade typed in words or pasted as contract names */
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
OD.contract = function (s) {
  const m = /^(BANKNIFTY|NIFTY|SENSEX)(\d{2})(?:([A-Z]{3})|([\dOND])(\d{2}))(\d{4,6})(CE|PE)$/.exec(String(s).toUpperCase().replace(/[\s-]/g, '')); if (!m) return null;
  const y = 2000 + +m[2]; let e; if (m[3]) { const mo = MON.indexOf(m[3]); if (mo < 0) return null; const all = OD.expiries(m[1], `${y}-${String(mo + 1).padStart(2, '0')}-01`, 6).filter(x => +x.e.slice(5, 7) === mo + 1); e = (all.filter(x => x.monthly).pop() || all.pop() || {}).e; }
  else { const mo = 'OND'.includes(m[4]) ? 10 + 'OND'.indexOf(m[4]) : +m[4]; e = `${y}-${String(mo).padStart(2, '0')}-${m[5]}`; }
  return e ? { und: m[1], e, k: +m[6], t: m[7] } : null;
};
OD.parseTrade = function (text, und, from) {
  let s = ' ' + String(text).toUpperCase().replace(/₹|RS\.?|INR/g, ' ').replace(/(\d),(?=\d{2,3}\b)/g, '$1').replace(/\n/g, ' ; ') + ' ', u = und; const legs = [];
  const side = w => /^(S|SELL|SOLD|SHORT|WRITE|WROTE|-)/.test(w) ? -1 : 1;
  /* contract names first, one per line or run together: read the words and numbers around each */
  const CN = /(?:BANKNIFTY|NIFTY|SENSEX)\d{2}(?:[A-Z]{3}|[\dOND]\d{2})\d{4,6}(?:CE|PE)/g;
  for (const line of s.split(';')) {
    const hits = [...line.matchAll(CN)]; hits.forEach((h, i) => {
      const k = OD.contract(h[0]); if (!k) return; const before = line.slice(i ? hits[i - 1].index + hits[i - 1][0].length : 0, h.index), after = line.slice(h.index + h[0].length, i + 1 < hits.length ? hits[i + 1].index : undefined), near = hits.length > 1 ? before : before + ' ' + after; u = k.und;
      const lot = OD.UND[u].lot(k.e), nums = [...((hits.length > 1 && i + 1 < hits.length ? '' : '') + before + ' ' + after).matchAll(/([+-]?)\s*(\d+(?:\.\d+)?)/g)].map(m => ({ s: m[1], v: +m[2], d: m[2].includes('.') })), w = /\b(SELL|SOLD|SHORT|WROTE|S)\b/.test(near) ? -1 : /\b(BUY|BOUGHT|LONG|B)\b/.test(near) ? 1 : 0;
      const qi = nums.findIndex(n => !n.d && n.v >= lot && n.v % lot === 0), q = qi >= 0 ? nums.splice(qi, 1)[0] : (() => { const j = nums.findIndex(n => n.s && !n.d && n.v < 100); return j >= 0 ? nums.splice(j, 1)[0] : null; })(), p = nums.find(n => n.d) || nums[0];
      legs.push({ t: k.t, k: k.k, e: k.e, n: q ? q.v : 1, q: w || (q && q.s === '-' ? -1 : 1), px: p ? p.v : null });
    });
  }
  if (!legs.length) {
    const um = /\b(BANK ?NIFTY|BNF|SENSEX|NIFTY)\b/.exec(s); if (um) u = /BANK|BNF/.test(um[1]) ? 'BANKNIFTY' : um[1] === 'SENSEX' ? 'SENSEX' : 'NIFTY';
    const list = OD.expiries(u, from, 14), marks = [], near = w => list.reduce((x, y) => Math.abs(new Date(y.e) - new Date(w)) < Math.abs(new Date(x.e) - new Date(w)) ? y : x).e;
    /* every date in the text becomes a numbered marker, so each leg can take the one beside it */
    s = s.replace(/\b(\d{1,2})(?:ST|ND|RD|TH)?[\s-]*(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]{0,6}(?:[\s'-]*(?:20)?(2[5-9])(?!\d))?(?![A-Z\d])/g, (x, dd, mn, yy) => { const mo = String(MON.indexOf(mn) + 1).padStart(2, '0'); let y = yy ? 2000 + +yy : +from.slice(0, 4); if (!yy && `${y}-${mo}-31` < from) y++; marks.push(near(`${y}-${mo}-${dd.padStart(2, '0')}`)); return ` #${marks.length - 1}# `; });
    let exp = marks[0] || null; if (!exp && /\bMONTHLY\b/.test(s)) exp = (list.find(x => x.monthly) || {}).e; else if (!exp && /\bNEXT (WEEK|EXPIRY)\b/.test(s) && list[1]) exp = list[1].e;
    /* named shapes */
    const bare = s.replace(/#\d+#/g, ' '), sd = /\b(SELL|SOLD|SELLING|SHORT|WRITE|WROTE|S)\b/.test(s) ? -1 : 1, lots = +(/(\d{1,4})\s*(LOTS?|X|QTY)/.exec(bare) || [])[1] || 1, ks = (bare.match(/\b\d{5,6}\b/g) || []).map(Number), up = ks.slice().sort((x, y) => x - y), add = (t, kk, q) => legs.push({ t, k: kk, e: exp, px: null, n: lots, q });
    if (/STRADDLE/.test(s) && ks.length === 1) { add('PE', ks[0], sd); add('CE', ks[0], sd); }
    else if (/STRANGLE/.test(s) && ks.length === 2) { add('PE', up[0], sd); add('CE', up[1], sd); }
    else if (/CONDOR/.test(s) && ks.length === 4) up.forEach((kk, i) => add(i < 2 ? 'PE' : 'CE', kk, i === 0 || i === 3 ? 1 : -1));
    else if (/IRON (BUTTER)?FLY/.test(s) && ks.length === 3) { add('PE', up[0], 1); add('PE', up[1], -1); add('CE', up[1], -1); add('CE', up[2], 1); }
    else if (ks.length === 2 && /SPREAD/.test(s) && /(BULL|BEAR) (PUT|CALL)|(PUT|CALL) CREDIT|(PUT|CALL) DEBIT/.test(s)) { const call = /CALL/.test(s), buyLow = /BULL|CALL DEBIT|PUT CREDIT/.test(s); add(call ? 'CE' : 'PE', up[0], buyLow ? 1 : -1); add(call ? 'CE' : 'PE', up[1], buyLow ? -1 : 1); }
    let last = null, m, mk = null; const re = /#(\d+)#|(BUY|BOUGHT|BUYING|LONG|SELL|SOLD|SELLING|SHORT|WRITE|WROTE|\bB\b|\bS\b|[+-](?=\s*\d))?\s*(?:A|THE|OF)?\s*(?:(\d{1,4})\s*(LOTS?|X|QTY)?\s*(?:OF)?\s*)?(?:BANK ?NIFTY|NIFTY|SENSEX)?\s*(?:#(\d+)#)?\s*\b(\d{4,6})\s*(CE|PE|CALLS?|PUTS?|C|P)\b\s*(?:#(\d+)#\s*)?(?:(\d{1,5})\s*(?:LOTS?|QTY)\s*)?(?:(?:@|AT|FOR|AVG\.?)\s*(\d+(?:\.\d+)?)|(\d+\.\d+)|(\d{1,5})(?=\s*(?:[,;]|$|BUY|SELL|SOLD|BOUGHT|AND\b)))?/g;
    if (!legs.length) while ((m = re.exec(s))) {
      if (m[1] != null && m[6] == null) { mk = marks[+m[1]]; const l = legs[legs.length - 1]; if (l && !l.dated && /^\s*(,|;|$)/.test(s.slice(re.lastIndex))) { l.e = mk; l.dated = 1; } continue; }
      if (m[2]) last = side(m[2]); if (last == null) continue; const own = m[5] != null ? m[5] : m[8]; if (own != null) mk = marks[+own]; const p = m[10] || m[11] || m[12];
      legs.push({ t: m[7][0] === 'C' ? 'CE' : 'PE', k: +m[6], n: +(m[3] || m[9] || 1), q: last, px: p ? +p : null, e: mk || exp, dated: own != null ? 1 : 0 });
    }
  }
  if (!legs.length) return null; const next = OD.expiries(u, from, 1)[0].e;
  for (const l of legs) { l.e = l.e || next; const lot = OD.UND[u].lot(l.e); if (l.n >= lot && l.n % lot === 0) l.n /= lot; l.q *= l.n; delete l.n; delete l.units; delete l.dated; }
  return { und: u, legs };
};

/* ---------------------------------------------------------------- journal arithmetic */
/* change an open trade: book the legs that were closed, average the ones that grew */
OD.adjust = function (was, now, price, und) {
  const u = OD.UND[und], id = l => l.e + l.t + l.k, old = {}, out = []; let real = 0; for (const l of was) old[id(l)] = l;
  const book = (l, n) => { const x = n * u.lot(l.e), p = price(l); real += Math.sign(l.q) * x * (p - l.px) - OD.orderCost(Math.sign(l.q), l.px, x, u.exch).total - OD.orderCost(-Math.sign(l.q), p, x, u.exch).total; };
  for (const l of now) { const o = old[id(l)]; if (!o) { out.push({ ...l }); continue; } delete old[id(l)]; if (Math.sign(o.q) !== Math.sign(l.q)) { book(o, Math.abs(o.q)); out.push({ ...l }); continue; } const a = Math.abs(o.q), b = Math.abs(l.q); if (b < a) book(o, a - b); out.push({ ...l, px: b > a ? (o.px * a + price(l) * (b - a)) / b : o.px }); }
  for (const k in old) book(old[k], Math.abs(old[k].q)); return { real, legs: out };
};
OD.closedPnl = function (t) { /* t.legs with px and xp (exit price); t.settled when it ran to expiry */
  const u = OD.UND[t.und]; let g = 0, c = 0; for (const l of t.legs) { const n = Math.abs(l.q) * u.lot(l.e); g += l.q * u.lot(l.e) * (l.xp - l.px); c += OD.orderCost(Math.sign(l.q), l.px, n, u.exch).total; if (t.settled) { if (l.xp > 0) c += OD.CFG.brokerage * (1 + OD.RATES.gst) + (l.q > 0 ? l.xp * n * OD.RATES.sttExercise : 0); } else c += OD.orderCost(-Math.sign(l.q), l.xp, n, u.exch).total; }
  return { gross: g, cost: c, net: g - c };
};
if (typeof module !== 'undefined') module.exports = OD;
})(typeof window !== 'undefined' ? window : globalThis);
