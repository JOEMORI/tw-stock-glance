// 計畫與持股追蹤：隔日計畫存下來後，每天收盤自動判定觸發、停損、目標、到期；
// 持股依你填的成本與停損檢查風險。參考 PanWatch 的持股與模擬交易、stock-screener 的「對答案」驗證。
// 上半部是純計算（可在 Node 測試），下半部是 chrome.storage 存取。
// 價格一律用原始（未還原）日 K：還原價會在除權息後改寫過去的價位，造成假的停損。
import { runPlan } from './timemachine.js';
import { streak } from './indicators.js';

// 精簡格式 [date, open, high, low, close, volume] → K 棒
export function rawBars(data) {
  return (data?.price || []).filter((r) => r[4] > 0).map((r) => ({ time: r[0], open: r[1] || r[4], high: r[2] || r[4], low: r[3] || r[4], close: r[4], volume: r[5] }));
}

export const PLAN_STATE = {
  waiting: '等待明天',
  open: '持有中',
  target: '到目標',
  stop: '停損出場',
  expired: '到期出場',
  no_entry: '沒觸發',
};
export const CLOSED = new Set(['target', 'stop', 'expired', 'no_entry']);

// 單一計畫目前的狀態。bars：原始日 K（由舊到新）
export function trackPlan(plan, bars) {
  const fut = bars.filter((b) => b.time > plan.date);
  if (!fut.length) return { state: 'waiting' };
  const hold = plan.holdDays;
  const r = runPlan(plan, fut.slice(0, hold));
  if (r.outcome === 'no_entry') return { state: 'no_entry', closedOn: fut[0].time };
  const exitDay = r.day ? fut[r.day - 1].time : null;
  if (r.outcome === 'target' || r.outcome === 'stop') {
    return { state: r.outcome, fill: r.fill, exit: r.exit, R: r.R, days: r.day, closedOn: exitDay };
  }
  // neither：走完持有期就是到期出場，否則仍在持有
  if (fut.length >= hold) return { state: 'expired', fill: r.fill, exit: r.exit, R: r.R, days: hold, closedOn: exitDay };
  const last = fut.at(-1).close;
  return {
    state: 'open', fill: r.fill, last, R: (last - r.fill) / plan.risk, days: fut.length, left: hold - fut.length,
    toStop: (last / plan.stop - 1) * 100, toTarget: (plan.target / last - 1) * 100,
  };
}

// 狀態變化 → 要通知的事件（prev 為上次存下的狀態）
export function planEvents(plan, prev, cur, name) {
  const ev = [];
  const nm = name || plan.id;
  const was = prev?.state || 'waiting';
  if (cur.state !== was) {
    if (cur.state === 'open') ev.push({ pri: 2, text: `${nm} 隔日計畫已觸發，成交約 ${cur.fill}，停損 ${plan.stop}、目標 ${plan.target}` });
    else if (cur.state === 'target') ev.push({ pri: 2, text: `${nm} 計畫到目標 ${plan.target}，+${cur.R.toFixed(1)}R` });
    else if (cur.state === 'stop') ev.push({ pri: 1, text: `${nm} 計畫碰到停損 ${plan.stop}，${cur.R.toFixed(1)}R${cur.R < -1.05 ? '（跳空，比停損更差）' : ''}` });
    else if (cur.state === 'expired') ev.push({ pri: 3, text: `${nm} 計畫持有 ${plan.holdDays} 天到期，以收盤 ${cur.exit} 出場，${cur.R >= 0 ? '+' : ''}${cur.R.toFixed(1)}R` });
    else if (cur.state === 'no_entry') ev.push({ pri: 4, text: `${nm} 隔天沒碰到觸發價 ${plan.entry}，計畫取消` });
  } else if (cur.state === 'open') {
    if (cur.toStop <= 2) ev.push({ pri: 2, text: `${nm} 收 ${cur.last}，離停損 ${plan.stop} 只剩 ${cur.toStop.toFixed(1)}%` });
    if (cur.left === 1) ev.push({ pri: 3, text: `${nm} 計畫明天到期，目前 ${cur.R >= 0 ? '+' : ''}${cur.R.toFixed(1)}R` });
  }
  return ev.map((e) => ({ ...e, kind: '計畫', id: plan.id }));
}

// 持股風險檢查。ctx：{ bars（原始日 K）, daily（還原日 K，用來算月線）, inst（analyze 的法人，近 10 日）, anns, revenue, name, today }
export function holdingCheck(h, ctx) {
  const bars = ctx.bars || [];
  if (!bars.length) return { alerts: [], pnl: null };
  const last = bars.at(-1);
  const prev = bars.at(-2);
  const nm = ctx.name || h.id;
  const alerts = [];
  const add = (pri, text) => alerts.push({ pri, text: `${nm} ${text}`, kind: '持股', id: h.id });
  const pnlPct = h.cost > 0 ? (last.close / h.cost - 1) * 100 : null;
  const pnl = h.cost > 0 && h.shares > 0 ? (last.close - h.cost) * h.shares : null;
  if (h.stop > 0) {
    const d = (last.close / h.stop - 1) * 100;
    if (last.close <= h.stop) add(1, `收 ${last.close}，已跌破你設的停損 ${h.stop}`);
    else if (d <= 3) add(2, `收 ${last.close}，離你設的停損 ${h.stop} 只剩 ${d.toFixed(1)}%`);
  } else if (pnlPct != null && pnlPct <= -10) {
    add(2, `帳面虧損 ${pnlPct.toFixed(1)}%，還沒設停損`);
  }
  // 月線（還原價算，比較今天和昨天的收盤是否在月線兩側）
  const d = ctx.daily || [];
  if (d.length >= 21 && prev) {
    const ma = (end) => { let s = 0; for (let i = end - 19; i <= end; i++) s += d[i].close; return s / 20; };
    const n = d.length - 1;
    if (d[n - 1].close >= ma(n - 1) && d[n].close < ma(n)) add(5, `今天跌破月線 ${ma(n).toFixed(2)}`); // 七年全市場實測：之後 20 天只少漲 0.4%，不夠付交易成本，只當背景資訊
  }
  const fs = streak((ctx.inst || []).map((x) => x.foreign));
  if (fs.dir < 0 && fs.n >= 3) add(3, `外資連賣 ${fs.n} 天`);
  const ann = (ctx.anns || []).find((a) => a.d >= (prev?.time || last.time));
  if (ann) add(2, `有新公告：${String(ann.s).slice(0, 36)}`);
  const rv = ctx.revenue || [];
  const lr = rv.at(-1);
  if (lr && rv.length > 13) {
    const yoy = (m) => { const x = rv[m]; const ly = rv.find((y) => y.y === x.y - 1 && y.m === x.m); return ly ? x.revenue / ly.revenue - 1 : null; };
    const a = yoy(rv.length - 1), b = yoy(rv.length - 2);
    const fresh = ctx.today && Date.parse(ctx.today) - new Date(Date.UTC(lr.y, lr.m, 1)).getTime() < 15 * 86400000;
    if (fresh && a != null && b != null && a < 0 && b >= 0) add(3, `${lr.m} 月營收年增轉負（${(a * 100).toFixed(1)}%）`);
  }
  return { alerts, pnl, pnlPct, close: last.close, date: last.time };
}

// 已結束計畫的實績，和下單前時光機的預估比對
export function planStats(log) {
  const done = log.filter((p) => CLOSED.has(p.result?.state));
  const entered = done.filter((p) => p.result.state !== 'no_entry');
  const c = { target: 0, stop: 0, expired: 0, no_entry: 0 };
  done.forEach((p) => c[p.result.state]++);
  const avgR = entered.length ? entered.reduce((s, p) => s + p.result.R, 0) / entered.length : null;
  const withTm = entered.filter((p) => p.tm && Number.isFinite(p.tm.target));
  const sides = c.target + c.stop;
  return {
    n: done.length, entered: entered.length, counts: c, avgR,
    hitRate: sides ? c.target / sides : null,
    predicted: withTm.length ? withTm.reduce((s, p) => s + p.tm.target / Math.max(1e-9, p.tm.target + p.tm.stop), 0) / withTm.length : null,
    predictedN: withTm.length,
  };
}

// ---------------------------------------------------------------- 儲存
// 進行中的計畫與持股存在 sync（跨電腦同步、資料量小）；已結束的計畫移到 local 的 planLog。
const MAX_ACTIVE = 40;

export async function getPlans() {
  const { plans } = await chrome.storage.sync.get('plans');
  return Array.isArray(plans) ? plans : [];
}
export async function savePlan(p) {
  const list = await getPlans();
  const pid = `${p.id}-${p.date}-${Date.now().toString(36)}`;
  const slim = {
    pid, id: p.id, name: p.name, date: p.date, entry: p.entry, entryMode: p.entryMode, stop: p.stop, target: p.target,
    targetR: p.targetR, holdDays: p.holdDays, risk: p.risk, setups: p.setups || [], shares: p.shares || 0, tm: p.tm || null, at: Date.now(),
  };
  // 同一檔同一天只留最新一份
  const next = [...list.filter((x) => !(x.id === p.id && x.date === p.date)), slim].slice(-MAX_ACTIVE);
  await chrome.storage.sync.set({ plans: next });
  return slim;
}
export async function removePlan(pid) {
  await chrome.storage.sync.set({ plans: (await getPlans()).filter((x) => x.pid !== pid) });
}
export async function getPlanLog() {
  const { planLog } = await chrome.storage.local.get('planLog');
  return Array.isArray(planLog) ? planLog : [];
}

export async function getHoldings() {
  const { holdings } = await chrome.storage.sync.get('holdings');
  return Array.isArray(holdings) ? holdings : [];
}
export async function setHoldings(list) {
  await chrome.storage.sync.set({ holdings: list });
}

// 評估全部計畫與持股。getData(id) 回傳原始資料（loadStock）；patch(id, data) 補交易所最新一天。
// 結束的計畫會移到 planLog；回傳 { plans, holdings, events }，events 只含「這次新發生」的變化。
export async function evaluateAll({ getData, patch = (id, d) => d, analyzeFn, anns = {}, names = {}, today = null, commit = true }) {
  const plans = await getPlans();
  const holdings = await getHoldings();
  const { trackState = {} } = await chrome.storage.local.get('trackState');
  const nextState = {};
  const events = [];
  const cache = {};
  const load = async (id) => {
    if (!(id in cache)) {
      try { cache[id] = patch(id, await getData(id)); } catch (e) { cache[id] = null; }
    }
    return cache[id];
  };
  const active = [];
  const closed = [];
  const planRows = [];
  for (const p of plans) {
    const data = await load(p.id);
    if (!data) {
      active.push(p);
      if (trackState[p.pid]) nextState[p.pid] = trackState[p.pid];
      planRows.push({ plan: p, cur: trackState[p.pid] || { state: 'waiting' }, err: true });
      continue;
    }
    const cur = trackPlan(p, rawBars(data));
    events.push(...planEvents(p, trackState[p.pid], cur, names[p.id] || p.name));
    planRows.push({ plan: p, cur });
    if (CLOSED.has(cur.state)) closed.push({ ...p, result: cur });
    else { active.push(p); nextState[p.pid] = cur; }
  }
  const holdRows = [];
  for (const h of holdings) {
    const data = await load(h.id);
    if (!data) { holdRows.push({ h, err: true, alerts: [] }); continue; }
    const a = analyzeFn ? analyzeFn(data) : null;
    const chk = holdingCheck(h, {
      bars: rawBars(data), daily: a && !a.empty ? a.daily : [], inst: a && !a.empty ? a.inst : [],
      anns: anns[h.id] || [], revenue: data.revenue || [], name: names[h.id] || h.name, today,
    });
    // 同一天同一則提醒只發一次
    const seenKey = 'h:' + h.id + ':' + chk.date;
    const seen = new Set(trackState[seenKey] || []);
    for (const al of chk.alerts) if (!seen.has(al.text)) events.push(al);
    nextState[seenKey] = chk.alerts.map((x) => x.text);
    holdRows.push({ h, ...chk });
  }
  events.sort((a, b) => a.pri - b.pri);
  // 今天已經出現過的事件（頁面或背景先算過一次）也一起回傳，畫面才不會在存檔後就看不到
  const { trackEvents } = await chrome.storage.local.get('trackEvents');
  const sameDay = trackEvents && trackEvents.date === today ? trackEvents.list : [];
  const todayEvents = [...sameDay, ...events.filter((e) => !sameDay.some((x) => x.text === e.text))].sort((a, b) => a.pri - b.pri);
  if (commit) {
    await chrome.storage.local.set({ trackEvents: { date: today, list: todayEvents } });
    const log = await getPlanLog();
    const known = new Set(log.map((x) => x.pid));
    const merged = [...log, ...closed.filter((x) => !known.has(x.pid))].slice(-500);
    await chrome.storage.local.set({ trackState: nextState, planLog: merged });
    if (closed.length) await chrome.storage.sync.set({ plans: active });
  }
  return { plans: planRows, holdings: holdRows, events, todayEvents };
}
