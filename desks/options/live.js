/* Options desk: files, live prices through the viewer's connectors, and saved data. Needs engine.js, doctor.js, desk.js. */
(function () {
'use strict';
const OD = window.OD, LV = {}; const cap = {};
LV.use = name => cap[name] || (cap[name] = (window.claude && window.claude.use ? Promise.resolve(window.claude.use(name)).catch(() => null) : Promise.resolve(null)));

/* ---------------------------------------------------------------- files beside the page */
const txt = async f => { const r = await fetch(f); if (!r.ok) throw new Error(f + ' did not load'); return r.text(); };
LV.boot = async () => { const [h, l, f] = await Promise.all([txt('nifty_vix.csv'), txt('live.json'), txt('facts.json')]); const L = JSON.parse(l), m = L[0]; return { H: OD.loadHist(h), prev: m.prev, recs: L.slice(1).map(r => ({ und: r.und, exp: r.exp, spot: r.spot, rows: LV.unpack(r.rows), at: m.at, vix: m.vix, src: 'saved' })), facts: JSON.parse(f) }; };
/* prices are kept as "1 24800 62.5 1200 -31 12": call or put, strike, price, open interest in lots, then the day's change in price and in open interest, in % */
LV.unpack = s => String(s).split(';').map(x => { const a = x.split(' '), r = { t: +a[0] ? 'CE' : 'PE', k: +a[1], p: +a[2], oi: +a[3] }; if (a[4]) r.c = +a[4]; if (a[5]) r.d = +a[5]; return r; }).filter(r => r.k > 0 && r.p > 0);
LV.pack = (rows, spot, w) => rows.filter(x => Math.abs(x.k / spot - 1) < w).map(x => [x.t === 'CE' ? 1 : 0, x.k, x.p, x.oi || 0, x.c == null ? '' : x.c, x.d == null ? '' : x.d].join(' ').trim()).join(';');
LV.board = () => LV._b || (LV._b = txt('board.json').then(JSON.parse));
LV.db = und => { const k = OD.histDb(und); LV._d = LV._d || {}; return LV._d[k] || (LV._d[k] = k === 'BANKNIFTY' ? Promise.all([txt('bn_chain.json'), txt('bn_settle.json')]).then(([a, b]) => OD.loadDB(JSON.parse(a), { settle: JSON.parse(b) })) : txt('nifty_chain.json').then(a => OD.loadDB(JSON.parse(a), {}))); };

/* ---------------------------------------------------------------- connectors */
const FAIL = { needs_reauth: 'needs you to sign in again', server_not_connected: 'is not connected', not_granted: 'was not allowed', consent_required: 'was not allowed', blocked_by_policy: 'is blocked by your settings', approval_required: 'needs your approval', response_too_large: 'sent too much data', server_unavailable: 'is not answering', tool_error: 'returned an error', cancelled: 'was stopped', selection_required: 'is connected more than once, so Claude asks which account to use. Pick one, then try again' };
LV.why = e => (e && e.server ? e.server : 'The connector') + ' ' + (FAIL[e && e.code] || 'could not be reached');
const pct = s => { const m = /([+\-−]?)\s*([\d,]+(?:\.\d+)?)\s*%/.exec(String(s || '')); return m ? (m[1] === '-' || m[1] === '−' ? -1 : 1) * parseFloat(m[2].replace(/,/g, '')) : null; };
/* a result can hold the JSON as a payload, a text block, or a file block */
function bodies(r) {
  const out = []; if (r && r.payload != null) out.push(r.payload); if (r && r.structuredContent) out.push(r.structuredContent);
  for (const b of (r && r.content) || []) { let t = b.text; const q = b.resource; if (!t && q) t = q.text || (q.blob ? new TextDecoder().decode(Uint8Array.from(atob(q.blob), c => c.charCodeAt(0))) : null); if (t) { try { out.push(JSON.parse(t)); } catch (e) { out.push(t); } } }
  return out.map(x => { if (typeof x === 'string') { try { return JSON.parse(x); } catch (e) { return x; } } return x; });
}
const dig = (o, ok, d) => { if (!o || typeof o !== 'object' || (d || 0) > 6) return null; if (ok(o)) return o; for (const k in o) { const v = dig(o[k], ok, (d || 0) + 1); if (v) return v; } return null; };
const num = s => { const m = /(\d+\.\d{2}|\d+)/.exec(String(s || '').replace(/[₹,\s]/g, '')); return m ? +m[1] : null; };
LV.parseGroww = function (r, und) {
  for (const b of Array.isArray(r) ? r : bodies(r)) {
    const p = dig(b, o => Array.isArray(o.r) && o.r.length && typeof o.r[0] === 'object' && 'i' in o.r[0]); if (!p) continue; const rows = [], seen = {};
    for (const x of p.r) { const m = /(NIFTY|BANKNIFTY|SENSEX)(\d{2}[A-Z]{3}|\d{2}[\dOND]\d{2})(\d{4,6})(CE|PE)$/.exec(String(x.i || '').split('/').pop()); if (!m || m[1] !== und) continue; const id = m[3] + m[4]; if (seen[id]) continue; seen[id] = 1; const px = num(x.p); if (px > 0) { const r = { t: m[4], k: +m[3], p: px, oi: num(x.o) || 0 }, c = pct(x.c), d = pct(x.d); if (c != null) r.c = c; if (d != null) r.d = d; rows.push(r); } }
    const spot = num(p.s); if (rows.length > 20 && spot > 0) return { spot, rows };
  }
  return null;
};
/* strikes are stored as strike x 100, so a two-digit prefix picks a block of 1,000 points */
const near = (spot, w) => { const a = []; for (let k = Math.floor(spot * (1 - w) / 1000); k <= Math.floor(spot * (1 + w) / 1000); k++) a.push(`div[data-strike-price^='${k}'][data-contract-id]`); return a.join(', '); };
const RULES = { x: { selector: "div[class*='radioButtonWrapper']", type: 'list' }, s: "div[style*='min-width: 186px'] span", r: { selector: 'div[data-contract-id]', type: 'list', output: { i: 'a@href', p: 'a', c: "a span[class*='bodySmall']", o: "div[aria-describedby$='oi'] span", d: "div[aria-describedby$='oi'] span[class*='bodySmall']" } } };
LV.chain = async function (und, exp, mcp, spot, vix) {
  const u = OD.UND[und], w = Math.min(.22, Math.max(.06, 4.2 * (vix || 14) / 100 * Math.sqrt((OD.sessionsLeft(exp, LV.stamp()) + 1) / 252))), rules = spot ? { ...RULES, r: { ...RULES.r, selector: near(spot, w) } } : RULES;
  const r = await mcp.callTool('Firecrawl', 'firecrawl_scrape', { url: `https://groww.in/options/${u.slug}?expiry=${exp}`, objective: 'Read the current option chain prices and open interest for one index expiry', formats: ['parse'], maxAge: 0, parseOptions: { rules } });
  const p = LV.parseGroww(r, und); if (!p) throw { code: 'tool_error', server: 'The option chain page', message: 'no prices found' }; return p;
};
LV.index = async function (mcp) {
  const r = await mcp.callTool('CM-MKT', 'cm_get_live_indices', { group: 'derivatives', nameFilter: '' }), out = {};
  for (const b of bodies(r)) { const p = dig(b, o => Array.isArray(o.derivatives)); if (p) for (const x of p.derivatives) out[x.indexName] = { last: +x.last, prev: +x.previousClose, o: +x.open || 0, h: +x.high || 0, l: +x.low || 0 }; } return out;
};
LV.vix = async function (mcp) { const r = await mcp.callTool('CM-MKT', 'cm_get_index_quote', { indexName: 'INDIA VIX' }); for (const b of bodies(r)) { const p = dig(b, o => o.last > 0 && (o.indexName || '').includes('VIX')) || dig(b, o => o.last > 0); if (p) return +p.last; } return null; };
LV.history = async function (mcp) {
  const get = async n => { const r = await mcp.callTool('NSE Bhavcopy', 'get_index_history', { indexName: n, months: 1, endDate: 'today' }); for (const b of bodies(r)) { const p = dig(b, o => Array.isArray(o.data) && o.data[0] && o.data[0].close); if (p) return p.data; } return []; };
  const [n, v] = await Promise.all([get('Nifty 50'), get('India VIX')]), vm = {}; for (const x of v) vm[String(x.date).slice(0, 10)] = +x.close;
  return n.map(x => ({ d: String(x.date).slice(0, 10), o: +x.open, h: +x.high, l: +x.low, c: +x.close, v: vm[String(x.date).slice(0, 10)] })).filter(x => /^\d{4}-\d\d-\d\d$/.test(x.d) && x.c > 1000 && x.v > 3 && x.h >= x.l);
};
/* ---------------------------------------------------------------- VWAP, news, money flows and world markets: one page read each */
const page = (mcp, url, why, o) => mcp.callTool('Firecrawl', 'firecrawl_scrape', { url, objective: why, maxAge: 0, ...o });
const textOf = (r, k) => { for (const b of bodies(r)) { const p = dig(b, o => typeof o[k] === 'string' && o[k].length > 40); if (p) return p[k]; } return ''; };
const MON3 = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
/* the index has no volume of its own, so its VWAP is read from the near-month future: volumes arrive as running totals through the day */
LV.vwapOf = function (candles) { let pv = 0, q = 0, last = 0, seen = 0; for (const c of candles) { const v = +c[5] || 0, d = Math.max(0, v - seen); seen = Math.max(seen, v); pv += d * (+c[2] + +c[3] + +c[4]) / 3; q += d; last = +c[4]; } return q > 0 ? { vwap: pv / q, last, vol: q, t: candles[candles.length - 1][0] } : null; };
LV.vwap = async function (mcp, und) {
  const u = und === 'BANKNIFTY' ? 'BANKNIFTY' : 'NIFTY', exp = OD.monthEnd(u, LV.stamp().date), sym = u + exp.slice(2, 4) + MON3[+exp.slice(5, 7) - 1] + 'FUT';
  const t = textOf(await page(mcp, `https://groww.in/v1/api/stocks_fo_data/v1/charting_service/delayed/chart/exchange/NSE/segment/FNO/${sym}/daily?intervalInMinutes=5&minimal=false`, 'Read today\'s five-minute prices and volumes of the index future to work out its VWAP', { formats: ['rawHtml'] }), 'rawHtml'), m = /\{"candles":\s*(\[\[[\s\S]*\]\])/.exec(t);
  const x = m && LV.vwapOf(JSON.parse(m[1])); if (!x) throw { code: 'tool_error', server: 'The futures page' }; const d = OD.nowIST(x.t * 1000); return { ...x, sym, d: d.date, min: d.min };
};
const cell = s => s.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/<br\s*\/?>/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\\/g, '').trim(), table = md => md.split('\n').filter(l => /^\s*\|/.test(l) && !/^\s*\|\s*-/.test(l)).map(l => l.trim().replace(/^\||\|$/g, '').split('|').map(cell)), val = s => { const m = /-?[\d,]+(?:\.\d+)?/.exec(String(s).replace('−', '-')); return m ? parseFloat(m[0].replace(/,/g, '')) : NaN; };
LV.parseFlows = md => table(md).map(r => { const m = /(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/.exec(r[0]); return m && r.length >= 3 ? { d: `${m[3]}-${String(MON3.indexOf(m[2].toUpperCase()) + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`, f: val(r[r.length >= 7 ? 3 : 1]), i: val(r[r.length >= 7 ? 6 : 2]) } : null; }).filter(x => x && x.f === x.f && x.i === x.i).slice(0, 10);
LV.flows = async mcp => { const x = LV.parseFlows(textOf(await page(mcp, 'https://groww.in/fii-dii-data', 'Read what foreign and domestic funds bought and sold in the last ten sessions', { formats: ['markdown'] }), 'markdown')); if (!x.length) throw { code: 'tool_error', server: 'The FII and DII page' }; return x; };
LV.parseCues = md => { const want = { 'GIFT NIFTY': 'GIFT Nifty', 'S&P': 'S&P 500', 'NASDAQ 100': 'Nasdaq 100', NIKKEI: 'Nikkei', 'HANG SENG': 'Hang Seng', DAX: 'DAX' }, out = []; for (const r of table(md)) { const k = Object.keys(want).find(q => r[0].toUpperCase().replace(/&AMP;/g, '&').startsWith(q + ' ') || r[0].toUpperCase().replace(/&AMP;/g, '&') === q); if (!k || out.some(x => x.n === want[k])) continue; const last = val(r[1]), neg = /-/.test(r[2]), m = /\(([\d.]+)%\)/.exec(r[2]); if (last > 0 && m) out.push({ n: want[k], v: last, c: (neg ? -1 : 1) * +m[1] }); } return out; };
LV.cues = async mcp => { const x = LV.parseCues(textOf(await page(mcp, 'https://groww.in/indices/global-indices', 'Read where GIFT Nifty and the main world indices stand', { formats: ['markdown'] }), 'markdown')); if (!x.length) throw { code: 'tool_error', server: 'The world indices page' }; return x; };
const FEED = 'https://news.google.com/rss/search?q=' + encodeURIComponent('(Nifty OR Sensex OR "FII" OR "US Fed" OR "crude oil" OR rupee OR "RBI policy" OR inflation OR "trade deal" OR GDP) when:2d') + '&hl=en-IN&gl=IN&ceid=IN:en';
LV.parseNews = function (list) { const seen = {}, out = []; for (const x of list) { const at = Date.parse(x.d), m = /^(.*)\s+-\s+([^-]{2,60})$/.exec(String(x.t || '').trim()), h = m ? m[1].trim() : String(x.t || '').trim(), k = h.toLowerCase().replace(/[^a-z0-9]+/g, ' ').slice(0, 60); if (!h || !(at > 0) || !/^[\w-]{10,}$/.test(x.g || '') || seen[k]) continue; seen[k] = 1; out.push({ h, s: m ? m[2].trim() : '', at, u: 'https://news.google.com/rss/articles/' + x.g + '?oc=5' }); } return out.sort((a, b) => b.at - a.at); };
LV.news = async mcp => { const r = await page(mcp, FEED, 'Read the latest headlines that could move the Indian index', { formats: ['parse'], parseOptions: { rules: { n: { selector: 'item', type: 'list', output: { t: 'title', d: 'pubDate', s: 'source', g: 'guid' } } } } }); for (const b of bodies(r)) { const p = dig(b, o => Array.isArray(o.n) && o.n[0] && 't' in o.n[0]); if (p) { const x = LV.parseNews(p.n); if (x.length) return x; } } throw { code: 'tool_error', server: 'The news feed' }; };
LV.brief = () => LV._n || (LV._n = txt('brief.json').then(JSON.parse));
/* the moment prices belong to: now in market hours, otherwise the last close */
LV.stamp = function () { const t = OD.nowIST(); if (OD.isSession(t.date) && t.min >= 555) return { date: t.date, min: Math.min(t.min, 930) }; let d = OD.addDays(t.date, -1); while (!OD.isSession(d)) d = OD.addDays(d, -1); return { date: d, min: 930 }; };

/* NSE's own option-chain CSV, as a way in without any connector */
LV.parseNseCsv = function (text, name) {
  const cells = line => { const o = []; let c = '', q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) { o.push(c); c = ''; } else c += ch; } o.push(c); return o.map(s => s.trim()); }, L = text.replace(/\r/g, '').split('\n').map(cells), hi = L.findIndex(r => r.some(c => /^STRIKE/i.test(c))); if (hi < 0) return null;
  const hd = L[hi].map(c => c.toUpperCase()), si = hd.findIndex(c => c.startsWith('STRIKE')), find = (n, a, b) => { for (let i = a; i < b; i++) if (hd[i] === n) return i; return -1; }, cl = find('LTP', 0, si), co = find('OI', 0, si), pl = find('LTP', si, hd.length), po = find('OI', si, hd.length), N = s => { const v = parseFloat(String(s || '').replace(/,/g, '')); return v > 0 ? v : 0; }; if (cl < 0 || pl < 0) return null;
  const rows = []; for (const r of L.slice(hi + 1)) { const k = N(r[si]); if (!k) continue; if (N(r[cl])) rows.push({ t: 'CE', k, p: N(r[cl]), oi: N(r[co]) }); if (N(r[pl])) rows.push({ t: 'PE', k, p: N(r[pl]), oi: N(r[po]) }); }
  const m = /(BANKNIFTY|NIFTY|SENSEX)[^0-9A-Z]*(\d{1,2})-([A-Za-z]{3})-(\d{4})/i.exec(name || ''), MO = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  if (rows.length < 20) return null; const ks = [...new Set(rows.map(r => r.k))], g = (t, k) => (rows.find(r => r.t === t && r.k === k) || {}).p, d = ks.filter(k => g('CE', k) && g('PE', k)).map(k => [Math.abs(g('CE', k) - g('PE', k)), k + g('CE', k) - g('PE', k)]).sort((a, b) => a[0] - b[0]).slice(0, 3);
  return { rows, spot: OD.median(d.map(x => x[1])), und: m ? m[1].toUpperCase() : null, exp: m ? `${m[4]}-${String(MO.indexOf(m[3].toUpperCase()) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}` : null };
};

/* ---------------------------------------------------------------- saved data: the signed-in viewer's private space, or this browser */
const mem = { trades: {}, meta: {} }; const ls = { get: k => { try { return JSON.parse(localStorage.getItem('odesk.' + k)); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem('odesk.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } } };
LV.store = { mode: 'wait', col: null, meta: null };
LV.openStore = async function (onTrades, onMeta, onMode) {
  const st = LV.store, local = () => { st.mode = 'local'; Object.assign(mem.trades, ls.get('trades') || {}); Object.assign(mem.meta, ls.get('meta') || {}); onTrades(Object.values(mem.trades)); onMeta(mem.meta); onMode('local'); };
  const [db, user] = await Promise.all([LV.use('db'), LV.use('user')]); const id = user ? await user.id() : null; if (!db || !id) return local();
  st.col = db.collection(`data/users/${id}/lists/trades`); st.meta = db.collection(`data/users/${id}/lists/meta`); st.mode = 'db'; let got = false;
  const late = setTimeout(() => { if (!got) onMode('slow'); }, 10000);
  st.col.onSnapshot(s => { got = true; clearTimeout(late); onTrades(s.docs.map(d => ({ ...d.data(), id: d.id }))); onMode('db'); }, () => { clearTimeout(late); local(); });
  st.meta.onSnapshot(s => { const o = {}; s.docs.forEach(d => { o[d.id] = d.data(); }); onMeta(o); }, () => {});
};
const clean = o => JSON.parse(JSON.stringify(o));
LV.saveTrade = async t => { const d = clean(t); delete d.id; if (LV.store.mode === 'db') return LV.store.col.doc(t.id).set(d); mem.trades[t.id] = { ...d, id: t.id }; ls.set('trades', mem.trades); };
LV.dropTrade = async id => { if (LV.store.mode === 'db') return LV.store.col.doc(id).delete(); delete mem.trades[id]; ls.set('trades', mem.trades); };
LV.saveMeta = async (k, v) => { const d = clean(v); if (LV.store.mode === 'db') return LV.store.meta.doc(k).set(d); mem.meta[k] = d; ls.set('meta', mem.meta); };
LV.localTrades = () => Object.values(mem.trades);
window.LV = LV;
})();
