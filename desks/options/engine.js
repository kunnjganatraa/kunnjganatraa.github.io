/* Options desk engine. Plain script: defines window.OD, also loads in Node for tests.
   Time is counted in trading sessions (252 a year), not calendar days. */
(function (root) {
'use strict';
const OD = {};

/* ---------------------------------------------------------------- maths */
function ncdf(x) {
  const z = Math.abs(x); let c;
  if (z > 37) c = 0;
  else {
    const e = Math.exp(-z * z / 2);
    if (z < 7.07106781186547) {
      let b = 3.52624965998911e-2 * z + 0.700383064443688;
      b = b * z + 6.37396220353165; b = b * z + 33.912866078383; b = b * z + 112.079291497871;
      b = b * z + 221.213596169931; b = b * z + 220.206867912376; c = e * b;
      b = 8.83883476483184e-2 * z + 1.75566716318264; b = b * z + 16.064177579207;
      b = b * z + 86.7807322029461; b = b * z + 296.564248779674; b = b * z + 637.333633378831;
      b = b * z + 793.826512519948; b = b * z + 440.413735824752; c = c / b;
    } else {
      let b = z + 0.65; b = z + 4 / b; b = z + 3 / b; b = z + 2 / b; b = z + 1 / b; c = e / b / 2.506628274631;
    }
  }
  return x > 0 ? 1 - c : c;
}
const npdf = x => Math.exp(-x * x / 2) / 2.5066282746310002;

/* Black-76 on the forward, undiscounted (index options live for weeks, so discounting moves prices by a few bp) */
function price(F, K, T, s, call) {
  if (!(s > 0) || !(T > 0)) return call ? Math.max(F - K, 0) : Math.max(K - F, 0);
  const v = s * Math.sqrt(T), d1 = (Math.log(F / K) + v * v / 2) / v, d2 = d1 - v;
  return call ? F * ncdf(d1) - K * ncdf(d2) : K * ncdf(-d2) - F * ncdf(-d1);
}
function delta(F, K, T, s, call) {
  if (!(s > 0) || !(T > 0)) return call ? (F > K ? 1 : 0) : (F < K ? -1 : 0);
  const v = s * Math.sqrt(T), n = ncdf((Math.log(F / K) + v * v / 2) / v);
  return call ? n : n - 1;
}
function greeks(F, K, T, s, call) {
  const d = delta(F, K, T, s, call);
  if (!(s > 0) || !(T > 0)) return { d, g: 0, v: 0, th: 0 };
  const v = s * Math.sqrt(T), d1 = (Math.log(F / K) + v * v / 2) / v, p = npdf(d1);
  const now = price(F, K, T, s, call), later = price(F, K, Math.max(T - 1 / 252, 0), s, call);
  return { d, g: p / (F * v), v: F * p * Math.sqrt(T) / 100, th: later - now };
}
function impliedVol(P, F, K, T, call) {
  const intr = call ? Math.max(F - K, 0) : Math.max(K - F, 0);
  if (!(T > 0) || !(P > intr + 1e-3) || P >= (call ? F : K)) return NaN;
  let lo = 0.005, hi = 5;
  if (price(F, K, T, hi, call) < P) return NaN;
  for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (price(F, K, T, m, call) < P) lo = m; else hi = m; }
  return (lo + hi) / 2;
}
function interp(x, X, Y) {
  const n = X.length; if (x <= X[0]) return Y[0]; if (x >= X[n - 1]) return Y[n - 1];
  let a = 0, b = n - 1; while (b - a > 1) { const m = (a + b) >> 1; if (X[m] <= x) a = m; else b = m; }
  return Y[a] + (Y[b] - Y[a]) * (x - X[a]) / (X[b] - X[a]);
}
const median = a => { const b = Array.from(a).sort((p, q) => p - q), n = b.length; return n ? (n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2) : NaN; };
const mean = a => { let s = 0; for (const x of a) s += x; return a.length ? s / a.length : NaN; };
Object.assign(OD, { ncdf, npdf, price, delta, greeks, impliedVol, interp, median, mean });

/* ---------------------------------------------------------------- contracts, costs, margin (rules as of Dec 2026) */
OD.UND = {
  NIFTY: { name: 'Nifty', full: 'Nifty 50', slug: 'nifty', step: 50, lot: () => 65, exch: 'NSE', dow: 2, live: 'NIFTY 50', freeze: 1756, weekly: true },
  BANKNIFTY: { name: 'Bank Nifty', full: 'Nifty Bank', slug: 'nifty-bank', step: 100, lot: () => 30, exch: 'NSE', dow: 2, live: 'NIFTY BANK', freeze: 600, weekly: false },
  SENSEX: { name: 'Sensex', full: 'BSE Sensex', slug: 'sp-bse-sensex', step: 100, lot: e => (e && e < '2027-01-01' ? 20 : 25), exch: 'BSE', dow: 4, live: null, freeze: 1000, weekly: true }
};
OD.RATES = { sttSell: 0.0015, sttExercise: 0.0015, txn: { NSE: 0.0003553, BSE: 0.000325 }, sebi: 1e-6, stampBuy: 0.00003, gst: 0.18, brokerage: 20 };
OD.CFG = { brokerage: 20, slipPct: 0.5, slipMin: 0.05 };

/* one order: side +1 buy / -1 sell, premium per unit, units */
OD.orderCost = function (side, prem, units, exch, brokerage) {
  const R = OD.RATES, to = prem * units, b = brokerage == null ? OD.CFG.brokerage : brokerage;
  const txn = to * R.txn[exch || 'NSE'], sebi = to * R.sebi, gst = R.gst * (b + txn + sebi);
  const stt = side < 0 ? to * R.sttSell : 0, stamp = side > 0 ? to * R.stampBuy : 0;
  return { total: b + txn + sebi + gst + stt + stamp, brokerage: b, stt, txn, gst, other: sebi + stamp };
};
OD.slip = prem => Math.max(OD.CFG.slipMin, prem * OD.CFG.slipPct / 100);

/* SPAN-style margin: worst loss over price scans of +-PSR in thirds with vol +-4 points, two extreme moves at 35%,
   plus 2% extreme-loss margin per short option (3% if more than 10% out of the money, 2% more on expiry day). */
OD.margin = function (legs, m) {
  const psr = m.psr || 0.093, unit = [];
  for (const l of legs) unit.push({ ...l, p0: l.t === 'FUT' ? l.F : price(l.F, l.k, l.T, l.iv, l.t === 'CE') });
  const sc = []; for (const a of [0, 1 / 3, -1 / 3, 2 / 3, -2 / 3, 1, -1]) for (const dv of [0.04, -0.04]) sc.push([a, dv, 1]);
  sc.push([2, 0, 0.35], [-2, 0, 0.35]);
  let worst = 0;
  for (const [a, dv, w] of sc) {
    let pl = 0;
    for (const l of unit) {
      const F = l.F * (1 + a * psr), T = Math.max(l.T - 1 / 252, 0);
      const p = l.t === 'FUT' ? F : price(F, l.k, T, Math.max(l.iv + dv, 0.02), l.t === 'CE');
      pl += l.q * (p - l.p0) * l.units;
    }
    worst = Math.max(worst, -pl * w);
  }
  let elm = 0;
  for (const l of unit) if (l.q < 0 || l.t === 'FUT') {
    const otm = l.t === 'CE' ? l.k / m.spot - 1 : l.t === 'PE' ? 1 - l.k / m.spot : 0;
    elm += Math.abs(l.q) * l.units * m.spot * ((otm > 0.10 ? 0.03 : 0.02) + (l.T <= 1 / 252 + 1e-9 && m.expiryDay ? 0.02 : 0));
  }
  return { span: worst, elm, total: worst + elm };
};

/* ---------------------------------------------------------------- calendar */
OD.HOL = new Set(['2026-12-25', '2027-01-26', '2027-03-10', '2027-03-22', '2027-03-26', '2027-04-14', '2027-04-15', '2027-04-19', '2027-05-17', '2027-06-16', '2027-10-29']);
const D = s => new Date(s + 'T00:00:00Z'), iso = d => d.toISOString().slice(0, 10), addD = (s, n) => iso(new Date(D(s).getTime() + n * 864e5));
OD.isSession = s => { const w = D(s).getUTCDay(); return w !== 0 && w !== 6 && !OD.HOL.has(s); };
OD.addDays = addD;
OD.nowIST = function (t) { const x = new Date((t == null ? Date.now() : t) + 19800000); return { date: iso(x), min: x.getUTCHours() * 60 + x.getUTCMinutes() }; };
/* sessions of risk left until expiry: whole sessions after today plus what is left of today.
   About 40% of a day's variance comes overnight, 60% during the 9:15 to 15:30 session. */
OD.sessionsLeft = function (exp, ist) {
  let n = 0, d = ist.date; if (exp < d) return 0;
  let today = 0;
  if (OD.isSession(d)) today = ist.min < 555 ? 1 : ist.min >= 930 ? 0 : 0.6 * (930 - ist.min) / 375;
  if (exp === d) return today;
  for (let x = addD(d, 1); x <= exp; x = addD(x, 1)) if (OD.isSession(x)) n++;
  return n + today;
};
OD.sessionsBetween = (a, b) => { let n = 0; for (let x = addD(a, 1); x <= b; x = addD(x, 1)) if (OD.isSession(x)) n++; return n; };
OD.expiries = function (und, from, count) {
  const u = OD.UND[und], out = []; let d = from;
  for (let i = 0; i < 400 && out.length < count; i++, d = addD(d, 1)) {
    if (D(d).getUTCDay() !== u.dow) continue;
    const last = addD(d, 7).slice(5, 7) !== d.slice(5, 7); if (!u.weekly && !last) continue;
    let e = d; while (!OD.isSession(e)) e = addD(e, -1);
    if (e >= from) out.push({ e, monthly: last });
  }
  return out;
};

OD.monthEnd = (und, from) => { const m = OD.expiries(und, from, OD.UND[und].weekly ? 7 : 2).find(x => x.monthly); return m ? m.e : null; };

/* ---------------------------------------------------------------- volatility smile: IV / ATM IV as a function of standardised distance.
   Median of 6,000+ NSE chain-days, Apr 2020 to Dec 2026. It barely changes with VIX level or time to expiry. */
OD.SMILE = { z: [-6, -5, -4, -3.5, -3, -2.5, -2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5], r: [2.35, 2.09, 1.83, 1.70, 1.55, 1.41, 1.30, 1.20, 1.11, 1.05, 1, 0.96, 0.95, 0.97, 1.06, 1.19, 1.34, 1.62, 1.90] };
OD.ratio = (z, sm) => { const s = sm || OD.SMILE; return interp(z, s.z, s.r); };
/* typical ATM IV (session time) divided by India VIX, by sessions left, same sample */
OD.TERM = { n: [1, 2, 3, 4, 5, 7, 10, 12, 15, 21, 30, 42], f: [0.853, 0.847, 0.866, 0.891, 0.881, 0.887, 0.905, 0.911, 0.92, 0.922, 0.92, 0.92] };

/* ---------------------------------------------------------------- chain: the same object for live and historical data */
class Chain {
  /* o: {F, S, N, atm, k0, step, otm(Float32Array of OTM prices, 0 = none), smile, date, exp} */
  constructor(o) { Object.assign(this, o); this.T = Math.max(this.N, 1e-6) / 252; this.sd = this.F * this.atm * Math.sqrt(this.T); this._iv = {}; }
  has(k) { const i = (k - this.k0) / this.step; return i >= 0 && i < this.otm.length && Number.isInteger(i) && this.otm[i] > 0; }
  raw(k) { return this.has(k) ? this.otm[(k - this.k0) / this.step] : 0; }
  strikes() { const a = []; for (let i = 0; i < this.otm.length; i++) if (this.otm[i] > 0) a.push(this.k0 + i * this.step); return a; }
  z(k) { return Math.log(k / this.F) / (this.atm * Math.sqrt(this.T)); }
  modelIv(k) { return Math.max(0.02, this.atm * OD.ratio(this.z(k), this.smile)); }
  iv(k) {
    if (this._iv[k] !== undefined) return this._iv[k];
    let v = NaN; const p = this.raw(k); if (p) v = impliedVol(p, this.F, k, this.T, k >= this.F);
    if (!(v > 0)) v = this.modelIv(k);
    return (this._iv[k] = v);
  }
  /* traded price if there is one (in-the-money side by put-call parity), otherwise null */
  traded(t, k) {
    if (t === 'FUT') return this.F;
    const p = this.raw(k); if (!p) return null;
    const otmCall = k >= this.F; if ((t === 'CE') === otmCall) return p;
    return t === 'CE' ? p + (this.F - k) : p + (k - this.F);
  }
  px(t, k) { const p = this.traded(t, k); return p == null ? this.model(t, k) : p; }
  model(t, k) { return t === 'FUT' ? this.F : price(this.F, k, this.T, this.modelIv(k), t === 'CE'); }
  delta(t, k) { return t === 'FUT' ? 1 : delta(this.F, k, this.T, this.iv(k), t === 'CE'); }
}
OD.Chain = Chain;

/* Build a chain from live rows [{t, k, p, oi, chg}] */
OD.liveChain = function (und, exp, spot, rows, ist, vix) {
  const step = OD.UND[und].step, C = {}, P = {};
  for (const r of rows) if (r.p > 0) (r.t === 'CE' ? C : P)[r.k] = r;
  const N = OD.sessionsLeft(exp, ist), T = Math.max(N, 0.02) / 252;
  const both = Object.keys(C).map(Number).filter(k => P[k] && Math.abs(k / spot - 1) < 0.015 && C[k].oi > 20 && P[k].oi > 20);
  let use = both; if (use.length < 2) use = Object.keys(C).map(Number).filter(k => P[k] && Math.abs(k / spot - 1) < 0.02);
  const F = use.length ? median(use.map(k => k + C[k].p - P[k].p)) : spot;
  const ks = [...new Set([...Object.keys(C), ...Object.keys(P)].map(Number))].sort((a, b) => a - b);
  const pts = [];
  for (const k of ks) { const call = k >= F, r = (call ? C : P)[k]; if (!r || r.oi < 20 || r.p < 0.3) continue; const s = impliedVol(r.p, F, k, T, call); if (s > 0) pts.push({ k, s, p: r.p, oi: r.oi }); }
  if (pts.length < 5) return null;
  /* ATM IV: straight fit through the strikes nearest the forward */
  const near = pts.slice().sort((a, b) => Math.abs(a.k - F) - Math.abs(b.k - F)).slice(0, 6);
  let sx = 0, sy = 0, sxx = 0, sxy = 0; for (const p of near) { const x = p.k - F; sx += x; sy += p.s; sxx += x * x; sxy += x * p.s; }
  const n = near.length, atm = (sy * sxx - sx * sxy) / (n * sxx - sx * sx);
  const sdT = atm * Math.sqrt(T); for (const p of pts) { p.z = Math.log(p.k / F) / sdT; p.r = p.s / atm / OD.ratio(p.z); }
  /* drop stale quotes: more than 10 to 25% away from their neighbours */
  const good = pts.filter((p, i) => { const nb = []; for (let j = Math.max(0, i - 4); j < Math.min(pts.length, i + 5); j++) if (j !== i) nb.push(pts[j].r); return Math.abs(p.r / median(nb) - 1) <= 0.08 + 0.06 * Math.max(0, Math.abs(p.z) - 1); });
  const Z = OD.SMILE.z, adj = Z.map(z => { let w = 0, s = 0; for (const p of good) { const u = Math.exp(-0.5 * ((p.z - z) / 0.35) ** 2) * Math.sqrt(p.oi); w += u; s += u * p.r; } return w > 1 ? s / w : null; });
  for (let i = 0; i < Z.length; i++) if (adj[i] == null) { let j = i; while (j < Z.length && adj[j] == null) j++; let l = i; while (l >= 0 && adj[l] == null) l--; adj[i] = l >= 0 && l < i ? adj[l] : j < Z.length ? adj[j] : 1; }
  const smile = { z: Z, r: Z.map((z, i) => OD.SMILE.r[i] * adj[i]) }, at0 = interp(0, smile.z, smile.r); smile.r = smile.r.map(x => x / at0);
  const k0 = ks[0], otm = new Float32Array(Math.round((ks[ks.length - 1] - k0) / step) + 1);
  for (const p of good) { const i = (p.k - k0) / step; if (Number.isInteger(i)) otm[i] = p.p; }
  for (const k of ks) { const i = (k - k0) / step, call = k >= F, r = (call ? C : P)[k]; if (Number.isInteger(i) && !otm[i] && r && r.p <= 0.3 && r.oi >= 20) otm[i] = r.p; }
  const ch = new Chain({ und, exp, F, S: spot, N, atm, k0, step, otm, smile, vix, date: ist.date });
  ch.oi = { c: {}, p: {} }; let co = 0, po = 0; for (const k in C) { ch.oi.c[k] = C[k].oi; co += C[k].oi || 0; } for (const k in P) { ch.oi.p[k] = P[k].oi; po += P[k].oi || 0; }
  /* how much trades near the money: open interest in lots within 4% of spot */
  let near4 = 0; for (const o of [ch.oi.c, ch.oi.p]) for (const k in o) if (Math.abs(k / spot - 1) < .04) near4 += o[k] || 0; ch.oiNear = near4; ch.liq = near4 < 2000 ? 'dead' : near4 < 15000 ? 'thin' : 'ok'; ch.slipK = { ok: 1, thin: 3, dead: 6 }[ch.liq];
  ch.pcr = co ? po / co : NaN; ch.ltp = { c: C, p: P }; ch.all = ks;
  let best = Infinity; for (const k of ks) { let pain = 0; for (const j in C) pain += Math.max(k - j, 0) * (C[j].oi || 0); for (const j in P) pain += Math.max(j - k, 0) * (P[j].oi || 0); if (pain < best) { best = pain; ch.maxPain = k; } }
  const top = (o, f) => Object.keys(o).map(Number).filter(f).sort((a, b) => o[b] - o[a])[0]; ch.callWall = top(ch.oi.c, k => k > spot); ch.putWall = top(ch.oi.p, k => k < spot);
  return ch;
};

/* ---------------------------------------------------------------- history of Nifty and VIX */
OD.loadHist = function (csv) {
  const L = csv.trim().split('\n'), n = L.length - 1, H = { n, d: new Array(n), o: new Float64Array(n), h: new Float64Array(n), l: new Float64Array(n), c: new Float64Array(n), v: new Float64Array(n), lc: new Float64Array(n), y: new Int16Array(n) };
  for (let i = 0; i < n; i++) { const a = L[i + 1].split(','); H.d[i] = a[0]; H.o[i] = +a[1]; H.h[i] = +a[2]; H.l[i] = +a[3]; H.c[i] = +a[4]; H.v[i] = +a[5]; H.lc[i] = Math.log(H.c[i]); H.y[i] = +a[0].slice(0, 4); }
  return H;
};
OD.appendHist = function (H, rows) {
  const last = H.d[H.n - 1], add = rows.filter(r => r.d > last).sort((a, b) => a.d < b.d ? -1 : 1); if (!add.length) return H;
  const N = { n: H.n + add.length, d: H.d.concat(add.map(r => r.d)) };
  for (const k of ['o', 'h', 'l', 'c', 'v', 'lc']) { const a = new Float64Array(N.n); a.set(H[k]); add.forEach((r, i) => { a[H.n + i] = k === 'lc' ? Math.log(r.c) : r[k]; }); N[k] = a; }
  N.y = new Int16Array(N.n); N.y.set(H.y); add.forEach((r, i) => { N.y[H.n + i] = +r.d.slice(0, 4); }); return N;
};
OD.ewma = function (H, lam) { let v = 0; const s = Math.max(1, H.n - 1500); for (let i = s; i < s + 60; i++) v += (H.lc[i] - H.lc[i - 1]) ** 2 / 60; for (let i = s + 60; i < H.n; i++) v = lam * v + (1 - lam) * (H.lc[i] - H.lc[i - 1]) ** 2; return Math.sqrt(v); };
OD.psr = H => Math.max(0.093, 6 * OD.ewma(H, 0.995) * Math.SQRT2);
OD.rv = function (H, n, end) { const e = end == null ? H.n - 1 : end; let m = 0; for (let i = e - n + 1; i <= e; i++) m += (H.lc[i] - H.lc[i - 1]) / n; let s = 0; for (let i = e - n + 1; i <= e; i++) s += (H.lc[i] - H.lc[i - 1] - m) ** 2; return Math.sqrt(s / (n - 1) * 252); };

/* ---------------------------------------------------------------- scenarios: every stretch of N sessions since March 2008,
   each move measured in units of that day's VIX, then rescaled to today's VIX and centred on today's forward. */
OD.ERAS = [[2008, 2011], [2012, 2015], [2016, 2019], [2020, 2022], [2023, 2026]];
OD.scenarios = function (H, N, vix, opt) {
  opt = opt || {}; const n0 = Math.max(1, Math.round(N)), sc = Math.sqrt((Math.max(N, 0.02) + (opt.extra || 0)) / n0), M = H.n - n0;
  const m = new Float64Array(M), vr = new Float64Array(M), era = new Int8Array(M), idx = new Int32Array(M), vm = (opt.volMult || 1) * vix / 100;
  let s = 0;
  for (let i = 0; i < M; i++) {
    const r = (H.lc[i + n0] - H.lc[i]) / (H.v[i] / 100) * vm * sc; m[i] = Math.exp(r); s += m[i]; vr[i] = H.v[i + n0] / H.v[i]; idx[i] = i;
    const y = H.y[i]; era[i] = y <= 2011 ? 0 : y <= 2015 ? 1 : y <= 2019 ? 2 : y <= 2022 ? 3 : 4;
  }
  const a = s / M, sh = 1 + (opt.drift || 0); for (let i = 0; i < M; i++) m[i] = m[i] / a * sh;
  return { N, n0, M, m, vr, era, idx };
};

/* Days with more movement than VIX history alone would suggest, in extra normal sessions of variance.
   Union Budget: over 17 Budgets since 2009 the day itself carried 1.8x normal variance and the next day 2.8x. */
OD.EXTRA = [{ d: '2027-02-01', x: .8 }, { d: '2027-02-02', x: 1.8 }];
OD.extraVar = (from, to) => OD.EXTRA.reduce((a, e) => a + (e.d > from && e.d <= to ? e.x : 0), 0);
OD.sc = (ctx, exp, view) => OD.scenarios(ctx.H, Math.max(ctx.chains[exp].N, .02), ctx.vixEq || ctx.vix, { ...(view || {}), extra: OD.extraVar(ctx.date || '', exp) });

/* ---------------------------------------------------------------- positions
   leg: {t:'CE'|'PE'|'FUT', k, q (signed lots), e (expiry), px (entry price)} ; ctx: {und, chains:{exp:Chain}, H, vix, spot, psr} */
OD.termAt = function (ctx, N) {
  const pts = Object.values(ctx.chains).filter(c => c && c.N >= 1).map(c => [c.N, c.atm * 100 / ctx.vix]).sort((a, b) => a[0] - b[0]);
  if (!pts.length) return interp(N, OD.TERM.n, OD.TERM.f) * (ctx.vixRatio || 1);
  if (N <= pts[0][0]) return pts[0][1]; return interp(N, pts.map(p => p[0]), pts.map(p => p[1]));
};
OD.legNow = function (l, ctx) { const c = ctx.chains[l.e]; return c.px(l.t, l.k); };
OD.horizon = legs => legs.reduce((a, l) => (!a || l.e < a ? l.e : a), null);

OD.payoffAt = function (legs, F, e) { let v = 0; for (const l of legs) v += l.q * (l.t === 'FUT' ? F : l.t === 'CE' ? Math.max(F - l.k, 0) : Math.max(l.k - F, 0)); return v; };

/* value of the position after `ago` sessions have passed, spot moved by factor mv, VIX by factor vr */
OD.valueAt = function (legs, ctx, passed, mv, vr) {
  let v = 0;
  for (const l of legs) {
    const c = ctx.chains[l.e], F = c.F * mv, Nl = c.N - passed;
    if (l.t === 'FUT') { v += l.q * F; continue; }
    if (Nl <= 1e-9) { v += l.q * (l.t === 'CE' ? Math.max(F - l.k, 0) : Math.max(l.k - F, 0)); continue; }
    const T = Nl / 252, f = passed ? OD.termAt(ctx, Nl) / OD.termAt(ctx, c.N) : 1;
    const beta = Math.min(1.15, 0.75 + 1.2 / Math.sqrt(Nl + 3)), atm = c.atm * f * Math.pow(vr, beta), sq = atm * Math.sqrt(T);
    const e0 = c.iv(l.k) / c.modelIv(l.k), s = Math.max(0.02, atm * OD.ratio(Math.log(l.k / F) / sq, c.smile) * e0);
    v += l.q * price(F, l.k, T, s, l.t === 'CE');
  }
  return v;
};
/* the same, given where the index itself stands: each future sits above it by the part of its premium not yet used up, and by none of it at expiry */
OD.valueIx = (legs, ctx, passed, ix, vr) => legs.reduce((a, l) => { const c = ctx.chains[l.e], left = c.N > 0 ? Math.max(0, 1 - passed / c.N) : 0; return a + OD.valueAt([l], ctx, passed, ix / c.F * Math.pow(c.F / ctx.spot, left), vr); }, 0);

function stats(pl, era) {
  const n = pl.length, s = Float64Array.from(pl).sort(); let m = 0, w = 0; const es = [0, 0, 0, 0, 0], ec = [0, 0, 0, 0, 0];
  for (let i = 0; i < n; i++) { m += pl[i]; if (pl[i] > 0) w++; if (era) { es[era[i]] += pl[i]; ec[era[i]]++; } }
  const k = Math.max(1, Math.floor(n * 0.05)); let t = 0; for (let i = 0; i < k; i++) t += s[i];
  let sv = 0; for (let i = 0; i < n; i++) sv += (pl[i] - m / n) ** 2; return { ev: m / n, sd: Math.sqrt(sv / n), pop: w / n, cvar: t / k, p5: s[k - 1], p50: s[n >> 1], p95: s[n - k], worst: s[0], best: s[n - 1], eras: es.map((x, i) => ec[i] ? x / ec[i] : NaN) };
}
OD.stats = stats;

/* Full evaluation. legs use px = entry price; if opt.fromNow, profit is measured from current prices instead. */
OD.evaluate = function (legs, ctx, opt) {
  opt = opt || {}; const und = ctx.und, u = OD.UND[und], h = OD.horizon(legs), ch = ctx.chains[h], same = legs.every(l => l.e === h);
  const lots = l => l.q * u.lot(l.e), unitsOf = l => u.lot(l.e);
  const now = legs.map(l => ctx.chains[l.e].px(l.t, l.k)), base = legs.map((l, i) => (opt.fromNow || l.px == null ? now[i] : l.px));
  /* money */
  const cost0 = legs.reduce((a, l, i) => a + lots(l) * base[i], 0); /* >0 debit, <0 credit */
  let ent = 0, slipE = 0, detail = { brokerage: 0, stt: 0, txn: 0, gst: 0, other: 0 };
  const opts = legs.filter(l => l.t !== 'FUT');
  if (!opt.noCosts) legs.forEach((l, i) => {
    if (l.t === 'FUT') return; const un = Math.abs(lots(l)), oc = OD.orderCost(Math.sign(l.q), base[i], un, u.exch);
    ent += oc.total; for (const k in detail) detail[k] += oc[k]; slipE += OD.slip(base[i]) * un * (ctx.chains[l.e].slipK || 1);
  });
  const entry = opt.fromNow === 'hold' ? 0 : ent, slip = opt.fromNow === 'hold' || opt.noSlip ? 0 : slipE;
  /* scenario P&L at the first expiry */
  const N = Math.max(ch.N, 0.02), sc = opt.sc || OD.sc(ctx, h, opt.view), M = sc.M, pl = new Float64Array(M);
  const b2 = (OD.CFG.brokerage * (1 + OD.RATES.gst));
  const lg = legs.map(l => ({ t: l.t, k: l.k, w: lots(l), long: l.q > 0 }));
  if (same) {
    const F = ch.F;
    for (let i = 0; i < M; i++) {
      const s = F * sc.m[i]; let v = 0;
      for (let j = 0; j < lg.length; j++) {
        const g = lg[j], p = g.t === 'FUT' ? s : g.t === 'CE' ? (s > g.k ? s - g.k : 0) : (g.k > s ? g.k - s : 0);
        if (p > 0) { v += g.w * p; if (g.t !== 'FUT' && !opt.noCosts) v -= b2 + (g.long ? p * g.w * OD.RATES.sttExercise : 0); }
      }
      pl[i] = v - cost0 - entry - slip;
    }
  } else {
    const nearCost = !opt.noCosts ? legs.reduce((a, l) => a + (l.e !== h && l.t !== 'FUT' ? 1 : 0), 0) : 0;
    for (let i = 0; i < M; i++) {
      let v = 0; const mv = sc.m[i], vr = sc.vr[i];
      for (const l of legs) v += u.lot(l.e) * OD.valueAt([l], ctx, N, mv, vr);
      if (nearCost) for (const l of legs) if (l.e !== h && l.t !== 'FUT') { const p = OD.valueAt([{ ...l, q: 1 }], ctx, N, mv, vr), un = Math.abs(lots(l)); v -= OD.orderCost(-Math.sign(l.q), p, un, u.exch).total + OD.slip(p) * un; }
      pl[i] = v - cost0 - entry - slip;
    }
  }
  const st = stats(pl, sc.era);
  /* exact extremes for one-expiry positions */
  let maxP = null, maxL = null, be = [];
  const expPL = F => legs.reduce((a, l) => a + lots(l) * (l.t === 'FUT' ? F : l.t === 'CE' ? Math.max(F - l.k, 0) : Math.max(l.k - F, 0)), 0) - cost0 - entry - slip;
  if (same) {
    const ks = [...new Set(opts.map(l => l.k))].sort((a, b) => a - b), up = legs.reduce((a, l) => a + (l.t === 'PE' ? 0 : lots(l)), 0), dn = legs.reduce((a, l) => a + (l.t === 'PE' ? -lots(l) : l.t === 'FUT' ? lots(l) : 0), 0);
    const pts = [0.01, ...ks, ks.length ? ks[ks.length - 1] * 3 : ch.F * 3], v = pts.map(expPL), inner = ks.map(expPL).concat(up === 0 && ks.length ? [expPL(ks[ks.length - 1] + 1)] : [], dn === 0 && ks.length ? [expPL(ks[0] - 1)] : []);
    maxP = up > 0 ? Infinity : Math.max(...inner, dn < 0 ? expPL(0.01) : -Infinity); maxL = up < 0 ? -Infinity : Math.min(...inner, dn > 0 ? expPL(0.01) : Infinity);
    if (!ks.length) { maxP = Infinity; maxL = -Infinity; }
    const g = [ch.F * 0.5, ...ks.filter(k => k > ch.F * 0.5 && k < ch.F * 1.5), ch.F * 1.5]; for (let i = 0; i + 1 < g.length; i++) { const a = expPL(g[i]), b = expPL(g[i + 1]); if ((a < 0) !== (b < 0) && a !== b) be.push(g[i] + (g[i + 1] - g[i]) * (0 - a) / (b - a)); }
  } else { maxP = st.best; maxL = st.worst; }
  /* greeks for the whole position, in rupees */
  const G = { d: 0, g: 0, v: 0, th: 0 };
  legs.forEach(l => { const c = ctx.chains[l.e], w = lots(l); if (l.t === 'FUT') { G.d += w; return; } const x = greeks(c.F, l.k, c.T, c.iv(l.k), l.t === 'CE'); G.d += w * x.d; G.g += w * x.g; G.v += w * x.v; G.th += w * x.th; });
  const mg = OD.margin(legs.map(l => { const c = ctx.chains[l.e]; return { t: l.t, k: l.k, q: l.q, F: c.F, T: c.T, iv: l.t === 'FUT' ? 0 : c.iv(l.k), units: unitsOf(l) }; }), { spot: ctx.spot, psr: ctx.psr, expiryDay: ch.N < 1 });
  const debit = Math.max(cost0, 0), short = legs.some(l => l.q < 0 || l.t === 'FUT');
  const cap = short ? Math.max(mg.total, 0) + (cost0 > 0 ? cost0 : 0) : debit;
  return { ...st, maxP, maxL, be, credit: -cost0, entry: ent, slip: slipE, detail, greeks: G, margin: cap, mg, N, h, same, now, unreal: legs.reduce((a, l, i) => a + lots(l) * (now[i] - (l.px == null ? now[i] : l.px)), 0), pl: opt.keep ? pl : null, sc, exitCostNow: legs.reduce((a, l, i) => l.t === 'FUT' ? a : a + OD.orderCost(-Math.sign(l.q), now[i], Math.abs(lots(l)), u.exch).total + OD.slip(now[i]) * Math.abs(lots(l)) * (ctx.chains[l.e].slipK || 1), 0) };
};

/* ---------------------------------------------------------------- strategy library. Strike rules work on any chain, live or past.
   d: pick by delta; s: distance from the forward in expected moves (sd); w:[leg, x]: x expected moves beyond another leg; k0: at the money */
const L = (t, q, o) => ({ t, q, ...o });
OD.LIB = [
  { id: 'straddle_s', n: 'Short straddle', view: 'neutral', risk: 'open', legs: () => [L('PE', -1, { s: 0 }), L('CE', -1, { s: 0 })], v: [{}] },
  { id: 'strangle_s', n: 'Short strangle', view: 'neutral', risk: 'open', legs: p => [L('PE', -1, { d: p.d }), L('CE', -1, { d: p.d })], v: [{ d: .30 }, { d: .20 }, { d: .10 }] },
  { id: 'ironfly', n: 'Iron fly', view: 'neutral', risk: 'defined', legs: p => [L('PE', 1, { w: [1, -p.w] }), L('PE', -1, { s: 0 }), L('CE', -1, { s: 0 }), L('CE', 1, { w: [2, p.w] })], v: [{ w: 1 }, { w: 1.5 }, { w: 2 }] },
  { id: 'condor', n: 'Iron condor', view: 'neutral', risk: 'defined', legs: p => [L('PE', 1, { w: [1, -p.w] }), L('PE', -1, { d: p.d }), L('CE', -1, { d: p.d }), L('CE', 1, { w: [2, p.w] })], v: [{ d: .30, w: .5 }, { d: .30, w: 1 }, { d: .20, w: .5 }, { d: .20, w: 1 }, { d: .10, w: .75 }] },
  { id: 'bullput', n: 'Bull put spread', view: 'bullish', risk: 'defined', legs: p => [L('PE', 1, { w: [1, -p.w] }), L('PE', -1, { d: p.d })], v: [{ d: .40, w: 1 }, { d: .30, w: .5 }, { d: .30, w: 1 }, { d: .20, w: .75 }] },
  { id: 'bearcall', n: 'Bear call spread', view: 'bearish', risk: 'defined', legs: p => [L('CE', -1, { d: p.d }), L('CE', 1, { w: [0, p.w] })], v: [{ d: .40, w: 1 }, { d: .30, w: .5 }, { d: .30, w: 1 }, { d: .20, w: .75 }] },
  { id: 'put_s', n: 'Short put', view: 'bullish', risk: 'open', legs: p => [L('PE', -1, { d: p.d })], v: [{ d: .30 }, { d: .20 }] },
  { id: 'call_s', n: 'Short call', view: 'bearish', risk: 'open', legs: p => [L('CE', -1, { d: p.d })], v: [{ d: .30 }, { d: .20 }] },
  { id: 'lizard', n: 'Jade lizard', view: 'bullish', risk: 'open', legs: p => [L('PE', -1, { d: p.d }), L('CE', -1, { d: p.d }), L('CE', 1, { w: [1, p.w] })], v: [{ d: .30, w: .5 }, { d: .20, w: .5 }] },
  { id: 'rlizard', n: 'Reverse lizard', view: 'bearish', risk: 'open', legs: p => [L('PE', 1, { w: [1, -p.w] }), L('PE', -1, { d: p.d }), L('CE', -1, { d: p.d })], v: [{ d: .30, w: .5 }, { d: .20, w: .5 }] },
  { id: 'cratio', n: 'Call ratio 1x2', view: 'mild up', risk: 'open', legs: p => [L('CE', 1, { s: p.a }), L('CE', -2, { s: p.b })], v: [{ a: 0, b: 1 }, { a: .5, b: 1.5 }] },
  { id: 'pratio', n: 'Put ratio 1x2', view: 'mild down', risk: 'open', legs: p => [L('PE', 1, { s: -p.a }), L('PE', -2, { s: -p.b })], v: [{ a: 0, b: 1 }, { a: .5, b: 1.5 }] },
  { id: 'cbwb', n: 'Broken-wing call fly', view: 'mild up', risk: 'defined', legs: p => [L('CE', 1, { s: p.a }), L('CE', -2, { s: p.b }), L('CE', 1, { s: p.c })], v: [{ a: .25, b: 1, c: 2.25 }, { a: 0, b: 1, c: 2.5 }] },
  { id: 'pbwb', n: 'Broken-wing put fly', view: 'mild down', risk: 'defined', legs: p => [L('PE', 1, { s: -p.a }), L('PE', -2, { s: -p.b }), L('PE', 1, { s: -p.c })], v: [{ a: .25, b: 1, c: 2.25 }, { a: 0, b: 1, c: 2.5 }] },
  { id: 'cfly', n: 'Call butterfly', view: 'mild up', risk: 'defined', legs: p => [L('CE', 1, { s: p.a }), L('CE', -2, { s: p.b }), L('CE', 1, { s: p.c })], v: [{ a: -1, b: 0, c: 1 }, { a: 0, b: .75, c: 1.5 }] },
  { id: 'pfly', n: 'Put butterfly', view: 'mild down', risk: 'defined', legs: p => [L('PE', 1, { s: -p.a }), L('PE', -2, { s: -p.b }), L('PE', 1, { s: -p.c })], v: [{ a: 0, b: .75, c: 1.5 }] },
  { id: 'bullcall', n: 'Bull call spread', view: 'bullish', risk: 'defined', legs: p => [L('CE', 1, { s: p.a }), L('CE', -1, { s: p.b })], v: [{ a: 0, b: 1 }, { a: .5, b: 1.5 }] },
  { id: 'bearput', n: 'Bear put spread', view: 'bearish', risk: 'defined', legs: p => [L('PE', 1, { s: -p.a }), L('PE', -1, { s: -p.b })], v: [{ a: 0, b: 1 }, { a: .5, b: 1.5 }] },
  { id: 'call_l', n: 'Long call', view: 'bullish', risk: 'defined', legs: p => [L('CE', 1, { d: p.d })], v: [{ d: .50 }, { d: .30 }] },
  { id: 'put_l', n: 'Long put', view: 'bearish', risk: 'defined', legs: p => [L('PE', 1, { d: p.d })], v: [{ d: .50 }, { d: .30 }] },
  { id: 'straddle_l', n: 'Long straddle', view: 'big move', risk: 'defined', legs: () => [L('PE', 1, { s: 0 }), L('CE', 1, { s: 0 })], v: [{}] },
  { id: 'strangle_l', n: 'Long strangle', view: 'big move', risk: 'defined', legs: p => [L('PE', 1, { d: p.d }), L('CE', 1, { d: p.d })], v: [{ d: .30 }] },
  { id: 'ccal', n: 'Call calendar', view: 'neutral', risk: 'defined', cal: true, legs: p => [L('CE', -1, { s: p.a }), L('CE', 1, { x: 1, same: 0 })], v: [{ a: 0 }, { a: .5 }] },
  { id: 'pcal', n: 'Put calendar', view: 'neutral', risk: 'defined', cal: true, legs: p => [L('PE', -1, { s: -p.a }), L('PE', 1, { x: 1, same: 0 })], v: [{ a: 0 }, { a: .5 }] },
  { id: 'dcal', n: 'Double calendar', view: 'neutral', risk: 'defined', cal: true, legs: p => [L('PE', -1, { d: p.d }), L('CE', -1, { d: p.d }), L('PE', 1, { x: 1, same: 0 }), L('CE', 1, { x: 1, same: 1 })], v: [{ d: .30 }, { d: .20 }] },
  { id: 'cback', n: 'Call backspread', view: 'big up move', risk: 'defined', legs: p => [L('CE', -1, { s: 0 }), L('CE', 2, { s: p.b })], v: [{ b: 1 }] },
  { id: 'pback', n: 'Put backspread', view: 'big down move', risk: 'defined', legs: p => [L('PE', -1, { s: 0 }), L('PE', 2, { s: -p.b })], v: [{ b: 1 }] }
];
OD.byId = id => OD.LIB.find(x => x.id === id);
OD.vname = function (s, p) { const a = []; if (p.d && !['straddle_s'].includes(s.id)) a.push(Math.round(p.d * 100) + 'Δ'); if (p.w) a.push(p.w + 'σ wings'); if (p.a != null && p.b == null) a.push(p.a ? p.a + 'σ out' : 'ATM'); if (p.b != null) a.push([p.a, p.b, p.c].filter(x => x != null).join('/') + 'σ'); return a.join(', '); };

/* resolve strike rules on a chain -> [{t,k,q,px}] or null when a needed strike did not trade */
OD.pick = function (rules, ch, far) {
  const ks = ch.strikes(); if (ks.length < 4) return null; const out = [];
  const near = (x, ok) => { let b = null, bd = Infinity; for (const k of ks) if (!ok || ok(k)) { const d = Math.abs(k - x); if (d < bd) { bd = d; b = k; } } return [b, bd]; };
  const rank = r => r.x ? 2 : r.w ? 1 : 0, todo = rules.map((r, i) => [r, i]).sort((a, b) => rank(a[0]) - rank(b[0]));
  for (const [r, i] of todo) {
    let k = null;
    if (r.x) {
      if (!far) return null; const want = r.same != null ? out[r.same].k : far.F * Math.exp((r.s || 0) * far.atm * Math.sqrt(far.T));
      for (const s of far.strikes()) if (k == null || Math.abs(s - want) < Math.abs(k - want)) k = s;
      if (k == null || Math.abs(k - want) > far.step * 1.01) return null;
      out[i] = { t: r.t, k, q: r.q, px: far.px(r.t, k), e: far.exp, x: 1 }; continue;
    }
    if (r.d != null) {
      let bd = Infinity; for (const s of ks) { if (r.d < .45 && (r.t === 'CE') !== (s >= ch.F)) continue; const x = Math.abs(Math.abs(ch.delta(r.t, s)) - r.d); if (x < bd) { bd = x; k = s; } }
      if (k == null || bd > .06) return null;
    } else {
      const x = r.s != null ? ch.F * Math.exp(r.s * ch.atm * Math.sqrt(ch.T)) : out[r.w[0]].k + r.w[1] * ch.sd, dir = r.w ? Math.sign(r.w[1]) : 0;
      const [b, bd] = near(x, dir ? s => (s - out[r.w[0]].k) * dir > 0 : null); k = b; if (k == null || bd > Math.max(1.6 * ch.step, .3 * ch.sd)) return null;
    }
    out[i] = { t: r.t, k, q: r.q, px: ch.px(r.t, k), e: ch.exp };
  }
  /* same-type legs must stay on distinct strikes: push the farther one out a notch if rounding merged them */
  for (let i = 0; i < out.length; i++) for (let j = 0; j < i; j++) {
    const a = out[i], b = out[j]; if (a.t !== b.t || a.k !== b.k || !!a.x !== !!b.x) continue;
    if (rules[i].s == null || rules[j].s == null || a.x || rules[i].s === rules[j].s) return null;
    const dir = Math.sign(rules[i].s - rules[j].s), n = ks.filter(k => (k - a.k) * dir > 0).sort((p, q) => Math.abs(p - a.k) - Math.abs(q - a.k))[0];
    if (n == null || Math.abs(n - a.k) > 2.1 * ch.step || out.some((o, z) => z !== i && o.t === a.t && o.k === n && !o.x)) return null;
    out[i] = { ...a, k: n, px: ch.px(a.t, n) };
  }
  return out;
};

/* ---------------------------------------------------------------- real-price database and backtester */
OD.loadDB = function (recs, meta) {
  const b64 = s => { if (typeof atob === 'function') { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Uint16Array(u.buffer); } const b = Buffer.from(s, 'base64'); return new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
  const db = { ...meta, r: recs.map(r => ({ e: r.e, i: r.i, m: r.m, by: {}, raw: r.x })) };
  for (const r of db.r) for (const x of r.raw) r.by[x[1]] = { x, c: null };
  db.chain = function (r, N) { const g = r.by[N]; if (!g) return null; if (!g.c) { const x = g.x, a = b64(x[6]), o = new Float32Array(a.length); for (let i = 0; i < a.length; i++) o[i] = a[i] * .05; g.c = new Chain({ F: x[2] / 10, N: x[1], atm: x[3] / 1e4, k0: x[4], step: x[5], otm: o, i: x[0], exp: r.e }); } return g.c; };
  return db;
};

/* spec: {rules | fn(chain)->legs, N, m: 'w' all expiries | 'm' monthly only, exitN: sessions left at exit (0 = expiry), tp: share of max credit/debit gain, sl: multiple, filter(entry)->bool}
   All rupee figures are restated at today's index level and today's lot, costs at today's rates. */
OD.backtest = function (db, H, spec, o) {
  o = o || {}; const ref = o.ref || H.c[H.n - 1], lot = o.lot || 65, exch = 'NSE', tr = []; let skip = 0;
  const settle = r => db.settle ? db.settle[r.e] : H.c[r.i], cal = spec.rules.some(x => x.x);
  for (let ri = 0; ri < db.r.length; ri++) {
    const r = db.r[ri]; if (spec.m === 'm' && !r.m) continue; if (o.from && r.e < o.from) continue; if (o.to && r.e > o.to) continue;
    const ch = db.chain(r, spec.N); if (!ch) { skip++; continue; }
    let rf = null, gap = 0, far = null;
    if (cal) { for (let j = ri + 1; j < db.r.length; j++) if (spec.m !== 'm' || db.r[j].m) { rf = db.r[j]; break; } if (rf) { gap = rf.i - r.i; far = db.chain(rf, spec.N + gap); } if (!far || !db.chain(rf, gap)) { skip++; continue; } }
    const at = (l, N) => { const c = l.x ? db.chain(rf, N + gap) : db.chain(r, N); return c ? c.px(l.t, l.k) : null; };
    const i0 = ch.i, vix = H.v[i0]; const legs = OD.pick(spec.rules, ch, far); if (!legs) { skip++; continue; }
    if (spec.filter && !spec.filter({ ch, i: i0, vix, H, r })) continue;
    const sc = ref / ch.F, un = lot * (o.lots || 1); let cost0 = 0, chg = 0, d0 = 0, Sx = null; for (const l of legs) d0 += l.q * (l.x ? far : ch).delta(l.t, l.k);
    for (const l of legs) { cost0 += l.q * l.px; const p = l.px * sc, a = Math.abs(l.q) * un; chg += OD.orderCost(Math.sign(l.q), p, a, exch).total + OD.slip(p) * a; }
    /* reference size for targets and stops: credit received, or debit paid */
    const base = Math.abs(cost0) || 1; let exitV = null, xN = 0, why = 'expiry', path = [];
    for (let N = spec.N - 1; N >= 1; N--) {
      if (!(spec.tp || spec.sl || spec.exitN || o.path)) break;
      let v = 0, ok = !!db.chain(r, N); if (ok) for (const l of legs) { const p = at(l, N); if (p == null) { ok = false; break; } v += l.q * p; } if (!ok) continue; const pl = v - cost0;
      if (o.path) path.push([N, pl * sc * un]);
      if (spec.tp && pl >= spec.tp * base) { exitV = v; xN = N; why = 'target'; break; }
      if (spec.sl && pl <= -spec.sl * base) { exitV = v; xN = N; why = 'stop'; break; }
      if (spec.exitN && N <= spec.exitN) { exitV = v; xN = N; why = 'time'; break; }
    }
    if (exitV != null) { Sx = db.chain(r, xN).F; for (const l of legs) { const p = at(l, xN) * sc, a = Math.abs(l.q) * un; chg += OD.orderCost(-Math.sign(l.q), p, a, exch).total + OD.slip(p) * a; } }
    else {
      const S = settle(r); if (!(S > 0)) { skip++; continue; } exitV = 0; Sx = S;
      for (const l of legs) { if (l.x) { const p = db.chain(rf, gap).px(l.t, l.k), a = Math.abs(l.q) * un; exitV += l.q * p; chg += OD.orderCost(-Math.sign(l.q), p * sc, a, exch).total + OD.slip(p * sc) * a; continue; } const p = l.t === 'CE' ? Math.max(S - l.k, 0) : Math.max(l.k - S, 0); exitV += l.q * p; if (p > 0) { chg += OD.CFG.brokerage * (1 + OD.RATES.gst); if (l.q > 0) chg += p * sc * l.q * un * OD.RATES.sttExercise; } }
    }
    const g = (exitV - cost0) * sc * un, wid = cal ? Math.max(cost0, 0) : OD.maxLossPts(legs, cost0);
    tr.push({ e: r.e, d: H.d[i0], i: i0, legs, S0: ch.F, vix, f: ch.atm * 100 / vix, credit: -cost0 * sc * un, gross: g, chg, net: g - chg, hn: g - chg - d0 * (Sx - ch.F) * sc * un, why, xN, sd: ch.sd * sc * un, risk: wid == null ? null : wid * sc * un, path, y: +r.e.slice(0, 4) });
  }
  return { tr, skip };
};
OD.maxLossPts = function (legs, cost0) { let up = 0, dn = 0; for (const l of legs) { if (l.t === 'CE') up += l.q; if (l.t === 'PE') dn += l.q; } if (up < 0 || dn < 0) return null; const ks = legs.map(l => l.k); let w = Infinity; for (const k of [...ks, Math.max(...ks) + 1, Math.min(...ks) - 1]) w = Math.min(w, OD.payoffAt(legs, k)); return cost0 - w; };

OD.summary = function (tr) {
  const n = tr.length; if (!n) return { n: 0 }; const x = tr.map(t => t.net); let s = 0, w = 0, gp = 0, gl = 0, pk = 0, dd = 0, eq = 0, chg = 0, gr = 0;
  for (const t of tr) { s += t.net; gr += t.gross; chg += t.chg; if (t.net > 0) { w++; gp += t.net; } else gl -= t.net; eq += t.net; pk = Math.max(pk, eq); dd = Math.min(dd, eq - pk); }
  const m = s / n, sd = Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, n - 1)), srt = x.slice().sort((a, b) => a - b), k = Math.max(1, Math.round(n * .05));
  const cut = Math.floor(n * .7), sum = a => a.reduce((p, q) => p + q, 0),  last = tr.slice(-26);
  return { n, total: s, avg: m, avgH: sum(tr.map(t => t.hn)) / n, gross: gr, charges: chg, win: w / n, pf: gl ? gp / gl : Infinity, dd, worst: srt[0], best: srt[n - 1], sd, t: sd ? m / sd * Math.sqrt(n) : 0, cvar: sum(srt.slice(0, k)) / k, is: sum(x.slice(0, cut)) / cut, oos: sum(x.slice(cut)) / (n - cut), isTot: sum(x.slice(0, cut)), oosTot: sum(x.slice(cut)), last26: sum(last.map(t => t.net)), n26: last.length };
};
/* status label: does it hold up in the first 70%, the unseen last 30% and the latest 26 expiries? */
OD.status = function (s) { if (!s.n || s.n < 20) return 'thin'; const a = s.isTot > 0, b = s.oosTot > 0, c = s.last26 > 0; if (a && b && c) return 'working'; if (a && b) return 'cooling'; if (b && c) return 'new'; if (a) return 'faded'; return 'losing'; };

/* Monte Carlo on trade order: resample blocks of 4 trades, report the spread of outcomes and drawdowns */
OD.monteCarlo = function (tr, runs, len, seed) {
  let a = seed || 7; const rnd = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const x = tr.map(t => t.net), n = x.length, L = len || n, tot = [], dds = [];
  for (let r = 0; r < runs; r++) { let eq = 0, pk = 0, dd = 0, c = 0; while (c < L) { const s = Math.floor(rnd() * Math.max(1, n - 3)); for (let j = 0; j < 4 && c < L; j++, c++) { eq += x[(s + j) % n]; if (eq > pk) pk = eq; if (eq - pk < dd) dd = eq - pk; } } tot.push(eq); dds.push(dd); }
  tot.sort((p, q) => p - q); dds.sort((p, q) => p - q); const q = (v, p) => v[Math.min(v.length - 1, Math.floor(p * v.length))];
  return { p5: q(tot, .05), p50: q(tot, .5), p95: q(tot, .95), dd50: q(dds, .5), dd95: q(dds, .05), loss: tot.filter(v => v < 0).length / runs };
};

root.OD = OD; if (typeof module !== 'undefined') module.exports = OD;
})(typeof window !== 'undefined' ? window : globalThis);
