// 法人動向（純計算）：全市場籌碼存檔（archive.js，每天外資、投信、自營商買賣超張數）＋全市場收盤（market.js）。
// 不增加任何查詢。金額 = 買賣超張數 × 1000 股 × 當天收盤。
//   資金流向：依細分類加總，看法人在買哪些族群
//   排行：買超、賣超、連買、連賣前 20 名
export const WHO = { all: '三大法人', f: '外資', t: '投信', d: '自營商' };
const K = { f: 0, t: 1, d: 2 };
const pick = (v, who) => (who === 'all' ? (v[0] || 0) + (v[1] || 0) + (v[2] || 0) : v[K[who]] || 0);

// 存檔裡上市、上櫃法人都抓到的日子（舊到新）
export function instDays(arc) {
  return (arc || []).filter((r) => r?.i && r.ok?.twI && r.ok?.otcI).sort((a, b) => a.date.localeCompare(b.date));
}

function priceIndex(market) {
  const ix = new Map();
  (market?.dates || []).forEach((d, i) => ix.set(d, i));
  return ix;
}

// 最近 n 天每檔累計：{ id: { lots, amt（元）, vol（同期成交張數）, ret（同期漲跌，小數） } }
export function cumulate(days, market, { who = 'all', n = 1 } = {}) {
  const win = days.slice(-n);
  if (!win.length) return {};
  const ix = priceIndex(market);
  const P = market?.prices || [];
  const lastP = P[P.length - 1] || {};
  const out = {};
  for (const r of win) {
    const pi = ix.get(r.date);
    const px = pi == null ? lastP : P[pi] || {};
    for (const [id, v] of Object.entries(r.i)) {
      const lots = pick(v, who);
      const close = px[id]?.[0] ?? lastP[id]?.[0];
      const o = (out[id] ||= { lots: 0, amt: 0, vol: 0, ret: 1 });
      o.lots += lots;
      if (close) o.amt += lots * 1000 * close;
      o.vol += px[id]?.[1] || 0;
      if (pi != null && px[id]) o.ret *= 1 + (px[id][2] || 0);
    }
  }
  for (const o of Object.values(out)) o.ret -= 1;
  return out;
}

// 連續買超（正）或賣超（負）幾天，從最新一天往回算；days 全部都同方向時回傳 days.length（畫面寫「N 天以上」）
export function streakOf(days, id, who = 'all') {
  let n = 0, dir = 0;
  for (let k = days.length - 1; k >= 0; k--) {
    const v = days[k].i[id];
    const x = v ? pick(v, who) : 0;
    const s = Math.sign(x);
    if (!s) break;
    if (!dir) dir = s;
    if (s !== dir) break;
    n++;
  }
  return n * dir;
}

// 排行：side = buy | sell | sbuy（連買）| ssell（連賣）
// 連買、連賣依天數排，同天數看連續期間的金額；連續期間累計不到 minAmt（預設 1,000 萬）的不列，避免每天買一兩張的冷門股
export function ranking(days, market, { who = 'all', n = 1, side = 'buy', top = 20, minAmt = 1e7, catOf = () => '' } = {}) {
  if (!days.length) return [];
  if (side === 'buy' || side === 'sell') {
    const c = cumulate(days, market, { who, n });
    const sgn = side === 'buy' ? 1 : -1;
    return Object.entries(c)
      .filter(([, o]) => o.amt * sgn > 0)
      .sort((a, b) => (b[1].amt - a[1].amt) * sgn)
      .slice(0, top)
      .map(([id, o]) => ({ id, ...o, pctVol: o.vol ? o.lots / o.vol : null, streak: streakOf(days, id, who), cat: catOf(id) }));
  }
  const sgn = side === 'sbuy' ? 1 : -1;
  const last = days.at(-1).i;
  const ix = priceIndex(market);
  const P = market?.prices || [];
  const lastP = P[P.length - 1] || {};
  // 單一股票最近 k 天的累計（只算這一檔，避免每檔都把全市場重算一次）
  const one = (id, k) => {
    const o = { lots: 0, amt: 0, vol: 0, ret: 1 };
    for (const r of days.slice(-k)) {
      const pi = ix.get(r.date);
      const px = pi == null ? lastP : P[pi] || {};
      const lots = r.i[id] ? pick(r.i[id], who) : 0;
      const close = px[id]?.[0] ?? lastP[id]?.[0];
      o.lots += lots;
      if (close) o.amt += lots * 1000 * close;
      o.vol += px[id]?.[1] || 0;
      if (pi != null && px[id]) o.ret *= 1 + (px[id][2] || 0);
    }
    o.ret -= 1;
    return o;
  };
  const rows = [];
  for (const id of Object.keys(last)) {
    const s = streakOf(days, id, who);
    if (s * sgn < 2) continue;
    const o = one(id, Math.abs(s));
    if (Math.abs(o.amt) < minAmt) continue;
    rows.push({ id, ...o, pctVol: o.vol ? o.lots / o.vol : null, streak: s, cat: catOf(id) });
  }
  return rows.sort((a, b) => Math.abs(b.streak) - Math.abs(a.streak) || Math.abs(b.amt) - Math.abs(a.amt)).slice(0, top);
}

// 資金流向（任意族群）：groups = [{ name, ids }]，一檔可以在好幾個族群（題材會重疊）。回傳格式同 flowByCat，cat 是族群名稱
export function flowByGroups(days, market, groups, { who = 'all', n = 1, minN = 3 } = {}) {
  const c = cumulate(days, market, { who, n });
  const out = [];
  for (const g of groups) {
    const members = g.ids.filter((id) => c[id]).map((id) => ({ id, ...c[id] }));
    if (members.length < minN) continue;
    const amt = members.reduce((s, x) => s + x.amt, 0);
    const sg = Math.sign(amt) || 1;
    out.push({
      cat: g.name, amt, n: members.length,
      buyN: members.filter((x) => x.lots > 0).length, sellN: members.filter((x) => x.lots < 0).length,
      ret: members.reduce((s, x) => s + x.ret, 0) / members.length,
      members: members.sort((a, b) => b.amt - a.amt),
      top: members.filter((m) => m.amt * sg > 0).sort((a, b) => (b.amt - a.amt) * sg).slice(0, 3),
    });
  }
  return out.sort((a, b) => b.amt - a.amt);
}

// 資金流向：依細分類加總。回傳所有分類（金額由多到少）：{ cat, amt, n（有成交的家數）, buyN, sellN, top: 貢獻最大的 3 檔, ret（平均漲跌） }
export function flowByCat(days, market, catOf, { who = 'all', n = 1, skip = /^(ETF|其他|綜合|存託憑證|管理股票)$/ } = {}) {
  const c = cumulate(days, market, { who, n });
  const g = {};
  for (const [id, o] of Object.entries(c)) {
    const cat = catOf(id);
    if (!cat || skip.test(cat)) continue;
    const x = (g[cat] ||= { cat, amt: 0, n: 0, buyN: 0, sellN: 0, rets: [], members: [] });
    x.amt += o.amt;
    x.n++;
    if (o.lots > 0) x.buyN++;
    else if (o.lots < 0) x.sellN++;
    x.rets.push(o.ret);
    x.members.push({ id, ...o });
  }
  return Object.values(g)
    .filter((x) => x.n >= 3)
    .map(({ rets, members, ...x }) => {
      const sg = Math.sign(x.amt) || 1;
      return { ...x, ret: rets.reduce((s, v) => s + v, 0) / rets.length, members: members.sort((a, b) => b.amt - a.amt), top: members.filter((m) => m.amt * sg > 0).sort((a, b) => (b.amt - a.amt) * sg).slice(0, 3) };
    })
    .sort((a, b) => b.amt - a.amt);
}
