// 持股成本：{ id: { cost: 每股成本, lots: 張數 } }，存在 sync 跨電腦同步
// 損益未計手續費與證交稅

export async function getHoldings() {
  const { holdings } = await chrome.storage.sync.get('holdings');
  return holdings || {};
}

export async function setHolding(id, h) {
  const all = await getHoldings();
  if (h && h.lots > 0 && h.cost > 0) all[id] = { cost: h.cost, lots: h.lots };
  else delete all[id];
  await chrome.storage.sync.set({ holdings: all });
  return all;
}

// a：analyze() 的結果
export function position(h, a) {
  if (!h || !a || a.empty) return null;
  const shares = h.lots * 1000;
  const value = a.last.close * shares;
  const costTotal = h.cost * shares;
  const pnl = value - costTotal;
  return {
    ...h,
    shares,
    value,
    costTotal,
    pnl,
    pnlPct: (a.last.close / h.cost - 1) * 100,
    today: a.chg * shares,
  };
}

export function portfolio(holdings, analyses) {
  const rows = Object.entries(holdings).map(([id, h]) => ({ id, p: position(h, analyses[id]) })).filter((r) => r.p);
  if (!rows.length) return null;
  const sum = (k) => rows.reduce((s, r) => s + r.p[k], 0);
  const value = sum('value');
  const cost = sum('costTotal');
  return {
    count: rows.length,
    value,
    cost,
    pnl: value - cost,
    pnlPct: cost ? (value / cost - 1) * 100 : 0,
    today: sum('today'),
    weights: rows.map((r) => ({ id: r.id, w: (r.p.value / value) * 100 })),
  };
}
