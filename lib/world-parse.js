// 總經、期貨、海外客戶、董監持股的解析。每晚的整理程式（scripts/world-data.mjs）和測試共用，純函式。
const num = (x) => { const v = parseFloat(String(x ?? '').replace(/[,%\s"]/g, '')); return Number.isFinite(v) ? v : null; };
const r2 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
const cells = (line) => { const o = []; for (const m of (line + ',').matchAll(/(?:"((?:[^"]|"")*)"|([^,]*)),/g)) o.push((m[1] ?? m[2]).replace(/""/g, '"').trim()); return o; };
export const csv = (t) => t.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim()).map(cells);
const ago = (ym) => `${+ym.slice(0, 4) - 1}${ym.slice(4)}`;
// 每月數列 → 附年增率，只留最近 n 個月：[年月, 值, 年增%]
export function withYoy(map, n = 25) { return Object.keys(map).sort().slice(-n).map((k) => [k, map[k], map[ago(k)] > 0 ? r2((map[k] / map[ago(k)] - 1) * 100) : null]); }

// 經濟部外銷訂單：資料期是民國年月「11511」
export function parseOrders(text) {
  const [h, ...rows] = csv(text), d = h.findIndex((x) => /資料期/.test(x)), v = h.findIndex((x) => /統計值/.test(x)), m = {};
  for (const r of rows) { const k = String(r[d]).match(/^(\d{2,3})(\d{2})$/), x = num(r[v]); if (k && x > 0) m[`${+k[1] + 1911}-${k[2]}`] = x; }
  return withYoy(m);
}
// 財政部出口：每列「"115年 11月"」；cols：要的欄位名稱關鍵字
export function parseExports(text, cols) {
  const [h, ...rows] = csv(text);
  return Object.fromEntries(Object.entries(cols).map(([k, re]) => {
    const i = h.findIndex((x) => re.test(x)), m = {};
    if (i > 0) for (const r of rows) { const d = String(r[0]).match(/^(\d{2,3})年\s*(\d{1,2})月/), x = num(r[i]); if (d && x > 0) m[`${+d[1] + 1911}-${d[2].padStart(2, '0')}`] = x; }
    return [k, withYoy(m)];
  }));
}
// 央行 M1B、M2 年增率：找欄位標題裡的「M1B」「M2」日平均與年增率
export function parseMoney(j) {
  const rows = j?.data?.dataSets || [], key = (s) => s.replace('M', '-'), last = rows.slice(-37);
  const col = (big) => { let best = -1; const w = rows[0]?.length || 0, r = last.at(-1) || []; for (let i = 1; i < w; i += 2) if (big(num(r[i]))) { best = i; } return best; };
  return { rows: last.map((r) => [key(r[0]), ...r.slice(1).map(num)]), col };
}
// 美國財政部殖利率
export function parseTreasury(text) {
  const [h, ...rows] = csv(text), a = h.indexOf('2 Yr'), b = h.indexOf('10 Yr'), c = h.indexOf('30 Yr');
  return rows.map((r) => { const d = String(r[0]).match(/(\d\d)\/(\d\d)\/(\d{4})/); return d ? [`${d[3]}-${d[1]}-${d[2]}`, num(r[a]), num(r[b]), num(r[c])] : null; }).filter((r) => r && r[2] > 0).sort((x, y) => x[0].localeCompare(y[0]));
}
// 期交所：臺股期貨三大法人未平倉淨口數、選擇權賣買權比
export function parseFutures(list) {
  const pick = (who) => list.find((x) => x.ContractCode === '臺股期貨' && who.test(x.Item)), d = String(list[0]?.Date || '');
  const net = (who) => num(pick(who)?.['OpenInterest(Net)']);
  return /^\d{8}$/.test(d) ? [`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`, net(/外資/), net(/投信/), net(/自營/)] : null;
}
export const parsePcr = (list) => list.map((x) => { const d = String(x.Date); return [`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`, num(x['PutCallOIRatio%'])]; }).filter((x) => x[1] > 0);

// 美國證管會的財報數字：同一季可能出現在好幾份文件，取最後申報的；只有年報、沒有單季的那一季，用全年減前三季
export function quarters(units = []) {
  const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5, q = {}, y = {};
  for (const x of units) {
    if (!x.start || !x.end) continue;
    const n = days(x.start, x.end), put = (o, k) => { if (!o[k] || o[k].filed <= x.filed) o[k] = { s: x.start, e: x.end, v: x.val, filed: x.filed }; };
    if (n > 80 && n < 100) put(q, x.end); else if (n > 350 && n < 380) put(y, x.end); else if (n > 170 && n < 290) put(y, `${x.start}~${x.end}`);
  }
  const cum = Object.values(y), near = (a, b) => Math.abs(days(a, b)) <= 7;
  for (const c of cum.sort((a, b) => a.e.localeCompare(b.e))) { // 只公布累計數的（現金流量表常見），用累計減前面幾季
    if (Object.keys(q).some((k) => near(k, c.e))) continue;
    const inside = Object.values(q).filter((x) => x.s >= new Date(Date.parse(c.s) - 7 * 864e5).toISOString().slice(0, 10) && x.e < c.e), need = Math.round(days(c.s, c.e) / 91) - 1;
    if (inside.length === need && need > 0) q[c.e] = { s: inside.sort((a, b) => a.e.localeCompare(b.e)).at(-1).e, e: c.e, v: c.v - inside.reduce((t, x) => t + x.v, 0), filed: c.filed };
  }
  const l = Object.values(q).sort((a, b) => a.e.localeCompare(b.e));
  return l.map((x) => { const p = l.find((z) => Math.abs(days(z.e, x.e) - 364) <= 10); return [x.e, Math.round(x.v / 1e6), p && p.v > 0 ? r2((x.v / p.v - 1) * 100) : null, x.filed]; }).slice(-9); // [季底, 百萬美元, 年增%, 申報日]
}
// 董監持股：每家 [董監與大股東合計持股（張）, 其中設質（張）, 設質%]。同一人掛好幾個職稱只算一次
export function parseDirectors(rows) {
  const g = {}; let ym = '';
  for (const r of rows) {
    const id = String(r['公司代號'] || r.SecuritiesCompanyCode || '').trim(), who = String(r['姓名'] || '').trim(), hold = num(r['目前持股']), pl = num(r['設質股數']);
    if (!/^[1-9]\d{3}$/.test(id) || !(hold >= 0)) continue;
    ym = String(r['資料年月'] || ym); if (!/董事|監察|大股東/.test(r['職稱'] || '')) continue;
    const m = (g[id] ||= new Map()), o = m.get(who); if (!o || hold > o[0]) m.set(who, [hold, pl || 0]);
  }
  const k = ym.match(/^(\d{2,3})(\d{2})$/);
  return { ym: k ? `${+k[1] + 1911}-${k[2]}` : null, d: Object.fromEntries(Object.entries(g).map(([id, m]) => { let h = 0, p = 0; for (const [a, b] of m.values()) { h += a; p += b; } return [id, [Math.round(h / 1e3), Math.round(p / 1e3), h > 0 ? r2(p / h * 100) : 0]]; })) };
}
// Yahoo 的季報數列：[季底, 百萬美元]。和舊資料合併，累積到能算年增率
export function parseSeries(j) {
  const o = {};
  for (const r of j?.timeseries?.result || []) { const k = r.meta?.type?.[0], l = (r[k] || []).filter((x) => x && Number.isFinite(x.reportedValue?.raw)); if (k && l.length) o[k] = l.map((x) => [x.asOfDate, Math.round(Math.abs(x.reportedValue.raw) / 1e6)]); }
  return { rev: o.quarterlyTotalRevenue || o.quarterlyOperatingRevenue || [], capex: o.quarterlyCapitalExpenditure || [], inv: o.quarterlyInventory || [], gp: o.quarterlyGrossProfit || [] };
}
export function mergeQ(old = [], now = []) {
  const m = new Map(old.map((x) => [x[0], x[1]])); for (const [d, v] of now) m.set(d, v);
  const l = [...m].sort((a, b) => a[0].localeCompare(b[0])).slice(-13), days = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
  return l.map(([d, v]) => { const p = l.find((x) => Math.abs(days(x[0], d) - 364) <= 12); return [d, v, p && p[1] > 0 ? r2((v / p[1] - 1) * 100) : null]; });
}

// 國發會景氣指標與燈號（壓縮檔裡的 CSV）：[年月, 綜合分數, 領先指標不含趨勢]
export function parseLight(text, n = 61) {
  const [h, ...rows] = csv(text), a = h.findIndex((x) => /^景氣對策信號綜合分數/.test(x)), b = h.findIndex((x) => /^領先指標不含趨勢/.test(x)); if (a < 0 || b < 0) return [];
  return rows.map((r) => { const d = String(r[0]).match(/^(\d{4})-?(\d\d)$/); return d ? [`${d[1]}-${d[2]}`, num(r[a]), num(r[b])] : null; }).filter((r) => r && r[1] >= 9 && r[1] <= 45).sort((x, y) => x[0].localeCompare(y[0])).slice(-n);
}
// 經濟部工業生產指數：同一個檔案裡有兩百多個行業，要用行業代碼挑。只看「最後一列」會拿到用水供應業
export const IP = { all: 'Z', mfg: 'C', ele: '26', ict: '27', mach: '29', elec: '28', metal: '24', chem: '18', plas: '22', text: '11', trans: '30' };
export function parseIp(text) {
  const [h, ...rows] = csv(text), at = (re) => h.findIndex((x) => re.test(x)), k = at(/統計項目/), c = at(/行業代碼/), d = at(/資料期/), v = at(/統計值/), code = Object.fromEntries(Object.entries(IP).map(([a, b]) => [b, a])), m = {};
  for (const r of rows) { const g = r[k] === '生產指數' ? code[String(r[c]).trim()] : null, t = g && String(r[d]).match(/^(\d{2,3})(\d{2})$/), x = num(r[v]); if (t && x > 0) (m[g] ||= {})[`${+t[1] + 1911}-${t[2]}`] = x; }
  return Object.fromEntries(Object.entries(m).map(([g, o]) => [g, withYoy(o)]));
}
// 臺灣指數公司的定期審核公告。有兩種寫法：列出納入與刪除的公司，或只列出指數與追蹤的 ETF
// 回傳 [{ name 指數, etf: [代號], ann 公告日, eff 生效日, add, out, url }]
export function parseReview(html, url = '') {
  const body = String(html).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ''), txt = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const t = txt(body), i = t.search(/成分股定期審核結果|指數定期審核結果/); if (i < 0) return [];
  const iso = (m) => (m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : ''), rest = t.slice(i), ann = iso(rest.match(/(20\d\d)\/(\d{1,2})\/(\d{1,2})/)), eff = iso(rest.match(/自\s*(20\d\d)\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*[（(][^）)]*[）)]\s*起生效/));
  if (!ann || !eff || eff < ann) return [];
  const ids = (s) => [...s.matchAll(/([^\s、。，()（）]+)\s*[（(]\s*([1-9]\d{3})\s*[）)]/g)].map((m) => [m[2], m[1]]), out = [];
  for (const m of rest.matchAll(/((?:臺灣|台灣)[^\s。；，、：:]{1,24}指數)\s*成分股納入\s*[：:]([^。]*)。\s*成分股刪除\s*[：:]([^。]*)。/g)) out.push({ name: m[1], etf: [], ann, eff, add: ids(m[2]), out: ids(m[3]), url });
  if (out.length) return out;
  for (const tr of body.match(/<tr[\s\S]*?<\/tr>/g) || []) { const c = (tr.match(/<td[\s\S]*?<\/td>/g) || []).map(txt); if (c.length < 3 || !/指數/.test(c[0]) || /^指數名稱/.test(c[0])) continue; const etf = [...new Set(c[2].match(/\b00\d{2,4}[A-Z]?\b/g) || [])]; if (etf.length) out.push({ name: c[0].replace(/\s+/g, ''), etf, ann, eff, add: [], out: [], url }); }
  return out;
}
