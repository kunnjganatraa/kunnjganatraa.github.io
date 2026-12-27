/* Options desk: drawing. Every chart is an SVG drawn at the width it is shown at. Needs engine.js, doctor.js, desk.js. */
(function () {
'use strict';
const OD = window.OD, C = {}, NS = 'http://www.w3.org/2000/svg';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const grp = (x, d) => { const n = Math.abs(x).toFixed(d || 0).split('.'), a = n[0].length > 3 ? n[0].slice(0, -3).replace(/\B(?=(\d\d)+(?!\d))/g, ',') + ',' + n[0].slice(-3) : n[0]; return (x < 0 ? '−' : '') + a + (n[1] ? '.' + n[1] : ''); };
const rs = x => x == null || isNaN(x) ? 'n/a' : !isFinite(x) ? 'No limit' : (x < -0.5 ? '−\u2060' : '') + '₹' + grp(Math.abs(Math.round(x)));
const rsK = x => { if (x == null || isNaN(x)) return 'n/a'; if (!isFinite(x)) return 'No limit'; const a = Math.abs(x), s = x < -0.5 ? '−\u2060' : ''; return a >= 1e7 ? s + '₹' + (a / 1e7).toFixed(2) + '\u00a0cr' : a >= 99500 ? s + '₹' + (a / 1e5).toFixed(2) + '\u00a0L' : s + '₹' + grp(Math.round(a)); };
const sgn = x => (x > 0.5 ? '+\u2060' : '') + rs(x), sgnK = x => (x > 0.5 ? '+\u2060' : '') + rsK(x);
const pc = (x, d) => (x < 0 ? '−' : '') + Math.abs(x * 100).toFixed(d == null ? 0 : d) + '%';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const day = (e, o) => { if (!e) return ''; const [y, m, d] = e.split('-').map(Number); o = o || {}; return (o.dow ? DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] + ' ' : '') + d + ' ' + MON[m - 1] + (o.year ? ' ' + y : ''); };
Object.assign(C, { esc, grp, rs, rsK, sgn, sgnK, pc, day, MON });

/* draw now and again whenever the width changes */
const seen = new Map(), ro = new ResizeObserver(es => { for (const e of es) { const m = seen.get(e.target), w = Math.round(e.contentRect.width); if (m && w && w !== m.w) { m.w = w; m.fn(w); } } });
C.mount = (el, fn) => { if (!el) return; const w = Math.round(el.clientWidth) || 328; seen.set(el, { fn, w }); fn(w); ro.unobserve(el); ro.observe(el); };
C.gc = () => { for (const el of seen.keys()) if (!el.isConnected) { ro.unobserve(el); seen.delete(el); } };

const nice = (span, n) => { const r = span / n, p = Math.pow(10, Math.floor(Math.log10(r))), f = r / p; return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p; };
const T = (x, y, s, o) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}"${o && o.a ? ` text-anchor="${o.a}"` : ''}${o && o.c ? ` class="${o.c}"` : ''}>${esc(s)}</text>`;

/* the strike scale: small ticks at every strike, tall ones where a label fits */
function scale(ctx, lo, hi, w, y, X, o) {
  const st = ctx.step, px = w / ((hi - lo) / st); let small = st; while (w / ((hi - lo) / small) < 5) small *= 2;
  let lab = [100, 200, 250, 500, 1000, 2000, 2500, 5000].find(s => s % small === 0 && w / ((hi - lo) / s) >= 58) || 5000, s = '';
  for (let k = Math.ceil(lo / small) * small; k <= hi; k += small) { const big = k % lab === 0, mid = k % (lab / 2) === 0; s += `<line class="tick" x1="${X(k).toFixed(1)}" x2="${X(k).toFixed(1)}" y1="${y}" y2="${y + (big ? 13 : mid ? 9 : 5)}"/>`; if (big && X(k) > 20 && X(k) < w - 20) s += T(X(k), y + 28, grp(k), { a: 'middle', c: 'lab' }); }
  return `<line class="rule" x1="0" x2="${w}" y1="${y}" y2="${y}"/>` + s;
}
const needle = (x, y0, y1, txt, w) => { const tw = txt.length * 7.6 + 14, tx = Math.min(Math.max(x - tw / 2, 0), w - tw); return `<g class="needle"><line x1="${x}" x2="${x}" y1="${y0 + 22}" y2="${y1}"/><path d="M${x - 6} ${y1 + 9}L${x + 6} ${y1 + 9}L${x} ${y1 - 1}Z"/><rect x="${tx}" y="${y0}" width="${tw}" height="22" rx="3"/>${T(tx + tw / 2, y0 + 15.5, txt, { a: 'middle' })}</g>`; };

/* where the index landed in the past, against what option prices imply, standing on the strike scale */
C.odds = function (el, ctx, exp, o) {
  const ch = ctx.chains[exp], F = ch.F, sd = ch.sd, sc = OD.sc(ctx, exp), reach = OD.reach(ctx.H, ch.N, ctx.vixEq), like = o.like ? Array.from(sc.m).filter((_, i) => o.like(sc.idx[i])) : null, src = like && like.length > 150 ? like : sc.m; let cur = null;
  const lo = F - 3.15 * sd, hi = F + 3.15 * sd;
  const draw = w => {
    const H = o.h || 250, top = 30, base = H - 44, X = k => (k - lo) / (hi - lo) * w; let st = ch.step; while (w / ((hi - lo) / st) < 7) st *= 2;
    const b0 = Math.floor(lo / st) * st, n = Math.ceil((hi - b0) / st), hb = new Float64Array(n), ib = new Float64Array(n);
    for (const m of src) { const i = Math.floor((F * m - b0) / st); if (i >= 0 && i < n) hb[i] += 1 / src.length; }
    if (src !== sc.m) for (let z = 0; z < 2; z++) { const q = Float64Array.from(hb); for (let i = 1; i < n - 1; i++) hb[i] = .25 * q[i - 1] + .5 * q[i] + .25 * q[i + 1]; }
    const dig = k => { const d = F * .0004; return Math.min(1, Math.max(0, (ch.model('CE', k - d) - ch.model('CE', k + d)) / (2 * d))); }; let p0 = dig(b0); for (let i = 0; i < n; i++) { const p1 = dig(b0 + (i + 1) * st); ib[i] = Math.max(0, p0 - p1); p0 = p1; }
    /* the smile is fitted in straight pieces, so smooth its kinks over neighbouring strikes */
    for (let z = 0; z < 2; z++) { const q = Float64Array.from(ib); for (let i = 1; i < n - 1; i++) ib[i] = .25 * q[i - 1] + .5 * q[i] + .25 * q[i + 1]; }
    const mx = Math.max(...hb, ...ib) * 1.08, Y = v => base - v / mx * (base - top - 26), bw = w / ((hi - lo) / st);
    const z0 = o.zone ? o.zone[0] : F - sd, z1 = o.zone ? o.zone[1] : F + sd; let s = `<rect class="band" x="${X(z0)}" y="${top + 4}" width="${X(z1) - X(z0)}" height="${base - top - 4}"/>`;
    for (let i = 0; i < n; i++) { const x = X(b0 + i * st), y = Y(hb[i]); if (hb[i] > 0) s += `<rect class="bar" x="${(x + 1).toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${(base - y).toFixed(1)}"/>`; }
    s += `<path class="line-b" d="${Array.from(ib, (v, i) => (i ? 'L' : 'M') + X(b0 + (i + .5) * st).toFixed(1) + ' ' + Y(v).toFixed(1)).join('')}"/>`;
    const wall = (k, t, a) => k > lo && k < hi ? `<line class="wall" x1="${X(k)}" x2="${X(k)}" y1="${top + 26}" y2="${base}"/>${T(X(k) + (a === 'start' ? 5 : -5), top + 38, t, { a, c: 'lab' })}${T(X(k) + (a === 'start' ? 5 : -5), top + 54, grp(k), { a, c: 'lab strong' })}` : '';
    if (ch.putWall) s += wall(ch.putWall, 'Put wall', X(ch.putWall) > 66 ? 'end' : 'start'); if (ch.callWall) s += wall(ch.callWall, 'Call wall', X(ch.callWall) < w - 66 ? 'start' : 'end');
    s += scale(ch, lo, hi, w, base, X) + needle(X(ctx.spot), 2, base, grp(ctx.spot, 0), w);
    if (cur != null) { const x = X(cur); s += `<line class="cursor" x1="${x}" x2="${x}" y1="${top}" y2="${base + 13}"/><circle class="cursor-dot" cx="${x}" cy="${base}" r="4"/>`; }
    el.innerHTML = `<svg width="${w}" height="${H}" viewBox="0 0 ${w} ${H}" role="img" aria-label="Where ${esc(OD.UND[ctx.und].name)} landed in past stretches of the same length, on the strike scale">${s}</svg>`;
  };
  C.mount(el, draw);
  const at = e => { const r = el.getBoundingClientRect(), k = Math.round((lo + (e.clientX - r.left) / r.width * (hi - lo)) / ch.step) * ch.step; if (k !== cur) { cur = k; draw(Math.round(el.clientWidth)); const q = OD.odds(ctx, exp, k, sc), up = k >= F; if (src !== sc.m) { let g = 0; for (const m of src) if (F * m > k) g++; q.hist = (g + o.pull * q.hist) / (src.length + o.pull); } o.read({ k, up, hist: up ? q.hist : 1 - q.hist, priced: up ? q.priced : 1 - q.priced, touch: OD.touch(reach, F, k) }); } };
  drag(el, at);
};
/* press or slide along a chart without blocking the page's own vertical scroll */
function drag(el, at) { let on = false; el.onpointerdown = e => { if (e.target.closest('[data-pin]')) return; on = true; at(e); }; el.onpointermove = e => { if (!el.dataset.pull && (on || e.pointerType === 'mouse')) at(e); }; el.onpointerup = el.onpointercancel = el.onpointerleave = () => { on = false; }; }

/* profit and loss, standing on the same scale, with the legs as pins that can be dragged */
C.payoff = function (el, ctx, legs, r, o) {
  const h = r.h, ch = ctx.chains[h], F = ch.F, sd = ch.sd, u = OD.UND[ctx.und], ks = legs.map(l => l.k), lo = Math.min(F - 2.6 * sd, Math.min(...ks) - .45 * sd), hi = Math.max(F + 2.6 * sd, Math.max(...ks) + .45 * sd), G = 72; let cur = null, cost, xs, eY;
  const val = (f, p, vr) => legs.reduce((a, l) => a + u.lot(l.e) * (OD.valueIx([l], ctx, p, f, vr) - l.q * l.px), 0) - cost;
  const prep = () => { cost = r.entry + r.slip; xs = [...new Set([...Array.from({ length: G + 1 }, (_, i) => lo + (hi - lo) * i / G), ...legs.map(l => l.k).filter(k => k > lo && k < hi)])].sort((a, b) => a - b); eY = xs.map(f => val(f, ch.N, 1)); }; prep();
  const draw = w => {
    const passed = Math.min(o.passed || 0, ch.N), tY = passed >= ch.N ? null : xs.map(f => val(f, passed, o.vr || 1)), H = o.h || 290, top = 28, rows = pinRows(w), base = H - 40 - rows.n * 26, X = k => (k - lo) / (hi - lo) * w;
    let mn = Math.min(0, ...eY), mx = Math.max(0, ...eY); if (tY) { mn = Math.min(mn, ...tY); mx = Math.max(mx, ...tY); } const pad = (mx - mn) * .1 || 1; mn -= pad; mx += pad * 1.1; const Y = v => top + (mx - v) / (mx - mn) * (base - top), z = Y(0), P = a => a.map((v, i) => (i ? 'L' : 'M') + X(xs[i]).toFixed(1) + ' ' + Y(v).toFixed(1)).join(''), id = 'p' + (C._n = (C._n || 0) + 1);
    /* faint bars: how often the index finishes in each zone */
    let st = ch.step; while (w / ((hi - lo) / st) < 7) st *= 2; const b0 = Math.floor(lo / st) * st, n = Math.ceil((hi - b0) / st), hb = new Float64Array(n); for (const m of r.sc.m) { const i = Math.floor((F * m - b0) / st); if (i >= 0 && i < n) hb[i]++; } const hm = Math.max(...hb), bw = w / ((hi - lo) / st);
    let s = `<defs><clipPath id="${id}u"><rect x="0" y="0" width="${w}" height="${Math.max(0, z)}"/></clipPath><clipPath id="${id}d"><rect x="0" y="${z}" width="${w}" height="${H}"/></clipPath></defs>`;
    for (let i = 0; i < n; i++) { const y = hb[i] / hm * (base - top) * .42; s += `<rect class="ghost" x="${(X(b0 + i * st) + 1).toFixed(1)}" y="${(base - y).toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${y.toFixed(1)}"/>`; }
    const area = P(eY) + `L${w} ${z}L0 ${z}Z`; s += `<path class="up" clip-path="url(#${id}u)" d="${area}"/><path class="dn" clip-path="url(#${id}d)" d="${area}"/><line class="zero" x1="0" x2="${w}" y1="${z}" y2="${z}"/>`;
    if (tY) s += `<path class="line-b" d="${P(tY)}"/>`; s += `<path class="line-i" d="${P(eY)}"/>`;
    /* direct labels for the best and worst level in view */
    const imx = eY.indexOf(Math.max(...eY)), imn = eY.indexOf(Math.min(...eY)), lb = (i, up) => { const x = Math.min(Math.max(X(xs[i]), 44), w - 44); return T(x, Y(eY[i]) + (up ? -7 : 17), sgnK(eY[i]), { a: 'middle', c: 'lab strong halo' }); };
    if (eY[imx] > 0) s += lb(imx, true); if (eY[imn] < 0) { const left = X(xs[imn]) < w / 2; s += T(left ? 4 : w - 4, Math.min(base - 8, Y(eY[imn]) - 7), sgnK(eY[imn]), { a: left ? 'start' : 'end', c: 'lab strong halo' }); }
    s += scale(ch, lo, hi, w, base, X); for (const b of r.be) if (b > lo && b < hi) s += `<circle class="be" cx="${X(b)}" cy="${z}" r="4.5"/>`;
    s += needle(X(ctx.spot), 0, base, grp(ctx.spot, 0), w);
    if (cur != null) { const x = X(cur); s += `<line class="cursor" x1="${x}" x2="${x}" y1="${top}" y2="${base + 13}"/><circle class="cursor-dot" cx="${x}" cy="${Y(val(cur, ch.N, 1))}" r="4"/>`; }
    for (const p of rows.p) { const x = X(p.l.k), y = base + 36 + p.row * 26, txt = (p.l.q < 0 ? '−' : '+') + (Math.abs(p.l.q) > 1 ? Math.abs(p.l.q) : '') + (p.l.t === 'CE' ? 'C' : 'P'), pw = Math.max(30, txt.length * 9 + 12); s += `<g class="pin ${p.l.q < 0 ? 'sell' : 'buy'}" data-pin="${p.i}"${o.move ? ' tabindex="0" role="slider" aria-label="' + (p.l.q < 0 ? 'Sold ' : 'Bought ') + p.l.k + (p.l.t === 'CE' ? ' call' : ' put') + '" aria-valuenow="' + p.l.k + '"' : ''}><rect class="hit" x="${x - 24}" y="${y - 12}" width="48" height="40"/><line x1="${x}" x2="${x}" y1="${base}" y2="${y}"/><rect class="pill" x="${x - pw / 2}" y="${y}" width="${pw}" height="22" rx="3"/>${T(x, y + 15.5, txt, { a: 'middle' })}</g>`; }
    el.innerHTML = `<svg width="${w}" height="${H}" viewBox="0 0 ${w} ${H}" role="img" aria-label="Profit and loss at each index level on expiry">${s}</svg>`;
  };
  function pinRows(w) { const X = k => (k - lo) / (hi - lo) * w, p = legs.map((l, i) => ({ l, i })).sort((a, b) => a.l.k - b.l.k || (a.l.t < b.l.t ? 1 : -1)), last = []; for (const q of p) { let r = 0; while (last[r] != null && X(q.l.k) - last[r] < 46) r++; q.row = r; last[r] = X(q.l.k); } return { p, n: Math.max(1, last.length) }; }
  C.mount(el, draw);
  const say = k => o.read && o.read({ k, exp: val(k, ch.N, 1), mid: val(k, Math.min(o.passed || 0, ch.N), o.vr || 1) });
  drag(el, e => { const b = el.getBoundingClientRect(), k = Math.round((lo + (e.clientX - b.left) / b.width * (hi - lo)) / ch.step) * ch.step; if (k !== cur) { cur = k; draw(Math.round(el.clientWidth)); say(k); } });
  if (o.move) {
    let pin = null, sx = 0, k0 = 0, last = 0; const step = ctx.chains[legs[0].e].step;
    const down = e => { const g = e.target.closest('[data-pin]'); if (!g) return; pin = +g.dataset.pin; sx = e.clientX; k0 = last = legs[pin].k; el.dataset.pull = 1; el.setPointerCapture(e.pointerId); e.preventDefault(); };
    const mv = e => { if (pin == null) return; const b = el.getBoundingClientRect(), k = Math.round((k0 + (e.clientX - sx) / b.width * (hi - lo)) / step) * step; if (k !== last && k > lo && k < hi) { last = k; const n = o.live && o.live(pin, k); if (n) { legs = n.legs; r = n.r; cur = null; prep(); draw(Math.round(el.clientWidth)); } o.move(pin, k, false, n); } };
    const up = () => { if (pin == null) return; const p = pin; pin = null; delete el.dataset.pull; if (last !== k0) o.move(p, last, true); };
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.onkeydown = e => { const g = e.target.closest('[data-pin]'); if (g && /Arrow(Left|Right)/.test(e.key)) { e.preventDefault(); o.move(+g.dataset.pin, legs[+g.dataset.pin].k + (e.key === 'ArrowRight' ? step : -step), true); } };
  }
};

/* the shape of a payoff, small */
C.glyph = function (legs, F, sd, w, h) {
  w = w || 64; h = h || 34; const lo = F - 2.1 * sd, hi = F + 2.1 * sd, xs = [...new Set([lo, hi, ...legs.map(l => l.k).filter(k => k > lo && k < hi)])].sort((a, b) => a - b), c0 = legs.reduce((a, l) => a + l.q * l.px, 0), same = legs.every(l => l.e === legs[0].e);
  const f = x => legs.reduce((a, l) => a + (l.e !== legs[0].e ? l.q * OD.price(x, l.k, 5 / 252, .12, l.t === 'CE') : l.q * (l.t === 'CE' ? Math.max(x - l.k, 0) : Math.max(l.k - x, 0))), 0) - c0, X = same ? xs : Array.from({ length: 25 }, (_, i) => lo + (hi - lo) * i / 24), v = X.map(f), cap = 1.1 * sd, cl = v.map(y => Math.max(-cap, Math.min(cap, y))), mx = Math.max(...cl, .15 * sd), mn = Math.min(...cl, -.15 * sd), px = x => (x - lo) / (hi - lo) * w, py = y => 3 + (mx - y) / (mx - mn) * (h - 6), z = py(0);
  return `<svg class="glyph" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><line class="zero" x1="0" x2="${w}" y1="${z}" y2="${z}"/><line class="nd" x1="${px(F)}" x2="${px(F)}" y1="0" y2="${h}"/><path class="line-i" d="${cl.map((y, i) => (i ? 'L' : 'M') + px(X[i]).toFixed(1) + ' ' + py(y).toFixed(1)).join('')}"/></svg>`;
};
C.spark = function (v, w, h) { w = w || 72; h = h || 28; const mx = Math.max(0, ...v), mn = Math.min(0, ...v), s = mx - mn || 1, X = i => i / (v.length - 1) * (w - 4) + 1, Y = y => 3 + (mx - y) / s * (h - 6); return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><line class="zero" x1="0" x2="${w}" y1="${Y(0)}" y2="${Y(0)}"/><path class="line-i" d="${v.map((y, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(y).toFixed(1)).join('')}"/><circle class="end" cx="${X(v.length - 1)}" cy="${Y(v[v.length - 1])}" r="2.5"/></svg>`; };

/* running total of a backtest, with the last 30% marked */
C.equity = function (el, tr, o) {
  const B0 = (o && o.from) || 0, K = (o && o.lots) || 1; let cur = null; const eq = []; let s0 = B0; for (const t of tr) { s0 += t.net * K; eq.push(s0); } const n = tr.length, cut = Math.floor(n * .7);
  const draw = w => {
    const H = 210, L = 0, top = 12, base = H - 24, mx = Math.max(B0, ...eq), mn = Math.min(B0, ...eq), sp = (mx - mn) * 1.06 || 1, X = i => L + (i + 1) / n * (w - L), Y = v => top + (mx + (mx - mn) * .02 - v) / sp * (base - top), st = nice(mx - mn || 1, 4); let s = '';
    for (let v = Math.ceil(mn / st) * st; v <= mx; v += st) s += `<line class="${Math.abs(v - B0) < 1 ? 'zero' : 'grid'}" x1="0" x2="${w}" y1="${Y(v)}" y2="${Y(v)}"/>${Math.abs(v - B0) < 1 && Math.abs(eq[n - 1] - B0) > .12 * sp ? T(w - 2, Y(v) - 4, rsK(v), { a: 'end', c: 'lab halo' }) : T(2, Y(v) - 4, rsK(v), { c: 'lab halo' })}`;
    if (B0 && Math.abs(B0 / st - Math.round(B0 / st)) > .01) s += `<line class="zero" x1="0" x2="${w}" y1="${Y(B0)}" y2="${Y(B0)}"/>`;
    s += `<path class="line-i" d="M${L} ${Y(B0)}${eq.map((v, i) => 'L' + X(i).toFixed(1) + ' ' + Y(v).toFixed(1)).join('')}"/>`;
    if (o && o.cut !== false && n > 40) s += `<line class="ref" x1="${X(cut)}" x2="${X(cut)}" y1="${top}" y2="${base}"/>${T(X(cut) + 5, base - 6, 'last 30%', { c: 'lab' })}`;
    let py = null, lx = -99; tr.forEach((t, i) => { const y = (t.e || t.d || '').slice(0, 4); if (y !== py) { if (py != null && X(i) - lx > 40 && X(i) < w - 30) { s += T(X(i), H - 6, y, { c: 'lab' }); lx = X(i); } py = y; } });
    if (cur != null) s += `<line class="cursor" x1="${X(cur)}" x2="${X(cur)}" y1="${top}" y2="${base}"/><circle class="cursor-dot" cx="${X(cur)}" cy="${Y(eq[cur])}" r="4"/>`;
    el.innerHTML = `<svg width="${w}" height="${H}" viewBox="0 0 ${w} ${H}" role="img" aria-label="Running total of ${n} trades">${s}</svg>`;
  };
  C.mount(el, draw);
  if (o && o.read) drag(el, e => { const r = el.getBoundingClientRect(), i = Math.max(0, Math.min(n - 1, Math.round((e.clientX - r.left) / r.width * n) - 1)); if (i !== cur) { cur = i; draw(Math.round(el.clientWidth)); o.read(tr[i], eq[i]); } });
};
/* horizontal bars either side of zero, as plain HTML rows */
C.bars = rows => { const hi = Math.max(0, ...rows.map(r => r.v)), lo = Math.min(0, ...rows.map(r => r.v)), sp = hi - lo || 1, z = -lo / sp * 100; return `<div class="bars">${rows.map(r => `<div><span>${esc(r.n)}</span><span class="trk" style="--z:${z.toFixed(1)}%"><i class="${r.v < 0 ? 'neg' : 'pos'}" style="width:${(Math.abs(r.v) / sp * 100).toFixed(1)}%"></i></span><span class="num">${r.t || sgnK(r.v)}</span></div>`).join('')}</div>`; };
/* averages with the range each could plausibly be: a dot on a line, against zero */
C.ranges = rows => { const hi = Math.max(0, ...rows.map(r => r.hi)), lo = Math.min(0, ...rows.map(r => r.lo)), sp = (hi - lo) * 1.04 || 1, a = lo - (hi - lo) * .02, X = v => ((v - a) / sp * 100).toFixed(1) + '%'; return `<div class="ranges">${rows.map(r => `<div><span class="rn">${esc(r.n)}${r.s ? `<small>${esc(r.s)}</small>` : ''}</span><span class="rt" style="--z:${X(0)}"><i style="left:${X(r.lo)};width:calc(${X(r.hi)} - ${X(r.lo)})"></i><b class="${r.v < 0 ? 'neg' : 'pos'}" style="left:${X(r.v)}"></b></span><span class="num">${sgn(r.v)}</span></div>`).join('')}</div>`; };
/* chances of down, sideways and up as one bar, with the usual split marked underneath */
C.split = (p, all, o) => { o = o || {}; const f = x => (x * 100).toFixed(2), seg = (k, n) => `<span class="s-${k}" style="flex-grow:${f(p[k])}"><b>${pc(p[k])}</b><small>${n}</small></span>`; return `<div class="split${o.small ? ' small' : ''}" role="img" aria-label="${pc(p.down)} down, ${pc(p.side)} sideways, ${pc(p.up)} up. Usually ${pc(all.down)}, ${pc(all.side)} and ${pc(all.up)}.">${o.small ? ['down', 'side', 'up'].map(k => `<span class="s-${k}" style="flex-grow:${f(p[k])}"></span>`).join('') : seg('down', 'Down') + seg('side', 'Sideways') + seg('up', 'Up')}<i style="left:${f(all.down)}%"></i><i style="left:${f(all.down + all.side)}%"></i></div>`; };
/* a small scale with a pointer; the tall tick is the usual value */
C.dial = (x, usual, a, b, words) => { const P = v => Math.max(1.5, Math.min(98.5, (v - a) / (b - a) * 100)).toFixed(1); return `<span class="dial" role="img" aria-label="${esc(words)}"><i class="us" style="left:${P(usual)}%"></i><i class="pt" style="left:${P(x)}%"></i></span>`; };
/* daily candles with averages, structure breaks and zones. Hollow = up day, filled = down day */
C.candles = function (el, f, st, o) {
  const b = f.b, N = b.n, D = o.d; let cur = null;
  const draw = w => {
    const bars = Math.min(o.bars || (w < 560 ? 54 : 130), N - 1), a = N - bars, HH = w < 560 ? 390 : 420, gut = 60, W = w - gut, top = 16, base = HH - 24, sx = W / bars, X = i => (i - a + .5) * sx, zs = st.ob.concat(st.fvg.map(z => ({ i: z.i, dir: z.dir, lo: z.bot, hi: z.top, gap: 1 }))).filter(z => z.hi > z.lo);
    let lo = Infinity, hi = -Infinity; for (let i = a; i < N; i++) { lo = Math.min(lo, b.l[i]); hi = Math.max(hi, b.h[i]); } const last = b.c[N - 1], pad = (hi - lo) * .05; lo -= pad; hi += pad; const Y = v => top + (hi - v) / (hi - lo) * (base - top), cl = v => Math.max(top, Math.min(base, Y(v)));
    let s = ''; const step = nice(hi - lo, 5); for (let v = Math.ceil(lo / step) * step; v < hi; v += step) s += `<line class="grid" x1="0" x2="${W}" y1="${Y(v)}" y2="${Y(v)}"/>${Math.abs(Y(v) - Y(last)) > 15 ? T(W + 8, Y(v) + 4.5, grp(v), { c: 'lab' }) : ''}`;
    if (o.show.zone) for (const z of zs) if (z.hi > lo && z.lo < hi) { const x = Math.max(0, X(z.i) - sx / 2); s += `<rect class="${z.dir > 0 ? 'up' : 'dn'}${z.gap ? ' gap' : ''}" x="${x.toFixed(1)}" y="${cl(z.hi).toFixed(1)}" width="${(W - x).toFixed(1)}" height="${Math.max(1.5, cl(z.lo) - cl(z.hi)).toFixed(1)}"/>`; }
    if (o.show.avg) for (const [k, c] of [['e200', 'e200'], ['e50', 'e50'], ['e20', 'e20']]) { let p = ''; for (let i = a; i < N; i++) { const v = f[k][i]; if (v > lo && v < hi) p += (p && f[k][i - 1] > lo && f[k][i - 1] < hi ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); } s += `<path class="avg ${c}" d="${p}"/>`; }
    const bw = Math.max(2, Math.min(9, sx * .66)); for (let i = a; i < N; i++) { const u = b.c[i] >= b.o[i], y0 = Y(Math.max(b.c[i], b.o[i])), y1 = Y(Math.min(b.c[i], b.o[i])); s += `<line class="wick" x1="${X(i).toFixed(1)}" x2="${X(i).toFixed(1)}" y1="${Y(b.h[i]).toFixed(1)}" y2="${Y(b.l[i]).toFixed(1)}"/><rect class="cd ${u ? 'u' : 'd'}" x="${(X(i) - bw / 2).toFixed(1)}" y="${y0.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1, y1 - y0).toFixed(1)}"/>`; }
    const taken = []; const place = (x, y, t, cls, an) => { const tw = t.length * 7, x0 = an === 'end' ? x - tw : x - tw / 2, box = [x0 - 6, y - 13, x0 + tw + 6, y + 4]; if (taken.some(b => box[0] < b[2] && b[0] < box[2] && box[1] < b[3] && b[1] < box[3])) return ''; taken.push(box); return T(x, y, t, { a: an, c: cls }); };
    if (o.show.smc) for (const e of st.ev.filter(e => e.i >= a).slice(-3).reverse()) { const x0 = Math.max(0, X(e.from)), x1 = X(e.i), y = Y(e.level); s += `<line class="brk" x1="${x0.toFixed(1)}" x2="${x1.toFixed(1)}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/>`; const t = e.kind === 'CHoCH' ? (e.dir > 0 ? 'Turned up' : 'Turned down') : (e.dir > 0 ? 'Broke up' : 'Broke down'), tw = t.length * 7; s += place(Math.min(Math.max((x0 + x1) / 2, tw / 2 + 2), W - tw / 2 - 2), y + (e.dir > 0 ? -6 : 16), t, 'lab halo', 'middle'); }
    /* direct names for the averages at the right edge, kept apart */
    if (o.show.avg) for (const [k, n] of [['e20', '20-day'], ['e50', '50-day'], ['e200', '200-day']]) for (const back of [Math.round(bars * .42), Math.round(bars * .6), Math.round(bars * .25), Math.round(bars * .78)]) { const i = N - 1 - back, v = f[k][i]; if (!(v > lo && v < hi)) continue; const y = Y(v), under = b.l[i] > v || k !== 'e20', t = place(X(i), under ? y + 16 : y - 7, n, 'lab halo ' + k, 'middle'); if (t) { s += t; break; } }
    let pm = null, lx = -99; for (let i = a; i < N; i++) { const m = D[i].slice(5, 7); if (m !== pm) { if (pm && X(i) - lx > 44 && X(i) < W - 24) { s += T(X(i), HH - 6, MON[+m - 1], { a: 'middle', c: 'lab' }); lx = X(i); } pm = m; } }
    const y = Math.max(top + 4, Math.min(base - 4, Y(last))); s += `<g class="needle"><line x1="0" x2="${W}" y1="${y}" y2="${y}" style="stroke-width:1"/><path d="M${W} ${y}L${W + 7} ${y - 6}L${W + 7} ${y + 6}Z"/><rect x="${W + 6}" y="${y - 11}" width="${gut - 6}" height="22" rx="3"/>${T(W + 6 + (gut - 6) / 2, y + 4.8, grp(last), { a: 'middle' })}</g>`;
    if (cur != null && cur >= a) s += `<line class="cursor" x1="${X(cur).toFixed(1)}" x2="${X(cur).toFixed(1)}" y1="${top}" y2="${base}"/>`;
    el.innerHTML = `<svg width="${w}" height="${HH}" viewBox="0 0 ${w} ${HH}" role="img" aria-label="Daily candles for the last ${bars} sessions">${s}</svg>`; el._x = p => Math.max(a, Math.min(N - 1, a + Math.floor(p / sx)));
  };
  C.mount(el, draw); drag(el, e => { const r = el.getBoundingClientRect(), i = el._x(e.clientX - r.left); if (i !== cur) { cur = i; draw(Math.round(el.clientWidth)); o.read(i); } });
};
window.CH = C;
})();
