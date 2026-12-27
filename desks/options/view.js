/* Options desk: market view. Indicators and smart money structure on daily candles, each worked out only from what was known at that close,
   then judged by what Nifty did next after every past day with the same reading. Needs engine.js. */
(function (root) {
'use strict';
const OD = root.OD || (typeof require === 'function' ? require('./engine.js') : null), V = {};
/* ---------------------------------------------------------------- indicators over a whole series */
V.ema = (a, n) => { const k = 2 / (n + 1), o = new Float64Array(a.length); let e = a[0]; for (let i = 0; i < a.length; i++) { e = i ? e + k * (a[i] - e) : a[0]; o[i] = i < n - 1 ? NaN : e; } return o; };
V.rsi = (c, n) => { const o = new Float64Array(c.length).fill(NaN); let g = 0, l = 0; for (let i = 1; i < c.length; i++) { const d = c[i] - c[i - 1], u = d > 0 ? d : 0, w = d < 0 ? -d : 0; if (i <= n) { g += u / n; l += w / n; } else { g = (g * (n - 1) + u) / n; l = (l * (n - 1) + w) / n; } if (i >= n) o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } return o; };
V.atr = (b, n) => { const o = new Float64Array(b.n).fill(NaN); let p = 0; for (let i = 1; i < b.n; i++) { const r = Math.max(b.h[i] - b.l[i], Math.abs(b.h[i] - b.c[i - 1]), Math.abs(b.l[i] - b.c[i - 1])); p = i <= n ? (p * (i - 1) + r) / i : (p * (n - 1) + r) / n; if (i >= n) o[i] = p; } return o; };
V.adx = (b, n) => { const o = new Float64Array(b.n).fill(NaN); let tr = 0, pd = 0, md = 0, dx = 0, m = 0; for (let i = 1; i < b.n; i++) { const up = b.h[i] - b.h[i - 1], dn = b.l[i - 1] - b.l[i], r = Math.max(b.h[i] - b.l[i], Math.abs(b.h[i] - b.c[i - 1]), Math.abs(b.l[i] - b.c[i - 1])), P = up > dn && up > 0 ? up : 0, M = dn > up && dn > 0 ? dn : 0; if (i <= n) { tr += r; pd += P; md += M; } else { tr += r - tr / n; pd += P - pd / n; md += M - md / n; } if (i >= n) { const a = 100 * pd / tr, c = 100 * md / tr, x = a + c ? 100 * Math.abs(a - c) / (a + c) : 0; m++; dx = m <= n ? dx + (x - dx) / m : dx + (x - dx) / n; if (m >= n) o[i] = dx; } } return o; };
V.sd = (r, n) => { const o = new Float64Array(r.length).fill(NaN); let s = 0, q = 0; for (let i = 1; i < r.length; i++) { s += r[i]; q += r[i] * r[i]; if (i > n) { s -= r[i - n]; q -= r[i - n] * r[i - n]; } if (i >= n) o[i] = Math.sqrt(Math.max(0, q / n)); } return o; };
/* share of the last w values that sit below today's */
V.rank = (a, w) => { const o = new Float64Array(a.length).fill(NaN); for (let i = w; i < a.length; i++) { let c = 0; for (let j = i - w; j < i; j++) if (a[j] < a[i]) c++; o[i] = c / w; } return o; };

/* ---------------------------------------------------------------- smart money structure: the same rules as his Nifty Setup Screener, kept free of hindsight */
V.pivots = (b, K) => { const o = []; for (let i = K; i < b.n - K; i++) { let H = true, L = true; for (let j = 1; j <= K; j++) { if (!(b.h[i] > b.h[i - j] && b.h[i] >= b.h[i + j])) H = false; if (!(b.l[i] < b.l[i - j] && b.l[i] <= b.l[i + j])) L = false; } if (H) o.push({ i, p: b.h[i], t: 'H' }); if (L) o.push({ i, p: b.l[i], t: 'L' }); } return o; };
V.smc = function (b, atr, want) {
  const n = b.n, P3 = V.pivots(b, 3), P5 = V.pivots(b, 5), ev = [], ob = [], fv = [], out = want ? null : { trend: new Int8Array(n), evDir: new Int8Array(n), evAge: new Int16Array(n).fill(999), choch: new Int8Array(n), pos: new Float64Array(n).fill(NaN), sweep: new Int8Array(n), bullZone: new Int8Array(n), bearZone: new Int8Array(n) };
  let trend = 0, H = null, L = null, a = 0, q = 0, mh = null, ml = null, last = null; const seen = [];
  let aob = [], afv = [];
  for (let i = 0; i < n; i++) {
    while (a < P3.length && P3[a].i + 3 <= i) { const p = P3[a++]; seen.push(p); if (p.t === 'H') H = { i: p.i, p: p.p }; else L = { i: p.i, p: p.p }; }
    while (q < P5.length && P5[q].i + 5 <= i) { const p = P5[q++]; if (p.t === 'H') mh = p; else ml = p; }
    /* zones that price has come back to, or closed through */
    for (const z of aob) { if (z.dir > 0 ? b.c[i] < z.lo : b.c[i] > z.hi) { z.end = i; z.dead = 1; } else if (z.dir > 0 ? b.l[i] <= z.hi : b.h[i] >= z.lo) z.touch = i; } aob = aob.filter(z => !z.dead).slice(-8);
    for (const z of afv) { if (z.dir > 0 ? b.l[i] <= z.lo : b.h[i] >= z.hi) { z.end = i; z.dead = 1; } else if (z.dir > 0 ? b.l[i] < z.top : b.h[i] > z.bot) { z.touch = i; if (z.dir > 0) z.top = b.l[i]; else z.bot = b.h[i]; } } afv = afv.filter(z => !z.dead).slice(-14);
    const brk = (dir, s) => { const e = { i, from: s.i, level: s.p, dir, kind: trend === -dir ? 'CHoCH' : 'BOS' }; ev.push(e); last = e; trend = dir; let x = s.i; for (let j = s.i; j <= i; j++) if (dir > 0 ? b.l[j] < b.l[x] : b.h[j] > b.h[x]) x = j; for (let j = x; j >= Math.max(0, x - 5); j--) if (dir > 0 ? b.c[j] < b.o[j] : b.c[j] > b.o[j]) { const z = { i: j, ev: i, dir, lo: b.l[j], hi: b.h[j], touch: -1 }; aob.push(z); ob.push(z); break; } };
    if (H && !H.x && b.c[i] > H.p) { H.x = 1; brk(1, H); } if (L && !L.x && b.c[i] < L.p) { L.x = 1; brk(-1, L); }
    if (i > 1 && atr[i] > 0) { if (b.l[i] - b.h[i - 2] >= .2 * atr[i]) { const z = { i, dir: 1, lo: b.h[i - 2], hi: b.l[i], top: b.l[i], bot: b.h[i - 2], touch: -1 }; afv.push(z); fv.push(z); } if (b.l[i - 2] - b.h[i] >= .2 * atr[i]) { const z = { i, dir: -1, lo: b.h[i], hi: b.l[i - 2], top: b.l[i - 2], bot: b.h[i], touch: -1 }; afv.push(z); fv.push(z); } }
    if (!out && i < n - 1) continue;
    let pos = NaN, rng = null; if (mh && ml) { const f = Math.min(mh.i, ml.i); let lo = Infinity, hi = -Infinity; for (let j = f; j <= i; j++) { if (b.l[j] < lo) lo = b.l[j]; if (b.h[j] > hi) hi = b.h[j]; } if (hi > lo) { pos = (b.c[i] - lo) / (hi - lo); rng = { from: f, lo, hi, mid: (lo + hi) / 2, pos }; } }
    let sw = 0, swp = null; for (let j = seen.length - 1; j >= 0 && seen[j].i >= i - 90; j--) { const p = seen[j]; if (p.t === 'L' ? !(b.l[i] < p.p && b.c[i] > p.p) : !(b.h[i] > p.p && b.c[i] < p.p)) continue; let ok = true; for (let m = p.i + 1; m < i; m++) if (p.t === 'L' ? b.l[m] < p.p : b.h[m] > p.p) { ok = false; break; } if (ok) { sw = p.t === 'L' ? 1 : -1; swp = p; break; } }
    const inz = d => aob.some(z => z.dir === d && z.touch >= i - 2 && z.ev < i) || afv.some(z => z.dir === d && z.touch >= i - 2) ? 1 : 0;
    if (out) { out.trend[i] = trend; if (last) { out.evDir[i] = last.dir; out.evAge[i] = Math.min(999, i - last.i); out.choch[i] = last.kind === 'CHoCH' ? 1 : 0; } out.pos[i] = pos; out.sweep[i] = sw; out.bullZone[i] = inz(1); out.bearZone[i] = inz(-1); }
    else return { trend, last, range: rng, sweep: sw ? { dir: sw, level: swp.p, i } : null, ob: aob, fvg: afv, ev, swings: P3, H, L };
  }
  return out;
};
/* ---------------------------------------------------------------- every past close described the way a trader would read it */
const lab = (v, cuts) => { let i = 0; while (i < cuts.length && v >= cuts[i]) i++; return i; };
V.SPLIT = 14.5;
/* b: daily bars {n,o,h,l,c} and v = VIX. Everything at i uses closes up to i only. */
V.features = function (b, v) {
  const n = b.n, e20 = V.ema(b.c, 20), e50 = V.ema(b.c, 50), e200 = V.ema(b.c, 200), rsi = V.rsi(b.c, 14), adx = V.adx(b, 14), atr = V.atr(b, 14), s = V.smc(b, atr), lr = new Float64Array(n); for (let i = 1; i < n; i++) lr[i] = Math.log(b.c[i] / b.c[i - 1]);
  const rv = V.sd(lr, 10), stack = new Int8Array(n), vote = new Int8Array(n), scen = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    stack[i] = b.c[i] > e20[i] && e20[i] > e50[i] ? 1 : b.c[i] < e20[i] && e20[i] < e50[i] ? -1 : 0;
    vote[i] = stack[i] + (rsi[i] >= 60 ? 1 : rsi[i] <= 40 ? -1 : 0) + (s.pos[i] > .7 ? 1 : s.pos[i] < .3 ? -1 : 0) + s.trend[i];
    scen[i] = (v[i] < V.SPLIT ? 0 : 2) + (vote[i] >= 3 ? 0 : 1);
  }
  return { b, v, n, e20, e50, e200, rsi, adx, atr, rv, lr, smc: s, stack, vote, scen, from: 260 };
};
/* each tool: how it splits past days, the reading today, and what the textbook says it means (1 bullish, -1 bearish, 0 neither) */
V.TOOLS = [
  { id: 'rsi', n: 'RSI', full: 'RSI, 14 days', cut: f => i => lab(f.rsi[i], [30, 40, 50, 60, 70]), names: ['Under 30', '30 to 40', '40 to 50', '50 to 60', '60 to 70', 'Over 70'], says: [1, -1, -1, 1, 1, -1], why: ['oversold', 'weak', 'soft', 'firm', 'strong', 'overbought'] },
  { id: 'ema', n: 'Moving averages', full: 'EMA 20, 50 and 200', cut: f => i => { const c = f.b.c[i], a = c > f.e20[i], m = f.e20[i] > f.e50[i], d = c > f.e50[i]; return a && m ? 0 : !a && m && d ? 1 : !a && m ? 2 : a && !m ? 3 : 4; }, names: ['Above the 20, 20 above the 50', 'Below the 20, above the 50', 'Below both, 20 still above the 50', 'Above the 20, 20 below the 50', 'Below the 20, 20 below the 50'], says: [1, 0, -1, 0, -1], why: ['uptrend', 'pullback in an uptrend', 'uptrend failing', 'bounce in a downtrend', 'downtrend'] },
  { id: 'smc', n: 'Market structure', full: 'SMC, last break of a swing', cut: f => i => { const s = f.smc, fresh = s.evAge[i] <= 5; return s.trend[i] > 0 ? (fresh ? (s.choch[i] ? 0 : 1) : 2) : s.trend[i] < 0 ? (fresh ? (s.choch[i] ? 3 : 4) : 5) : 6; }, names: ['Just turned up (CHoCH)', 'Fresh break up (BOS)', 'Up', 'Just turned down (CHoCH)', 'Fresh break down (BOS)', 'Down', 'Unclear'], says: [1, 1, 1, -1, -1, -1, 0], why: ['turned up', 'breaking up', 'up', 'turned down', 'breaking down', 'down', 'unclear'] },
  { id: 'pos', n: 'Place in the range', full: 'SMC, premium and discount', cut: f => i => { const p = f.smc.pos[i]; return !(p === p) ? 3 : p < .3 ? 0 : p > .7 ? 2 : 1; }, names: ['Bottom 30% (discount)', 'Middle', 'Top 30% (premium)', 'No clear range'], says: [1, 0, -1, 0], why: ['discount', 'middle', 'premium', 'no range'] },
  { id: 'zone', n: 'Order blocks and gaps', full: 'SMC, price back in a zone', cut: f => i => f.smc.bullZone[i] && !f.smc.bearZone[i] ? 0 : f.smc.bearZone[i] && !f.smc.bullZone[i] ? 1 : f.smc.bullZone[i] ? 2 : 3, names: ['In a bullish zone', 'In a bearish zone', 'In both', 'In neither'], says: [1, -1, 0, 0], why: ['support zone', 'supply zone', 'both zones', 'no zone'] },
  { id: 'vix', n: 'India VIX', full: 'level of fear', cut: f => i => lab(f.v[i], [V.SPLIT, 20]), names: ['Under 14.5', '14.5 to 20', 'Over 20'], says: [0, 0, 1], why: ['calm', 'normal', 'fearful'] }
];
/* outcome of holding h sessions, in expected moves: +1 means Nifty rose by exactly what VIX allowed for */
V.after = function (f, h) { const n = f.n, z = new Float64Array(n).fill(NaN); for (let i = 0; i + h < n; i++) z[i] = Math.log(f.b.c[i + h] / f.b.c[i]) / (f.v[i] / 100 * Math.sqrt(h / 252)); return z; };
const tally = (z, ok) => { let n = 0, u = 0, d = 0, r = 0, a = 0, g = 0, m = 0; for (let i = 0; i < z.length; i++) if (z[i] === z[i] && ok(i)) { const x = z[i]; n++; if (x > .5) u++; else if (x < -.5) d++; if (x > 0) r++; const q = Math.abs(x); a += Math.min(q, 4); if (q > 1) g++; m += Math.max(-4, Math.min(4, x)); } return { n, up: u / n, down: d / n, side: 1 - (u + d) / n, rose: r / n, abs: a / n, big: g / n, mean: m / n }; };
/* is the group different from all other days? Newey-West, because neighbouring days share most of their outcome; both halves of the record must agree */
function differs(z, from, ok, h, abs) {
  const x = [], y = []; for (let i = from; i < z.length; i++) if (z[i] === z[i]) { x.push(ok(i) ? 1 : 0); y.push(abs ? Math.min(4, Math.abs(z[i])) : Math.max(-4, Math.min(4, z[i]))); }
  const fit = (a, b) => { const n = b - a; let mx = 0, my = 0; for (let i = a; i < b; i++) { mx += x[i]; my += y[i]; } mx /= n; my /= n; let sxx = 0, sxy = 0; for (let i = a; i < b; i++) { sxx += (x[i] - mx) ** 2; sxy += (x[i] - mx) * (y[i] - my); } if (sxx < 8) return { b: 0, t: 0 }; const be = sxy / sxx, L = h + 5, u = new Float64Array(n); for (let i = 0; i < n; i++) u[i] = (x[a + i] - mx) * (y[a + i] - my - be * (x[a + i] - mx)); let s = 0; for (let i = 0; i < n; i++) s += u[i] * u[i]; for (let l = 1; l <= L; l++) { let g = 0; for (let i = l; i < n; i++) g += u[i] * u[i - l]; s += 2 * (1 - l / (L + 1)) * g; } return { b: be, t: be / Math.sqrt(Math.max(s, 1e-9)) * sxx }; };
  const n = x.length, all = fit(0, n), p = fit(0, n >> 1), q = fit(n >> 1, n); return { d: all.b, t: all.t, holds: Math.sign(p.b) === Math.sign(q.b) && p.b !== 0 && q.b !== 0 };
}
/* what followed every past day with the same reading as today's, against all days */
V.record = function (f, tool, i, h) { const g = tool.cut(f), k = g(i), z = V.after(f, h), ok = j => j >= f.from && g(j) === k, mine = tally(z, ok), all = tally(z, j => j >= f.from), D = differs(z, f.from, ok, h, false), A = differs(z, f.from, ok, h, true); return { k, name: tool.names[k], says: tool.says[k], why: tool.why[k], mine, all, dir: D.holds && Math.abs(D.t) >= 2 ? Math.sign(D.d) : 0, size: A.holds && Math.abs(A.t) >= 2 ? Math.sign(A.d) : 0, t: D.t, ts: A.t, ratio: mine.abs / all.abs }; };

/* the outlook: odds of up, sideways and down over N sessions after days in the same kind of market, pulled part-way back to the usual odds
   because groups are small, then leaned by the put-call ratio, the one chain signal that has said anything about direction */
V.odds = function (f, i, N, ext) {
  const h = Math.max(1, Math.min(21, Math.round(N))), z = V.after(f, h), g = f.scen[i], same = j => j >= f.from && f.scen[j] === g, all = tally(z, j => j >= f.from), m = tally(z, same), K = 250 * Math.sqrt(h), mix = (a, b) => (m.n * a + K * b) / (m.n + K);
  let p = { up: mix(m.up, all.up), side: mix(m.side, all.side), down: mix(m.down, all.down) }, tilt = null;
  if (ext && ext.pcr > 0 && ext.T) { const hs = Object.keys(ext.T).map(Number), n = hs.reduce((a, b) => Math.abs(b - h) < Math.abs(a - h) ? b : a), T = ext.T[n], q = T.b[V.pcrOf(ext.pcr)], u = T.all; if (q) { const w = x => (q[0] * q[x] + K * u[x]) / (q[0] + K) - u[x], c = x => Math.max(.02, x); tilt = { up: w(1), side: w(2), down: w(3) }; p = { up: c(p.up + tilt.up), side: c(p.side + tilt.side), down: c(p.down + tilt.down) }; const s = p.up + p.side + p.down; p = { up: p.up / s, side: p.side / s, down: p.down / s }; } }
  const gap = (p.up - p.down) - (all.up - all.down), big = mix(m.big, all.big), ratio = mix(m.abs, all.abs) / all.abs;
  return { h, p, all, m, tilt, big, ratio, gap, scen: g, lean: gap >= .045 && p.up - p.down >= .1 ? 1 : p.down > p.up ? -1 : 0, size: ratio >= 1.05 ? 1 : ratio <= .95 ? -1 : 0, same };
};
V.pcrOf = r => r >= 1 ? 2 : r < .6 ? 0 : 1;
/* put-call ratio of open interest within 6% of the forward, the way it was measured in the record */
V.pcr = function (ch) { let c = 0, p = 0; for (const k in ch.oi.c) if (Math.abs(k / ch.F - 1) < .06) c += ch.oi.c[k] || 0; for (const k in ch.oi.p) if (Math.abs(k / ch.F - 1) < .06) p += ch.oi.p[k] || 0; return c > 0 ? p / c : NaN; };
/* add a bar for a session still in progress */
V.withLive = function (H, q) { const n = H.n, at = H.d.indexOf(q.d); if (at >= 0 && at < n - 1) return H; const m = at === n - 1 ? n : n + 1, ext = (a, x) => { const o = new Float64Array(m); o.set(a.subarray ? a.subarray(0, m - 1) : a.slice(0, m - 1)); o[m - 1] = x; return o; }; return { ...H, n: m, d: H.d.slice(0, m - 1).concat(q.d), o: ext(H.o, q.o), h: ext(H.h, q.h), l: ext(H.l, q.l), c: ext(H.c, q.c), v: ext(H.v, q.v), live: true }; };

/* ---------------------------------------------------------------- what a position needs from the market, read from its Greeks */
V.FAM = { sellboth: 'Sell calls and puts', condor: 'Iron condor or fly', bullput: 'Bull put spread', bearcall: 'Bear call spread', bullcall: 'Bull call spread', bearput: 'Bear put spread', buyboth: 'Buy calls and puts', buycall: 'Buy a call', buyput: 'Buy a put', sellput: 'Sell a put', sellcall: 'Sell a call' };
V.LIBFAM = { strangle_s: 'sellboth', straddle_s: 'sellboth', condor: 'condor', ironfly: 'condor', put_s: 'sellput', bullput: 'bullput', call_s: 'sellcall', bearcall: 'bearcall', call_l: 'buycall', bullcall: 'bullcall', put_l: 'buyput', bearput: 'bearput', straddle_l: 'buyboth', strangle_l: 'buyboth' };
/* the plain type a position belongs to; near: true when it is only the closest match */
V.famOf = function (legs, r, ctx, open) {
  const n = legs.length, a = legs.slice().sort((x, y) => x.k - y.k), one = a[0], two = a[1], same = legs.every(l => l.e === legs[0].e && Math.abs(l.q) === Math.abs(one.q));
  if (n === 1) return { id: one.t === 'CE' ? (one.q > 0 ? 'buycall' : 'sellcall') : (one.q > 0 ? 'buyput' : 'sellput') };
  if (same && n === 2 && one.t === two.t && one.q === -two.q) return { id: one.t === 'CE' ? (one.q > 0 ? 'bullcall' : 'bearcall') : (one.q > 0 ? 'bullput' : 'bearput') };
  if (same && n === 2 && one.t !== two.t && one.q === two.q) return { id: one.q < 0 ? 'sellboth' : 'buyboth' };
  if (same && n === 4 && ['CE', 'PE'].every(t => { const z = legs.filter(l => l.t === t); return z.length === 2 && z[0].q === -z[1].q; })) { const c = legs.filter(l => l.t === 'CE').sort((x, y) => x.k - y.k)[0], p = legs.filter(l => l.t === 'PE').sort((x, y) => y.k - x.k)[0]; if (c.q === p.q) return { id: c.q < 0 ? 'condor' : 'buyboth' }; }
  const u = OD.UND[ctx.und].lot(r.h) * legs.reduce((m, l) => Math.max(m, Math.abs(l.q)), 1), d = r.greeks.d / u, flat = Math.abs(d) < .1;
  return { id: r.greeks.g < 0 ? (flat ? (open ? 'sellboth' : 'condor') : d > 0 ? (open ? 'sellput' : 'bullput') : (open ? 'sellcall' : 'bearcall')) : flat ? 'buyboth' : d > 0 ? 'bullcall' : 'bearput', near: true };
};
/* paid: beat what luck gives 19 times in 20, in both halves of the record. lost: the same the other way */
V.verdict = x => !x ? 'none' : x.pU <= .05 && x.h[0] > 0 && x.h[1] > 0 ? 'paid' : x.pD <= .05 && x.h[0] < 0 && x.h[1] < 0 ? 'lost' : 'open';
V.SCEN = ['lowUp', 'lowMix', 'highUp', 'highMix'];
V.WANTS = { sellboth: 'side', condor: 'side', bullput: 'up', bearcall: 'down', bullcall: 'up', bearput: 'down', buyboth: 'big', buycall: 'up', buyput: 'down', sellput: 'up', sellcall: 'down' };
/* the daily move at which time decay and curvature cancel out: a seller loses beyond it, a buyer gains beyond it */
V.evenMove = r => { const t = r.greeks.th, g = r.greeks.g; return t * g < 0 ? Math.sqrt(2 * Math.abs(t) / Math.abs(g)) : null; };
V.movesOver = function (f, S, pts, k) { let n = 0; const m = Math.min(k, f.n - 1); for (let i = f.n - m; i < f.n; i++) if (Math.abs(Math.exp(f.lr[i]) - 1) * S > pts) n++; return { n, of: m }; };
root.OV = V; if (typeof module !== 'undefined') module.exports = V;
})(typeof window !== 'undefined' ? window : globalThis);
