// 今天為什麼漲跌：把一檔的漲跌拆成「全市場平均 ＋ 同業 ＋ 自己」，三項相加等於當天漲跌。純計算，可在 Node 測試。
// 用全市場平均（每檔一樣重）而不是加權指數：加權常被台積電一檔帶著走，會把其他股票都算成「比大盤弱」。
const MIN_VALUE = 1e7, MIN_PEERS = 4;
const isStock = (id) => /^[1-9]\d{3}$/.test(id);

// 當天的全市場與各細分類平均，一天算一次就好
export function dayStats(market, fine) {
  const P = market?.prices?.at(-1);
  if (!P) return null;
  const ids = Object.keys(P).filter((id) => isStock(id) && Number.isFinite(P[id][2]) && P[id][0] * P[id][1] * 1000 >= MIN_VALUE);
  if (ids.length < 300) return null; // 只抓到一部分時不算
  const cat = {};
  let s = 0;
  for (const id of ids) { const r = P[id][2]; s += r; const c = fine?.[id]; if (c) { (cat[c] ||= { s: 0, n: 0, ids: new Set() }).s += r; cat[c].n++; cat[c].ids.add(id); } }
  return { date: market.dates.at(-1), P, fine, mkt: (s / ids.length) * 100, n: ids.length, cat };
}
export function decompose(st, id) {
  const v = st?.P[id];
  if (!v || !Number.isFinite(v[2])) return null;
  const r = v[2] * 100, name = st.fine?.[id] || '', c = st.cat[name], self = c?.ids.has(id);
  const n = c ? c.n - (self ? 1 : 0) : 0;
  const avg = n >= MIN_PEERS ? ((c.s - (self ? v[2] : 0)) / n) * 100 : null;
  const out = { date: st.date, r, mkt: st.mkt, peer: avg == null ? null : avg - st.mkt, own: r - (avg ?? st.mkt), cat: avg == null ? '' : name, n: avg == null ? 0 : n };
  return { ...out, why: reason(out) };
}
// 哪一項最能解釋：和漲跌同方向、占一半以上，而且明顯比第二大的多（1.3 倍），不然就說幾個原因都有
export function reason({ r, mkt, peer, own }) {
  if (Math.abs(r) < 1.5) return { k: 'flat', t: '漲跌不大' };
  const w = r > 0 ? '漲' : '跌', d = Math.sign(r);
  const [a, b] = [['mkt', mkt, `主要是整個市場一起${w}`], ['peer', peer, `主要是同業一起${w}`], ['own', own, peer == null ? '同業樣本不足，僅能比較大盤差異' : '主要是自己的因素']].filter((x) => x[1] != null).map((x) => [x[0], x[1] * d, x[2]]).sort((x, y) => y[1] - x[1]);
  return a[1] >= Math.abs(r) / 2 && a[1] >= 1.3 * b[1] ? { k: a[0], t: a[2] } : { k: 'mix', t: '幾個原因都有' };
}
