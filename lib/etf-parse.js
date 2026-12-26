// ETF 資料的解析與檢查。每晚的整理程式（scripts/etf-data.mjs）和測試共用，純函式。
const num = (x) => { const v = parseFloat(String(x ?? '').replace(/[,%\s]/g, '')); return Number.isFinite(v) ? v : null; };
const iso = (x) => { const m = String(x || '').match(/(\d{4})\D?(\d{2})\D?(\d{2})/); return m ? `${m[1]}-${m[2]}-${m[3]}` : null; };
const plain = (h) => h.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]*>|&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
const STOCK = /^[1-9]\d{3}$/;

const ISS = [['yuantaetfs', '元大'], ['fsit.com', '富邦'], ['cathaysite', '國泰'], ['capitalfund', '群益'], ['ctbc', '中信'], ['kgifund', '凱基'], ['ezmoney', '統一'], ['fhtrust', '復華'], ['uobam', '大華銀'], ['tsit.com', '台新'], ['nomura', '野村'], ['sinopac', '永豐'], ['allianz', '安聯'], ['fsitc', '第一金'], ['blackrock', '貝萊德'], ['abfunds', '聯博'], ['ftft', '富蘭克林'], ['esunam', '玉山'], ['jpmorgan', '摩根'], ['jkoam', '街口'], ['usitc', '聯邦'], ['megafunds', '兆豐'], ['hnfunds', '華南永昌'], ['amundi', '匯理'], ['schroders', '施羅德']];
// 證交所 all_etf.txt：每家投信一組
export function parseAll(j) {
  const out = new Map();
  for (const g of j?.a1 || []) {
    const iss = ISS.find(([k]) => String(g.refURL || '').includes(k))?.[1] || '其他';
    for (const x of g.msgArray || []) {
      const id = String(x.a || '').trim(); if (!/^00\w{2,5}$/.test(id)) continue;
      const nav = num(x.h) || num(x.f), price = num(x.e), est = num(x.f);
      // 折溢價用同一時間的預估淨值算；差太多（淨值沒更新）就不列
      const prem = price > 0 && est > 0 ? Math.round((price / est - 1) * 1e4) / 100 : null;
      out.set(id, { id, name: String(x.b || '').replace(/[（(].*$/, '').replace(/(ETF)?(證券投資信託)?基金.*$/, '').trim(), iss, units: num(x.c) || null, price, nav: est || nav, prem: prem != null && Math.abs(prem) < 30 ? prem : null, date: iso(x.i) });
    }
  }
  return [...out.values()];
}
export const issuerOf = (id, all) => all.find((x) => x.id === id)?.iss;
// tw 台股、fx 海外股票、bond 債券、lev 槓桿或反向、other 商品與其他
export function kindOf(id, name = '', info = null) {
  const t = info?.基金類型 || '';
  if (/[LR]$/.test(id) || /正2|反1|槓桿|反向/.test(name)) return 'lev';
  if (/[BCD]$/.test(id) || /債/.test(name)) return 'bond';
  if (/U$/.test(id) || /黃金|白銀|原油|黃豆|銅|期貨|貨幣|REIT|不動產/.test(name + t)) return 'other';
  if (info && /是/.test(info.是否包含國外成分股 || '')) return 'fx';
  if (/美國|日本|中國|上証|上證|滬深|深証|A50|香港|恒生|恆生|印度|越南|韓國|歐洲|全球|S&P|標普|NASDAQ|那斯達克|費城|道瓊|FANG|新興|世界|亞太|亞洲|MSCI中國|國際|北美|東證|日經|富時|稀土|Mag|MAG/i.test(name)) return 'fx';
  if (/國內/.test(t) || !info) return 'tw';
  return 'fx';
}
const pack = (d, s, url, rows, extra = {}) => { const m = new Map(); for (const [c, w, sh] of rows) if (STOCK.test(c) && w > 0) m.set(c, [c, Math.round(w * 1e3) / 1e3, sh || 0]); return { d, s, url, w: [...m.values()].sort((a, b) => b[1] - a[1]), full: true, ...extra }; };

// 元大的頁面只畫出前 5 檔，完整清單在頁面內嵌的資料裡（變數名稱壓縮過）。只讀字面值，不執行網站的程式
function nuxtArgs(p) {
  const names = (p.match(/^[^(]*\(function\(([^)]*)\)/) || [])[1]?.split(',') || [], out = {}, at = p.lastIndexOf('}(');
  let i = at + 2, n = 0;
  while (at > 0 && i < p.length && n < names.length) {
    let j = i, q = false, d = 0;
    for (; j < p.length; j++) { const ch = p[j]; if (q) { if (ch === '\\') j++; else if (ch === '"') q = false; } else if (ch === '"') q = true; else if ('[{('.includes(ch)) d++; else if (']})'.includes(ch)) { if (!d) break; d--; } else if (ch === ',' && !d) break; }
    const t = p.slice(i, j).trim(); try { out[names[n]] = /^-?\.\d+$/.test(t) ? Number(t) : JSON.parse(t); } catch (e) { out[names[n]] = null; }
    n++; if (p[j] !== ',') break; i = j + 1;
  }
  return out;
}
export function parseYuanta(html, url) {
  const p = html.slice(html.indexOf('__NUXT__=')), v = nuxtArgs(p.slice(0, p.indexOf('</script>'))), at = p.indexOf('StockWeights:['), end = p.indexOf(']', at);
  const val = (x) => (x == null ? null : /^["\d.-]/.test(x) ? JSON.parse(x.replace(/^\./, '0.')) : v[x]);
  const rows = [...p.slice(at, end).matchAll(/\{code:("[^"]*"|[\w$]+),.*?weights:([\w$.]+),qty:([\w$.]+)/g)].map((m) => [String(val(m[1]) ?? '').trim(), num(val(m[2])), num(val(m[3]))]);
  return pack(iso((plain(html).match(/交易日期[:： ]*([\d/]{10})/) || [])[1]), '元大投信', url, at > 0 ? rows : []);
}
export function parseFubon(html, url) {
  const t = plain(html), rows = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => [...m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((x) => plain(x[1]))).filter((x) => x.length >= 5 && STOCK.test(x[0])).map((x) => [x[0], num(x.at(-1)), num(x[2])]);
  return pack(iso((t.match(/資料日期[:： ]*([\d/]{10})/) || [])[1]), '富邦投信', url, rows, { units: num((t.match(/流通單位數\(單位\)\s*([\d,]+)/) || [])[1]) });
}
export const parseCapital = (j, url) => { const d = j?.data || {}; return pack(iso(d.pcf?.date2), '群益投信', url, (d.stocks || []).map((x) => [String(x.stocNo).trim(), num(x.weight), num(x.share)]), { units: num(d.pcf?.totUnit) }); };
export const parseNomura = (j, url) => { const d = j?.Entries?.Data || {}, t = (d.Table || []).find((x) => x.TableTitle === '股票'); return pack(iso(d.FundAsset?.NavDate), '野村投信', url, (t?.Rows || []).map((r) => [String(r[0]).trim(), num(r[3]), num(r[2])]), { units: num(d.FundAsset?.Units) }); };
export const parseFuh = (j, url) => { const d = j?.result?.[0] || {}; return pack(iso(d.dDate), '復華投信', url, (d.detail || []).filter((x) => x.ftype === '股票').map((x) => [String(x.stockid).trim(), num(x.prate_addaccint), num(x.qshare)]), { units: num(d.pcf_FundQissue) }); };
// 備援：ETF 資訊網只公開前 50 檔，用它自己寫的總檔數判斷完不完整
export function parseInfo(html, url) {
  const t = plain(html), all = +(t.match(/共\s*(\d+)\s*檔/) || html.match(/揭露\s*(\d+)\s*檔/) || [])[1] || 0;
  const rows = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => plain(m[1])).map((r) => { const c = r.match(/^\D*([1-9]\d{3})\s/), w = r.match(/(\d+(?:\.\d+)?)%/), s = r.match(/%\s*([\d,]{4,})/); return c && w ? [c[1], num(w[1]), num(s?.[1])] : null; }).filter(Boolean);
  const o = pack(iso((html.match(/持股快照（(\d{4}-\d\d-\d\d)）/) || html.match(/持股明細（([\d/]{10})/) || [])[1]), 'ETF 資訊網', url, rows, { n: all });
  o.full = all > 0 && o.w.length >= all; return o;
}
// 完整性：日期、總權重、檔數都要合理，和上一份比不能突然少一大半（網頁改版時常見）
export function checkHoldings(x, old = null) {
  const sum = x?.w?.reduce((s, r) => s + r[1], 0) || 0;
  if (!x?.d) throw new Error('找不到資料日期，網頁可能改版');
  if (x.w.length < 8 || sum < 40 || sum > 105) throw new Error(`內容不合理：${x.w.length} 檔、共 ${sum.toFixed(0)}%`);
  if (old && x.s === old.s && x.w.length < old.w.length * 0.6) throw new Error(`檔數從 ${old.w.length} 掉到 ${x.w.length}，先不採用`);
  if (old && x.d < old.d) return null;
  return { ...x, sum: Math.round(sum * 100) / 100 };
}
// 兩天的差別。被動 ETF 規模變大，每檔都會一起買，所以用「每單位的股數」比，變動超過 1% 才算真的增減
export function diffHoldings(a, b) {
  const A = new Map(a.w.map((r) => [r[0], r])), B = new Map(b.w.map((r) => [r[0], r])), k = a.units > 0 && b.units > 0 ? b.units / a.units : null, add = [], cut = [], neu = [], out = [];
  if (a.s !== b.s) return null; // 換了來源，格式和完整度不同，不能比
  for (const [c, r] of B) {
    const o = A.get(c);
    if (!o) { if (a.full && b.full) neu.push([c, r[1], r[2]]); continue; }
    if (!(o[2] > 0 && r[2] > 0)) continue;
    const g = r[2] / o[2] / (k || 1) - 1;
    if (Math.abs(g) >= 0.01) (g > 0 ? add : cut).push([c, Math.round(g * 1e3) / 10, r[2] - o[2], r[1]]);
  }
  if (a.full && b.full) for (const [c, r] of A) if (!B.has(c)) out.push([c, r[1], r[2]]);
  add.sort((x, y) => y[1] - x[1]); cut.sort((x, y) => x[1] - y[1]);
  return { u: k ? Math.round((k - 1) * 1e4) / 100 : null, add, cut, new: neu, out };
}
// 各投信怎麼抓。st.fh：復華的代號對照，第一次會逐一查
export function adapters({ get, post, st }) {
  const cap = {};
  return {
    元大: async (id) => { const u = `https://www.yuantaetfs.com/product/detail/${id}/ratio`; return parseYuanta(await (await get(u)).text(), u); },
    富邦: async (id) => { const u = `https://websys.fsit.com.tw/FubonETF/Fund/Assets.aspx?stkId=${id}`; return parseFubon(await (await get(u)).text(), u); },
    群益: async (id) => {
      if (!cap.map) { const j = await (await get('https://www.capitalfund.com.tw/CFWeb/api/etf/list', post({}))).json(), l = j?.data?.funds || []; cap.map = Object.fromEntries(l.map((x) => [String(x.stockNo).trim(), x.fundNo])); }
      if (!cap.map[id]) throw new Error('群益清單沒有這檔');
      return parseCapital(await (await get('https://www.capitalfund.com.tw/CFWeb/api/etf/buyback', post({ fundId: cap.map[id], date: null }))).json(), `https://www.capitalfund.com.tw/etf/product/detail/${cap.map[id]}/portfolio`);
    },
    野村: async (id, x) => parseNomura(await (await get('https://www.nomurafunds.com.tw/API/ETFAPI/api/Fund/GetFundAssets', post({ FundID: id, SearchDate: x.date }))).json(), `https://www.nomurafunds.com.tw/ETFWEB/product-description?fundNo=${id}`),
    復華: async (id, x) => {
      const q = async (f) => (await get(`https://www.fhtrust.com.tw/api/assets?fundID=${f}&qDate=${x.date.replace(/-/g, '/')}`)).json();
      if (!st.fh[id]) for (let i = 1; i <= 40 && !st.fh[id]; i++) { const f = `ETF${String(i).padStart(2, '0')}`; if (Object.values(st.fh).includes(f)) continue; const j = await q(f).catch(() => null), k = j?.result?.[0]?.etf002; if (k) st.fh[k] = f; await new Promise((r) => setTimeout(r, 500)); }
      if (!st.fh[id]) throw new Error('復華清單沒有這檔');
      return parseFuh(await q(st.fh[id]), `https://www.fhtrust.com.tw/ETF/etf_detail/${st.fh[id]}`);
    },
    backup: async (id) => { const u = `https://www.etfinfo.tw/etf/${id}/holdings`; return parseInfo(await (await get(u)).text(), u); },
  };
}
