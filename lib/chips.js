// 籌碼分析：法人、融資融券、借券、券商分點。純計算，不碰瀏覽器 API，可在 Node 測試。
// K 棒 daily：{ time, close, volume(張) }，已做除權息還原，所以成本估算和現價可以直接比。
import { streak, instDaily } from './indicators.js';

const sum = (a) => a.reduce((s, x) => s + (x || 0), 0);
const pctOf = (a, b) => (b ? (a / b) * 100 : null);
const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

function closeMap(daily) {
  return new Map(daily.map((x, i) => [x.time, i]));
}
function volSum(daily, endDate, n) {
  const idx = closeMap(daily).get(endDate);
  if (idx == null || idx + 1 < n) return null;
  return sum(daily.slice(idx + 1 - n, idx + 1).map((x) => x.volume));
}

// ---------- 三大法人 ----------
// instD：instDaily 的結果 [{ date, foreign, trust, dealer, total }]（張）
// opts.issued：發行張數；opts.hold：外資持股比例序列 [{ date, pct }]
export function instStats(instD, daily, { issued = null, hold = [] } = {}) {
  if (!instD?.length || !daily?.length) return null;
  const ci = closeMap(daily);
  const rows = instD.filter((r) => ci.has(r.date));
  if (!rows.length) return null;
  const last = rows.at(-1);
  const win = (n) => {
    const w = rows.slice(-n);
    const vol = volSum(daily, last.date, w.length);
    const o = { n: w.length, f: sum(w.map((x) => x.foreign)), t: sum(w.map((x) => x.trust)), d: sum(w.map((x) => x.dealer)) };
    o.tot = o.f + o.t + o.d;
    o.fPct = r1(pctOf(o.f, vol));
    o.tPct = r1(pctOf(o.t, vol));
    return o;
  };
  // 買超均價：近 20 日有買超的日子，以買超張數加權的收盤價
  const costOf = (k, n = 20) => {
    let q = 0, v = 0;
    for (const r of rows.slice(-n)) if (r[k] > 0) { q += r[k]; v += r[k] * daily[ci.get(r.date)].close; }
    if (q <= 0) return null;
    const c = v / q;
    return { cost: c, gap: (daily.at(-1).close / c - 1) * 100, lots: q };
  };
  const lastVol = daily[ci.get(last.date)].volume;
  // 土洋：外資與投信同一天同方向，而且合計至少佔成交量 3%
  let tuyang = null;
  if (last.foreign && last.trust && lastVol > 0 && (Math.abs(last.foreign) + Math.abs(last.trust)) / lastVol >= 0.03) {
    tuyang = Math.sign(last.foreign) === Math.sign(last.trust) ? Math.sign(last.foreign) : 0;
  }
  const s60 = win(60);
  const hs = hold.filter((h) => h.pct != null);
  let holdTrend = null;
  if (hs.length >= 2) {
    const ref = hs[Math.max(0, hs.length - 21)];
    holdTrend = { date: hs.at(-1).date, pct: hs.at(-1).pct, chg: hs.at(-1).pct - ref.pct, from: ref.date };
  }
  return {
    date: last.date,
    last,
    lastVol,
    w5: win(5), w20: win(20), w60: s60,
    fs: streak(rows.map((x) => x.foreign)),
    ts: streak(rows.map((x) => x.trust)),
    ds: streak(rows.map((x) => x.dealer)),
    fCost: costOf('foreign'),
    tCost: costOf('trust'),
    tuyang,
    trustShare: issued ? Math.round((s60.t / issued) * 10000) / 100 : null, // 投信 60 日累計買超佔股本（%）
    holdTrend,
    fEvent: instEvent(rows, daily, 'foreign'),
    tEvent: instEvent(rows, daily, 'trust'),
    days: rows.length,
    recent: rows.slice(-20),
  };
}

// 事件研究：這檔過去法人大買（買超佔成交量在自己的前 10%）之後 5 個交易日的報酬，對照所有日子的平均
export function instEvent(rows, daily, k, h = 5) {
  const ci = closeMap(daily);
  const all = [];
  for (const r of rows) {
    const i = ci.get(r.date);
    if (i == null || i + h >= daily.length || !daily[i].volume) continue;
    all.push({ x: r[k] / daily[i].volume, ret: (daily[i + h].close / daily[i].close - 1) * 100 });
  }
  if (all.length < 60) return null;
  const xs = all.map((a) => a.x).sort((a, b) => a - b);
  const hi = xs[Math.floor(xs.length * 0.9)];
  const lo = xs[Math.floor(xs.length * 0.1)];
  const base = sum(all.map((a) => a.ret)) / all.length;
  const pick = (f) => {
    const e = all.filter(f);
    if (e.length < 8) return { n: e.length };
    return { n: e.length, avg: sum(e.map((a) => a.ret)) / e.length, win: e.filter((a) => a.ret > 0).length / e.length };
  };
  return { h, base, baseWin: all.filter((a) => a.ret > 0).length / all.length, buy: hi > 0 ? pick((a) => a.x >= hi) : { n: 0 }, sell: lo < 0 ? pick((a) => a.x <= lo) : { n: 0 }, total: all.length };
}

// ---------- 融資融券、借券 ----------
// mg：[{ date, fin, short, lim?, off? }]（張）；sbl：[{ date, bal }]（借券賣出餘額，張）；susp：[{ date, end, reason }]
export function marginStats(mg, daily, { sbl = [], susp = [], today = null } = {}) {
  if (!mg?.length || !daily?.length) return null;
  const ci = closeMap(daily);
  const rows = mg.filter((r) => ci.has(r.date) && r.fin != null);
  if (rows.length < 2) return null;
  const last = rows.at(-1);
  const at = (n) => rows[Math.max(0, rows.length - 1 - n)];
  const chg = (k, n) => {
    const a = at(n)[k];
    return { lots: last[k] - a, pct: a ? ((last[k] - a) / a) * 100 : null };
  };
  const px = (n) => {
    const i = ci.get(last.date), j = ci.get(at(n).date);
    return (daily[i].close / daily[j].close - 1) * 100;
  };
  // 價格與融資的方向：漲跌 2% 以上、融資增減 3% 以上才算
  const div = (n) => {
    const p = px(n), f = chg('fin', n).pct;
    if (f == null || Math.abs(p) < 2 || Math.abs(f) < 3) return { key: 'flat', p, f };
    return { key: p > 0 ? (f > 0 ? 'chase' : 'clean') : (f > 0 ? 'catch' : 'flush'), p, f };
  };
  const ratio = last.fin ? (last.short / last.fin) * 100 : null;
  const ratio20 = at(20).fin ? (at(20).short / at(20).fin) * 100 : null;
  const vol = daily[ci.get(last.date)].volume;
  const p5 = px(5);
  const s5 = chg('short', 5);
  const squeeze = ratio != null && ratio >= 30 && s5.lots > 0 && p5 > 0 && last.short >= 500;
  // 停券：今天以後還沒結束的最近一次
  const nextSusp = today ? susp.filter((s) => (s.end || s.date) >= today).sort((a, b) => (a.date < b.date ? -1 : 1))[0] || null : null;
  return {
    date: last.date,
    last,
    fin5: chg('fin', 5), fin20: chg('fin', 20), short5: s5, short20: chg('short', 20),
    util: last.lim ? (last.fin / last.lim) * 100 : null,
    ratio, ratio20,
    div5: div(5), div20: div(20),
    est: marginCost(rows, daily),
    dayTrade: last.off != null && vol > 0 ? (last.off / vol) * 100 : null,
    squeeze,
    susp: nextSusp,
    sbl: sblStats(sbl, daily),
    series: rows.slice(-60).map((r) => ({ date: r.date, fin: r.fin, short: r.short })),
  };
}

// 融資估計成本：融資餘額增加的那天，以收盤價加權進成本；減少時成本不變（假設平均賣出）。
// 需要至少 120 天才估，前面的誤差會被後面的資料稀釋。維持率以融資六成估算：現價 ÷（成本 × 0.6）。
export function marginCost(rows, daily) {
  if (rows.length < 120) return null;
  const ci = closeMap(daily);
  let bal = rows[0].fin, cost = daily[ci.get(rows[0].date)].close;
  for (let k = 1; k < rows.length; k++) {
    const d = rows[k].fin - bal;
    const c = daily[ci.get(rows[k].date)].close;
    if (d > 0 && bal + d > 0) cost = (cost * bal + c * d) / (bal + d);
    bal = rows[k].fin;
  }
  if (!(bal > 0) || !(cost > 0)) return null;
  const close = daily[ci.get(rows.at(-1).date)].close;
  const ratio = (close / (cost * 0.6)) * 100;
  return { cost, ratio, callPrice: cost * 0.6 * 1.3, gap: (close / cost - 1) * 100 };
}

export function sblStats(sbl, daily) {
  if (!sbl?.length) return null;
  const last = sbl.at(-1);
  const at = (n) => sbl[Math.max(0, sbl.length - 1 - n)];
  const ci = closeMap(daily);
  const i = ci.get(last.date) ?? daily.length - 1;
  const v20 = sum(daily.slice(Math.max(0, i - 19), i + 1).map((x) => x.volume)) / Math.min(20, i + 1);
  const c = (n) => ({ lots: last.bal - at(n).bal, pct: at(n).bal ? ((last.bal - at(n).bal) / at(n).bal) * 100 : null });
  return { date: last.date, bal: last.bal, c5: c(5), c20: c(20), days: v20 > 0 ? last.bal / v20 : null };
}

// ---------- 券商分點 ----------
// 分點逐日進出 → 隔日沖傾向：大買（買超在自己的買超日裡排前半，至少 10 張）的隔一個交易日，賣掉一半以上算一次
export function dayTraderScore(rows, tradingDates) {
  if (!rows?.length) return null;
  const by = new Map(rows.map((r) => [r.date, r]));
  const pos = rows.filter((r) => r.net > 0).map((r) => r.net).sort((a, b) => a - b);
  if (!pos.length) return { n: 0, verdict: 'few' };
  const th = Math.max(10, pos[Math.floor(pos.length / 2)]);
  const ti = new Map(tradingDates.map((d, i) => [d, i]));
  let n = 0, flip = 0;
  for (const r of rows) {
    if (r.net < th) continue;
    const i = ti.get(r.date);
    if (i == null || i + 1 >= tradingDates.length) continue;
    n++;
    const nx = by.get(tradingDates[i + 1]);
    if (nx && nx.net <= -0.5 * r.net) flip++;
  }
  if (n < 5) return { n, flip, verdict: 'few' };
  const rate = flip / n;
  return { n, flip, rate, verdict: rate >= 0.6 ? 'flip' : rate >= 0.35 ? 'short' : 'hold' };
}
export const DT_LABEL = { flip: '隔日沖', short: '短進短出', hold: '偏波段', few: '樣本少' };

// brk：loadBroker 的結果；det：{ 'bhid/b': 逐日明細 }
export function brokerStats(brk, daily, { isForeign = () => false } = {}) {
  if (!brk || !daily?.length) return null;
  const ci = closeMap(daily);
  const series = (brk.daily || []).filter((r) => r.net != null && ci.has(r.date)).map((r) => {
    const v = daily[ci.get(r.date)].volume;
    return { date: r.date, net: r.net, vol: v, pct: v ? (r.net / v) * 100 : null };
  });
  const tradingDates = daily.map((x) => x.time);
  const tag = (x) => {
    const dt = brk.det?.[x.bhid + '/' + x.b]?.rows ? dayTraderScore(brk.det[x.bhid + '/' + x.b].rows, tradingDates) : null;
    return { ...x, foreign: isForeign(x.name), dt };
  };
  const per = {};
  for (const [n, p] of Object.entries(brk.p || {})) {
    if (!p) continue;
    const v = volSum(daily, p.date, Number(n));
    const close = ci.has(p.date) ? daily[ci.get(p.date)].close : daily.at(-1).close;
    per[n] = {
      ...p,
      buy: p.buy.map(tag),
      sell: p.sell.map(tag),
      vol: v,
      conc: v && p.sumBuy != null && p.sumSell != null ? ((p.sumBuy - p.sumSell) / v) * 100 : null,
      buyGap: p.avgBuy ? (daily.at(-1).close / p.avgBuy - 1) * 100 : null,
      sellGap: p.avgSell ? (daily.at(-1).close / p.avgSell - 1) * 100 : null,
      fNet: sum(p.buy.filter((x) => isForeign(x.name)).map((x) => x.net)) + sum(p.sell.filter((x) => isForeign(x.name)).map((x) => x.net)),
      close,
    };
  }
  const nets = series.map((x) => x.net);
  const s = (n) => {
    const w = series.slice(-n);
    const vv = sum(w.map((x) => x.vol));
    return { n: w.length, net: sum(w.map((x) => x.net)), pct: vv ? (sum(w.map((x) => x.net)) / vv) * 100 : null };
  };
  return { date: series.at(-1)?.date || null, series, streak: streak(nets), s5: s(5), s20: s(20), per };
}

// ---------- 訊號 ----------
// 回傳 [{ t, d, key, kind }]：kind 'event' 是今天新發生，'state' 是持續狀態。key 對應指標成績單。
// lastDate：本股最新交易日，資料日期不是這天的不出訊號（避免拿舊資料當今天的）
export function chipSignals({ inst = null, margin = null, broker = null, lastDate = null } = {}) {
  const out = [];
  const fresh = (d) => !lastDate || d === lastDate;
  if (inst && fresh(inst.date)) {
    if (inst.tuyang === 1) out.push({ t: '土洋同買（外資、投信同步買超）', d: 1, key: 'tuyang', kind: 'event' });
    else if (inst.tuyang === -1) out.push({ t: '土洋同賣（外資、投信同步賣超）', d: -1, key: 'tuyang', kind: 'event' });
    else if (inst.tuyang === 0) out.push({ t: '土洋對作（外資、投信方向相反）', d: 0, key: null, kind: 'state' });
    if (inst.trustShare != null && inst.trustShare >= 2) out.push({ t: `投信近 60 日買超佔股本 ${inst.trustShare.toFixed(1)}%`, d: 0, key: null, kind: 'state' });
    if (inst.holdTrend && Math.abs(inst.holdTrend.chg) >= 1) out.push({ t: `外資持股比例近一個月${inst.holdTrend.chg > 0 ? '增加' : '減少'} ${Math.abs(inst.holdTrend.chg).toFixed(1)} 個百分點`, d: Math.sign(inst.holdTrend.chg), key: null, kind: 'state' });
  }
  if (margin && fresh(margin.date)) {
    const d5 = margin.div5;
    if (d5.key === 'catch') out.push({ t: `價跌資增：5 日跌 ${Math.abs(d5.p).toFixed(1)}%、融資增 ${d5.f.toFixed(1)}%`, d: -1, key: 'mDiv', kind: 'event' });
    else if (d5.key === 'clean') out.push({ t: `價漲資減：5 日漲 ${d5.p.toFixed(1)}%、融資減 ${Math.abs(d5.f).toFixed(1)}%`, d: 1, key: 'mClean', kind: 'event' });
    if (margin.est && margin.est.ratio < 140) out.push({ t: `融資估計維持率 ${Math.round(margin.est.ratio)}%，接近追繳線 130%`, d: -1, key: 'mCall', kind: 'event' });
    if (margin.squeeze) out.push({ t: `券資比 ${margin.ratio.toFixed(0)}% 且融券增加、股價上漲，有軋空條件`, d: 1, key: 'squeeze', kind: 'event' });
    if (margin.util != null && margin.util >= 50) out.push({ t: `融資使用率 ${margin.util.toFixed(0)}%，散戶槓桿偏高`, d: -1, key: null, kind: 'state' });
    if (margin.susp) out.push({ t: `暫停融券賣出 ${margin.susp.date.slice(5).replace('-', '/')}～${(margin.susp.end || '').slice(5).replace('-', '/')}（${margin.susp.reason || '停券'}），期間內融券要強制回補`, d: 0, key: null, kind: 'state' });
    const sb = margin.sbl;
    if (sb && fresh(sb.date) && sb.c5.pct != null && sb.c5.pct >= 10 && sb.days != null && sb.c5.lots / Math.max(1, sb.bal / sb.days) >= 0.5) {
      out.push({ t: `借券賣出 5 日增加 ${sb.c5.pct.toFixed(0)}%（${Math.round(sb.c5.lots).toLocaleString('en-US')} 張）`, d: -1, key: 'sblUp', kind: 'event' });
    }
  }
  if (broker && broker.series.length) {
    const st = broker.streak;
    if (fresh(broker.date) && st.n >= 3) out.push({ t: (st.n === 3 ? '主力轉為連 3 ' : '主力連 ' + st.n + ' ') + (st.dir > 0 ? '買' : '賣'), d: st.dir, key: st.n === 3 ? 'mainF' : null, kind: st.n === 3 ? 'event' : 'state' });
    const p5 = broker.per[5];
    if (p5?.conc != null && fresh(p5.date) && Math.abs(p5.conc) >= 10) out.push({ t: `5 日籌碼集中度 ${p5.conc > 0 ? '+' : ''}${p5.conc.toFixed(1)}%`, d: Math.sign(p5.conc), key: 'conc', kind: 'event' });
    const p1 = broker.per[1];
    if (p1 && fresh(p1.date)) {
      const flip = p1.buy.slice(0, 5).filter((x) => x.dt?.verdict === 'flip');
      const lots = sum(flip.map((x) => x.net));
      if (flip.length && p1.sumBuy && lots / p1.sumBuy >= 0.3) out.push({ t: `隔日沖分點大買 ${lots.toLocaleString('en-US')} 張（${flip.map((x) => x.name).join('、')}），明天留意賣壓`, d: -1, key: 'dayTr', kind: 'event' });
      if (p1.buyGap != null && p1.buyGap < -5 && broker.per[20]?.buyGap != null && broker.per[20].buyGap < -5) out.push({ t: `股價低於近 20 日主力買超均價 ${Math.abs(broker.per[20].buyGap).toFixed(1)}%`, d: 0, key: null, kind: 'state' });
    }
  }
  return out;
}

// 籌碼總評：把訊號的方向加總
export function chipVerdict(signals) {
  const up = signals.filter((s) => s.d > 0), dn = signals.filter((s) => s.d < 0);
  const score = up.length - dn.length;
  return { score, label: score >= 2 ? '籌碼偏多' : score <= -2 ? '籌碼偏空' : up.length || dn.length ? '多空互見' : '沒有明顯訊號', up, dn };
}

// 指標成績單要記的鍵
export const CHIP_JKEYS = {
  tuyang: '土洋同買／同賣', mDiv: '價跌資增', mClean: '價漲資減', mCall: '融資估計維持率接近追繳',
  squeeze: '軋空條件', sblUp: '借券賣出 5 日大增', mainF: '主力轉為連 3 買／賣', conc: '5 日籌碼集中度 ±10%', dayTr: '隔日沖分點大買',
};
export function chipJournal(signals) {
  const out = {};
  for (const s of signals) if (s.key && CHIP_JKEYS[s.key] && s.d) out[s.key] = s.d;
  return out;
}

// 「今天要看的三件事」：只放今天新發生、而且有方向的籌碼訊號。
// 沒有足夠長的法人與融資歷史可以驗證，所以只當背景資訊（5）；持股的偏空訊號往前排（3）
export function chipBriefItems(id, name, signals, { holding = false } = {}) {
  const ev = signals.filter((s) => s.kind === 'event' && s.d);
  if (!ev.length) return [];
  const bear = ev.some((s) => s.d < 0);
  const top = ev.slice(0, 2).map((s) => s.t);
  return [{ pri: holding && bear ? 3 : 5, kind: '籌碼', id, name, text: `${name}：${top.join('、')}`, reasons: top.map((g) => ({ g })) }];
}

// 合併基本資料（個股快取，約 100 天，含交易所補上的今天法人）與延伸資料（chips:，約 400 天）
// pd：patchData 後的個股資料；ext：loadChips 的結果（可為 null）
export function mergeChipData(pd, ext) {
  const m = new Map((ext?.inst || []).map(([date, foreign, trust, dealer]) => [date, { date, foreign, trust, dealer, total: foreign + trust + dealer }]));
  for (const r of instDaily(pd?.inst || [])) m.set(r.date, r);
  const g = new Map((ext?.margin || []).map((r) => [r.date, r]));
  for (const r of pd?.margin || []) g.set(r.date, { ...g.get(r.date), ...r });
  const byDate = (x, y) => (x.date < y.date ? -1 : 1);
  return { instD: [...m.values()].sort(byDate), mg: [...g.values()].sort(byDate) };
}
