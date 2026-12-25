// 整理給 AI：把一檔股票的資料整理成一段文字，貼到 ChatGPT 或 Claude 就能分析，不用金鑰。純計算，可在 Node 測試。
// 只放公開資料：不含持股、股數、成本、停損與追蹤中的計畫。
const n1 = (v, d = 1) => (v == null || !Number.isFinite(v) ? null : v.toFixed(d));
const pct = (v, d = 1) => (v == null || !Number.isFinite(v) ? null : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}%`);
const int = (v) => (v == null || !Number.isFinite(v) ? null : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v)).toLocaleString('en-US')}`);
const day = (s) => String(s || '').slice(0, 10).replaceAll('-', '/');

export const ASKS = {
  full: { label: '整體看一遍', q: ['用三句話說這家公司和股價現在的狀況。', '列出偏多和偏空的理由，每一條都註明根據哪個數字。', '哪些事情會讓你改變看法？我接下來該查什麼？'] },
  risk: { label: '專門挑毛病', q: ['假設我正打算買這檔股票，請當反方，列出最可能讓我賠錢的五個理由，照嚴重程度排。', '每個理由註明根據哪個數字；只是推測的要標出來。', '如果要證明這些擔心是多餘的，我該去查什麼？'] },
  news: { label: '看懂消息', q: ['下面的公告和新聞標題裡，哪些會影響未來兩季的獲利？影響是正面還是負面，大概多大？', '哪些只是雜訊，或股價可能已經反應過了？', '有沒有互相矛盾、需要去看原文確認的地方？'] },
  none: { label: '只放資料', q: [] },
};

// d：{ name, id, date, industry, close, pct, r5, r20, r60, etf60, rs, bias20, bias60, sup, res, odds, cell, revenue, quarters, val, cond, warns, chips, holders, events, anns, news }
export function buildPack(d, ask = 'full') {
  const out = [], q = ASKS[ask]?.q || [], sec = (t, lines) => { const l = lines.filter(Boolean); if (l.length) out.push(`【${t}】`, ...l, ''); };
  const who = `${d.name}（${d.id}）`;
  if (q.length) sec('請你做的事', [`以下是台股${who}的公開資料，截至 ${day(d.date)} 收盤。請只根據這些資料回答，沒寫到的就說資料不足，不要自己補數字。`, ...q.map((x, i) => `${i + 1}. ${x}`), `${q.length + 1}. 用繁體中文、說白話。不要直接叫我買或賣。`]);
  else sec('資料', [`台股${who}的公開資料，截至 ${day(d.date)} 收盤。`]);
  sec('股價', [
    d.industry && `產業：${d.industry}`,
    `收盤 ${d.close}${pct(d.pct) ? `，當天 ${pct(d.pct)}` : ''}`,
    [['近 5 日', d.r5], ['近 20 日', d.r20], ['近 60 日', d.r60]].filter((x) => pct(x[1])).map(([k, v]) => `${k} ${pct(v)}`).join('、') + (pct(d.etf60) ? `（同期 0050 含息 ${pct(d.etf60)}）` : ''),
    d.rs != null && `相對強度 ${d.rs}（近 60 日與近 20 日漲幅在全市場的排名，99 最強、1 最弱）`,
    [pct(d.bias20) && `離月線 ${pct(d.bias20)}`, pct(d.bias60) && `離季線 ${pct(d.bias60)}`, d.sup && `最近支撐 ${d.sup}`, d.res && `最近壓力 ${d.res}`].filter(Boolean).join('、'),
  ]);
  if (d.odds) sec('過去條件差不多的股票', [`條件：${d.cell}。2019 年以來有 ${d.odds.n.toLocaleString('en-US')} 筆，之後 60 個交易日內，收盤曾漲超過 20% 的占 ${Math.round(d.odds.up * 100)}%，曾跌超過 20% 的占 ${Math.round(d.odds.dn * 100)}%（全部股票平均 ${Math.round(d.odds.all.up * 100)}%、${Math.round(d.odds.all.dn * 100)}%）。`]);
  sec('在產業的位置（人工整理，近況有標年月）', d.place || []);
  sec('月營收（年增率，舊到新）', [(d.revenue || []).slice(-12).filter((r) => r.yoy != null).map((r) => `${r.label} ${pct(r.yoy, 0)}`).join('、')]);
  sec('單季財報（舊到新）', (d.quarters || []).slice(-8).map((x) => [`${x.label}：`, x.eps != null && `EPS ${n1(x.eps, 2)}`, pct(x.epsYoy, 0) && `（年增 ${pct(x.epsYoy, 0)}）`, n1(x.gm) && `，毛利率 ${n1(x.gm)}%`, n1(x.om) && `，營益率 ${n1(x.om)}%`].filter(Boolean).join('')));
  const v = d.val || {};
  sec('估值', [[n1(v.per) && `本益比 ${n1(v.per)}`, n1(v.pbr, 2) && `股價淨值比 ${n1(v.pbr, 2)}`, n1(v.yld, 2) && `殖利率 ${n1(v.yld, 2)}%`, n1(v.eps4, 2) && `近四季 EPS ${n1(v.eps4, 2)}`, n1(v.roe) && `近四季 ROE ${n1(v.roe)}%`].filter(Boolean).join('、'), v.perRank != null && `本益比在過去三年的位置：比 ${Math.round(v.perRank)}% 的時間貴`]);
  sec('營運變化', [d.cond && `體質分 ${d.cond.score}（1 到 99，和全市場比；近三月營收年增最低 ${pct(d.cond.revMin3)}、本業獲利增減占去年同季營收 ${pct(d.cond.opChg)}、毛利率比去年同季 ${d.cond.gmChg > 0 ? '+' : d.cond.gmChg < 0 ? '−' : ''}${n1(Math.abs(d.cond.gmChg))} 個百分點）`, ...(d.warns || []).map((x) => `警訊：${x}`)]);
  const c = d.chips || {};
  sec('籌碼（張）', [[int(c.f5) && `外資近 5 日 ${int(c.f5)}`, int(c.t5) && `投信近 5 日 ${int(c.t5)}`, int(c.f20) && `外資近 20 日 ${int(c.f20)}`, int(c.t20) && `投信近 20 日 ${int(c.t20)}`].filter(Boolean).join('、'), d.holders && `千張大戶持股 ${n1(d.holders.big, 2)}%，比上週 ${d.holders.chg > 0 ? '+' : d.holders.chg < 0 ? '−' : ''}${n1(Math.abs(d.holders.chg), 2)} 個百分點`, c.notes?.length && `訊號：${c.notes.join('、')}`]);
  sec('接下來的事', (d.events || []).slice(0, 6).map((e) => `${day(e.date)} ${e.t}`));
  sec('近 45 天公告', (d.anns || []).slice(0, 8).map((a) => `${day(a.d)} ${String(a.s).slice(0, 90)}`));
  sec('近期新聞標題（媒體寫的，可能有誤）', (d.news || []).slice(0, 10).map((x) => `${day(x.date)} ${String(x.title).slice(0, 90)}${x.source ? `（${x.source}）` : ''}`));
  out.push('資料來源：證交所、櫃買中心、公開資訊觀測站、集保結算所、Yahoo 財經、Google 新聞。');
  return out.join('\n');
}
