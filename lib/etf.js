// ETF 頁的計算：搜尋、重疊、合併前十大、模擬加入、折溢價有沒有偏離平常、規模變化。純計算，可在 Node 測試。
export const KIND = { tw: '台股', fx: '海外', bond: '債券', lev: '槓桿反向', other: '其他' };
// etf.json 的一列轉成物件
export const row = (r) => ({ id: r[0], name: r[1], iss: r[2], kind: r[3], units: r[4], nav: r[5], price: r[6], prem: r[7], idx: r[8], wd: r[9], aum: r[4] > 0 && r[5] > 0 ? r[4] * r[5] : null });
export const isEtf = (id) => /^00\d{2,4}[A-Z]?$/.test(id || '');
const norm = (s) => String(s || '').normalize('NFKC').replace(/臺/g, '台').toUpperCase();
// 找 ETF：代號、名稱、投信、指數都能找；holds 給股票代號，就只列有這檔成分的
export function search(list, { q = '', kind = '', holds = '', w = {}, sort = 'aum', flow = null } = {}) {
  const t = norm(q).split(/\s+/).filter(Boolean);
  const l = list.filter((x) => (!kind || x.kind === kind) && t.every((k) => norm(`${x.id} ${x.name} ${x.iss} ${x.idx}`).includes(k)) && (!holds || weightOf(w[x.id], holds) > 0));
  const key = { aum: (x) => -(x.aum ?? -1), prem: (x) => -Math.abs(x.prem ?? 0), in: (x) => -(flow?.(x.id) ?? -Infinity), out: (x) => flow?.(x.id) ?? Infinity, hold: (x) => -(weightOf(w[x.id], holds) ?? 0), id: (x) => x.id }[holds && sort === 'aum' ? 'hold' : sort];
  return l.sort((a, b) => { const p = key(a), r = key(b); return p < r ? -1 : p > r ? 1 : a.id < b.id ? -1 : 1; });
}
export const weightOf = (h, id) => h?.w?.find((x) => x[0] === id)?.[1] ?? null;
const map = (h) => new Map((h?.w || []).map((x) => [x[0], x[1]]));
// 兩檔重疊：同一家公司取較小的權重加總
export function overlap(a, b) {
  const A = map(a), B = map(b), same = [];
  for (const [id, x] of A) if (B.has(id)) same.push({ id, a: x, b: B.get(id), min: Math.min(x, B.get(id)) });
  return { pct: same.reduce((s, x) => s + x.min, 0), same: same.sort((x, y) => y.min - x.min), onlyA: [...A].filter(([id]) => !B.has(id)).sort((x, y) => y[1] - x[1]), onlyB: [...B].filter(([id]) => !A.has(id)).sort((x, y) => y[1] - x[1]) };
}
// 合起來看。parts：[{ id, amt 金額 }]，股票直接算自己，ETF 拆成成分股。沒有成分資料的部分放在 unknown，不推估
export function merge(parts, w) {
  const m = {}, unknown = []; let total = 0, unk = 0;
  for (const { id, amt } of parts) {
    if (!(amt > 0)) continue; total += amt;
    if (!isEtf(id)) { const x = (m[id] ||= { id, amt: 0, direct: 0, via: {} }); x.amt += amt; x.direct += amt; continue; }
    let left = amt;
    for (const [s, p] of w[id]?.w || []) { const v = (amt * p) / 100, x = (m[s] ||= { id: s, amt: 0, direct: 0, via: {} }); x.amt += v; x.via[id] = (x.via[id] || 0) + v; left -= v; }
    if (left > amt * 0.005) { unknown.push({ id, amt: left, pct: (left / amt) * 100 }); unk += left; }
  }
  const rows = Object.values(m).map((x) => ({ ...x, pct: (x.amt / total) * 100 })).sort((a, b) => b.amt - a.amt);
  return { total, rows, top10: rows.slice(0, 10).reduce((s, x) => s + x.pct, 0), top1: rows[0] || null, unknown, unk: total ? (unk / total) * 100 : 0 };
}
// 折溢價有沒有偏離平常：和它自己過去比。至少 20 天資料才判斷，而且要偏離 0.3 個百分點以上，避免把很小的波動當異常
export function premium(hist) {
  const p = (hist || []).filter((r) => r[2] > 0 && r[3] > 0).map((r) => [r[0], (r[3] / r[2] - 1) * 100]);
  if (!p.length) return null;
  const now = p.at(-1)[1], old = p.slice(0, -1).map((x) => x[1]), n = old.length, avg = n ? old.reduce((a, b) => a + b, 0) / n : null, sd = n > 1 ? Math.sqrt(old.reduce((a, b) => a + (b - avg) ** 2, 0) / (n - 1)) : null;
  return { series: p, now, avg, sd, n, odd: n >= 20 && Math.abs(now - avg) >= Math.max(0.3, 2 * sd) ? (now > avg ? 'hi' : 'lo') : null };
}
// 規模與單位數變化。單位數增加代表有人申購，減少代表有人贖回
export function sizeChange(hist, n) {
  const h = (hist || []).filter((r) => r[1] > 0 && r[2] > 0); if (h.length <= n) return null;
  const a = h.at(-1), b = h.at(-1 - n); return { from: b[0], to: a[0], units: a[1] - b[1], pct: (a[1] / b[1] - 1) * 100, flow: (a[1] - b[1]) * a[2] };
}
// 多檔合併後和加入前比：前十大占比、最大一檔、同一產業占比
export function groupBy(rows, catOf) { const m = {}; for (const x of rows) { const c = catOf(x.id) || '未分類'; m[c] = (m[c] || 0) + x.pct; } return Object.entries(m).map(([name, pct]) => ({ name, pct })).sort((a, b) => b.pct - a.pct); }
// 實收股息統計：依年度。receipts：[{ id, date, cash }]
export function byYear(receipts) {
  const o = {}; for (const r of receipts) { const y = String(r.date).slice(0, 4), x = (o[y] ||= { y, sum: 0, ids: {}, m: Array(12).fill(0) }); x.sum += +r.cash || 0; x.ids[r.id] = (x.ids[r.id] || 0) + (+r.cash || 0); x.m[+String(r.date).slice(5, 7) - 1] += +r.cash || 0; }
  return Object.values(o).sort((a, b) => b.y - a.y);
}

// 近 n 天申購贖回的金額：每天的單位數變化乘當天淨值再加總，股價漲跌不會混進來。天數不夠就不算。
// 單位數一天變動超過一半多半是分割或合併，不是申贖，也不算
export function creations(hist, n = 5) {
  const h = (hist || []).filter((r) => r[1] > 0 && r[2] > 0).slice(-n - 1); if (h.length < 3) return null; let v = 0;
  for (let i = 1; i < h.length; i++) { const r = h[i][1] / h[i - 1][1]; if (r > 1.5 || r < 2 / 3) return null; v += (h[i][1] - h[i - 1][1]) * h[i][2]; }
  return { v, days: h.length - 1, from: h[0][0], to: h.at(-1)[0] };
}
// 這檔 ETF 最近一次對某家公司的調整
export function lastMove(h, id) { for (const l of h?.log || []) for (const [k, t] of [['new', '新增'], ['out', '剔除'], ['add', '加碼'], ['cut', '減碼']]) { const r = l[k]?.find((x) => x[0] === id); if (r) return { d: l.d, kind: k, t, v: r[1] }; } return null; }
// 指數公告對到哪些 ETF：公告有寫代號就用代號，沒寫的用追蹤的指數名稱比（全名相同）
export function fundsOf(x, list) { const nm = (s) => norm(s).replace(/\s+/g, ''), t = nm(x.name); return [...new Set([...x.etf, ...list.filter((e) => e.idx && nm(e.idx) === t).map((e) => e.id)])]; }
