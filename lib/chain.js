// 產業鏈與同環節競爭力。純計算，可在 Node 測試。
// 分類來源：櫃買中心「產業價值鏈資訊平台」（scripts/build_chains.py → data/chains.json），官方分類，不是模型推論。
// 財務數字：公開資訊觀測站每季全市場綜合損益表（fq:<年>Q<季>，年初累計），不增加查詢。
import { metrics } from './sectors.js';

const GENERIC = /^其他|其他$|通路$/;         // 什麼公司都有的環節，排名沒有意義
const MIN_PEERS = 5;                        // 連自己至少要有 5 家有財報才排名
let cache = null;
export async function loadChains() {
  if (cache) return cache;
  try { cache = await (await fetch(chrome.runtime.getURL('data/chains.json'))).json(); } catch (e) { return { list: [] }; }
  return cache;
}

// 一家公司在哪些環節：[{ code, chain, stage, seg, sub, ids, us }]。有細項時細項另列一筆，範圍比較小、比較像真正的對手
export function positions(chains, id) {
  const out = [];
  for (const c of chains?.list || []) for (const g of c.segs) {
    if (!g.ids.includes(id)) continue;
    const base = { code: c.code, chain: c.name, stage: g.stage, seg: g.name, us: g.us || [] };
    out.push({ ...base, sub: null, ids: g.ids });
    for (const s of g.subs || []) if (s.ids.includes(id)) out.push({ ...base, sub: s.name, ids: s.ids });
  }
  return out;
}
export const posName = (p) => [p.chain, p.stage, p.seg, p.sub && p.sub !== p.seg ? p.sub : null].filter(Boolean).join(' › ');

// ---------- 財務 ----------
// 累計換單季：[{ k（連續季序）, label, rev, gp, op }]，缺前一季累計的那季算不出來就跳過
export function singles(fq, id) {
  const cum = new Map();
  for (const [key, map] of Object.entries(fq || {})) {
    const v = map?.[id];
    if (v) cum.set(Number(key.slice(3, 7)) * 4 + Number(key.slice(8)) - 1, v);
  }
  const out = [];
  for (const k of [...cum.keys()].sort((a, b) => a - b)) {
    const s = (k % 4) + 1, v = cum.get(k), p = s === 1 ? [0, 0, 0] : cum.get(k - 1);
    if (!p) continue;
    const d = (i) => (v[i] == null || p[i] == null ? null : v[i] - p[i]);
    out.push({ k, label: `${Math.floor(k / 4)} Q${s}`, rev: d(0), gp: d(1), op: d(2) });
  }
  return out;
}
const four = (by, k) => {
  const q = [0, 1, 2, 3].map((i) => by.get(k - i));
  if (q.some((x) => !x || x.rev == null)) return null;
  const sum = (f) => (q.some((x) => x[f] == null) ? null : q.reduce((s, x) => s + x[f], 0));
  const rev = sum('rev'), gp = sum('gp'), op = sum('op');
  return rev > 0 ? { rev, gm: gp == null ? null : (gp / rev) * 100, om: op == null ? null : (op / rev) * 100 } : null;
};
// 近四季的營收、毛利率、營益率，以及和前一年同期近四季的差距
export function finOf(fq, id) {
  const list = singles(fq, id);
  if (list.length < 4) return null;
  const by = new Map(list.map((x) => [x.k, x]));
  const last = list.at(-1);
  const now = four(by, last.k);
  if (!now) return null;
  const was = four(by, last.k - 4);
  const d = (a, b) => (a == null || b == null ? null : a - b);
  return { k: last.k, label: last.label, ...now, rev0: was?.rev ?? null, growth: was ? (now.rev / was.rev - 1) * 100 : null, gmChg: was ? d(now.gm, was.gm) : null, omChg: was ? d(now.om, was.om) : null };
}

// 可以拿來比的環節：有財報的公司夠多、不是「其他」類；範圍小的在前。都不行時用插件自己的細分類
export function peerGroups(chains, id, fins, fine = null) {
  const have = (ids) => ids.filter((x) => fins(x));
  const seen = new Set();
  const out = positions(chains, id)
    .filter((p) => !GENERIC.test(p.sub || p.seg) && !/^其他/.test(p.chain))
    .map((p) => ({ name: posName(p), short: p.sub || p.seg, code: p.code, src: 'official', ids: have(p.ids), us: p.us }))
    .filter((g) => g.ids.length >= MIN_PEERS && g.ids.includes(id))
    .sort((a, b) => a.ids.length - b.ids.length)
    .filter((g) => { const key = g.ids.join(); if (seen.has(key)) return false; seen.add(key); return true; });
  // 預設用範圍最小、但至少 8 家的環節；太小的環節對產品線多的公司沒有代表性，放後面讓人自己選
  out.sort((a, b) => (a.ids.length < 8) - (b.ids.length < 8));
  const cat = fine?.[id];
  if (!out.length && cat && !/^(其他|綜合|ETF)/.test(cat)) {
    const ids = have(Object.keys(fine).filter((x) => fine[x] === cat));
    if (ids.length >= MIN_PEERS && ids.includes(id)) out.push({ name: `細分類：${cat}`, short: cat, code: null, src: 'plugin', ids, us: [] });
  }
  return out;
}

export const RANKS = [['gm', '毛利率'], ['om', '營業利益率'], ['growth', '營收成長'], ['share', '營收占比']];
// 同環節排名。不合成一個總分，四項分開看；share 只算這個環節裡的台灣上市櫃公司
export function rankIn(group, id, fins) {
  const f = group.ids.map((x) => ({ id: x, ...fins(x) }));
  const total = f.reduce((s, x) => s + x.rev, 0);
  // 占比變化只用兩年都有資料的公司，免得有公司新上市就看起來像市占下滑
  const both = f.filter((x) => x.rev0 > 0);
  const t1 = both.reduce((s, x) => s + x.rev, 0), t0 = both.reduce((s, x) => s + x.rev0, 0);
  const rows = f.map((x) => ({ ...x, share: (x.rev / total) * 100, shareChg: x.rev0 > 0 && t0 > 0 ? (x.rev / t1 - x.rev0 / t0) * 100 : null }));
  const me = rows.find((x) => x.id === id);
  const items = RANKS.map(([key, label]) => {
    const v = rows.filter((x) => x[key] != null).sort((a, b) => b[key] - a[key]);
    const i = v.findIndex((x) => x.id === id);
    if (i < 0 || v.length < MIN_PEERS) return { key, label, rank: null };
    const m = v.length >> 1;
    return { key, label, rank: i + 1, n: v.length, value: me[key], median: v.length % 2 ? v[m][key] : (v[m - 1][key] + v[m][key]) / 2, chg: key === 'gm' ? me.gmChg : key === 'om' ? me.omChg : key === 'share' ? me.shareChg : null };
  });
  // 進步或退步：毛利率、營益率、占比的一年變化，超過門檻才算
  const up = [], down = [];
  for (const [chg, label, th] of [[me.gmChg, '毛利率', 1], [me.omChg, '營益率', 1], [me.shareChg, '營收占比', 0.3]]) {
    if (chg == null) continue;
    if (chg >= th) up.push(label); else if (chg <= -th) down.push(label);
  }
  return { items, rows, me, up, down };
}

// ---------- 為什麼變好或變差 ----------
// 單季營業利益和去年同季的差，拆成三塊，加起來剛好等於總變化：
//   營收增減 ×去年毛利率；毛利率變化 × 今年營收；費用與其他（毛利減營業利益）增減
export function drivers(fq, id) {
  const list = singles(fq, id);
  const now = list.at(-1);
  const was = now && list.find((x) => x.k === now.k - 4);
  if (!was || [now, was].some((x) => !(x.rev > 0) || x.gp == null || x.op == null)) return null;
  const g0 = was.gp / was.rev, g1 = now.gp / now.rev;
  const parts = [
    { key: 'rev', label: now.rev >= was.rev ? '營收增加' : '營收減少', v: (now.rev - was.rev) * g0 },
    { key: 'gm', label: g1 >= g0 ? '毛利率上升' : '毛利率下降', v: (g1 - g0) * now.rev },
    { key: 'exp', label: now.gp - now.op > was.gp - was.op ? '費用增加' : '費用減少', v: -((now.gp - now.op) - (was.gp - was.op)) },
  ];
  const diff = now.op - was.op;
  const sign = Math.sign(diff) || 1;
  const main = parts.filter((p) => p.v * sign > 0).sort((a, b) => Math.abs(b.v) - Math.abs(a.v))[0] || null;
  const drag = parts.filter((p) => p.v * sign < 0 && Math.abs(p.v) >= Math.abs(diff) * 0.3).sort((a, b) => Math.abs(b.v) - Math.abs(a.v))[0] || null;
  // 近四個單季的毛利率，看是不是連續走升或走跌
  const gms = list.slice(-4).map((x) => (x.rev > 0 && x.gp != null ? { label: x.label, gm: (x.gp / x.rev) * 100 } : null)).filter(Boolean);
  const step = gms.slice(1).map((x, i) => x.gm - gms[i].gm);
  const trend = gms.length === 4 && step.every((x) => x > 0) ? 'up' : gms.length === 4 && step.every((x) => x < 0) ? 'down' : '';
  return { label: now.label, prev: was.label, op: now.op, op0: was.op, diff, parts, main, drag, gm: g1 * 100, gm0: g0 * 100, revYoy: (now.rev / was.rev - 1) * 100, gms, trend };
}

// ---------- 資金擴散：只有龍頭在漲，還是整個環節 ----------
const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
export const SPREAD = {
  wide: { label: '擴散中', hint: '多數公司 5 日漲幅贏過大盤' },
  lead: { label: '集中在龍頭', hint: '只有成交金額前三名強，其他沒跟上' },
  second: { label: '第二線轉強', hint: '龍頭沒動，其他公司先漲' },
  weak: { label: '偏弱', hint: '多數公司輸給大盤' },
  flat: { label: '沒有明顯方向', hint: '' },
};
export function spreadState({ n, ex5, up, leadEx, restEx }) {
  if (n < 6) return null; // 家數太少，分不出龍頭和第二線
  if (ex5 > 1 && up >= 0.55) return 'wide';
  if (leadEx > 1 && up < 0.45) return 'lead';
  if (restEx > 1 && leadEx <= 0 && up >= 0.5) return 'second'; // 至少一半贏大盤，免得一兩檔大漲就算
  if (ex5 < -1 && up < 0.4) return 'weak';
  return 'flat';
}
// 一群股票贏過大盤的有幾檔，以及平均是不是被一兩檔拉高（平均比中位數高 5 個百分點以上，而且中位數不到平均的三分之二）
export const SKEW = 5;
export function breadthOf(rets, base) {
  const l = rets.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b), k = l.length >> 1;
  if (!l.length || base == null) return null;
  const mean = avg(l) - base, mid = (l.length % 2 ? l[k] : (l[k - 1] + l[k]) / 2) - base;
  return { n: l.length, win: l.filter((x) => x > base).length, mean, mid, skew: l.length >= 3 && mean > 0 && mean - mid >= SKEW && mid < (mean * 2) / 3 };
}
// 建立計算器：同一份行情每檔只算一次。flow：flow.js cumulate(…, n = 5) 的結果（可為 null）
export function spreadOf(market, flow = null) {
  const D = market.dates.length;
  const memo = [new Map(), new Map()];
  const ends = [D - 1, D - 6];
  const m = (id, w) => {
    if (!memo[w].has(id)) memo[w].set(id, ends[w] >= 20 ? metrics(market, id, ends[w]) : null);
    return memo[w].get(id);
  };
  // 近 20 日：全市場平均，用來數「幾檔贏過大盤」
  const base20 = ends[0] >= 20 ? avg(Object.keys(market.prices[ends[0]] || {}).map((id) => m(id, 0)?.r20).filter((x) => x != null)) : null;
  const base = [0, 1].map((w) => (ends[w] >= 20 ? avg(Object.keys(market.prices[ends[w]] || {}).map((id) => m(id, w)?.r5).filter((x) => x != null)) : null));
  const value = (id) => { let s = 0; for (let t = Math.max(0, D - 20); t < D; t++) { const p = market.prices[t]?.[id]; if (p) s += p[0] * p[1]; } return s; };
  const calc = (ids, w) => {
    const list = ids.map((id) => ({ id, m: m(id, w) })).filter((x) => x.m?.r5 != null);
    if (!list.length || base[w] == null) return null;
    const byVal = list.map((x) => ({ ...x, ex: x.m.r5 - base[w], val: value(x.id) })).sort((a, b) => b.val - a.val);
    const o = { n: byVal.length, ex5: avg(byVal.map((x) => x.ex)), up: byVal.filter((x) => x.ex > 0).length / byVal.length, leadEx: avg(byVal.slice(0, 3).map((x) => x.ex)), restEx: avg(byVal.slice(3).map((x) => x.ex)) };
    return { ...o, state: spreadState(o), list: byVal };
  };
  return (ids) => {
    const now = calc(ids, 0);
    if (!now) return null;
    const was = calc(ids, 1);
    const amt = flow ? ids.reduce((s, id) => s + (flow[id]?.amt || 0), 0) : null;
    return { n: now.n, ex5: now.ex5, r20: avg(now.list.map((x) => x.m.r20).filter((x) => x != null)), up: now.up, leadEx: now.leadEx, restEx: now.restEx, wide: breadthOf(now.list.map((x) => x.m.r20), base20), state: now.state, before: was?.state ?? null, amt,
      leaders: now.list.slice(0, 3).map((x) => x.id), members: now.list.map((x) => ({ id: x.id, r1: x.m.r1, r5: x.m.r5, r20: x.m.r20, ex: x.ex, amt: flow?.[x.id]?.amt ?? null })) };
  };
}
