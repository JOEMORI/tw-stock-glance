// 基本面警訊：營收連續衰退、本業轉虧、營收連續高成長。自選股與持股每天自動檢查，不必自己設定。
// 為什麼選這幾個：scripts/check-signals.py 用全市場約 1,900 檔驗過（和同一天公布的所有股票比之後的報酬）。
export const EVIDENCE = {
  revDown: '七年全市場實測（2019 年以來）：營收年增連 2 個月為負的股票，之後 60 個交易日平均比其他股票少漲 1.8%，89 期有 71 期較差。這是平均值，單一股票仍可能相反。',
  opLoss: '七年全市場實測（2019 年以來）：單季本業由賺轉虧的股票，之後 20 個交易日平均比其他股票少漲 0.7%，31 期有 21 期較差。這是平均值，單一股票仍可能相反。',
};
const DEADLINE = { 1: [0, 5, 15], 2: [0, 8, 14], 3: [0, 11, 14], 4: [1, 3, 31] };
const plus = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

// revenue：[{ y, m, revenue }] → 有去年同月可比的 [{ y, m, yoy }]，舊到新
export function yoySeries(revenue) {
  const by = new Map((revenue || []).map((x) => [x.y * 12 + x.m, x.revenue]));
  return [...by.keys()].sort((a, b) => a - b).filter((k) => by.get(k - 12) > 0 && by.get(k) >= 0)
    .map((k) => ({ y: Math.floor((k - 1) / 12), m: ((k - 1) % 12) + 1, yoy: (by.get(k) / by.get(k - 12) - 1) * 100 }));
}
// 從最新月往回數，連續符合條件幾個月；中間缺月就停
export function streakOf(list, ok) {
  let n = 0;
  for (let i = list.length - 1; i >= 0 && ok(list[i].yoy); i--) {
    if (n && list[i].y * 12 + list[i].m !== list[i + 1].y * 12 + list[i + 1].m - 1) break;
    n++;
  }
  return n;
}
const pct = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`;

// quarters：chain.js singles 的結果。fresh：剛公布不久（營收公布月 20 日前、財報期限後 20 天內）
// financial：金融股的月營收含投資損益，忽大忽小；實測對之後的股價沒有差別，所以不看營收
export function fundSignals({ revenue, quarters, financial = false }, today) {
  const out = [];
  const l = financial ? [] : yoySeries(revenue), last = l.at(-1);
  if (last) {
    const pub = last.m === 12 ? [last.y + 1, 1] : [last.y, last.m + 1];
    const old = today > plus(iso(...pub, 10), 45); // 太久沒有新資料就不提
    const fresh = today <= iso(...pub, 20);
    const dn = streakOf(l, (v) => v < 0);
    if (!old && dn >= 2) out.push({ k: 'revDown', n: dn, fresh, period: `${last.y}-${last.m}`, short: `營收連 ${dn} 月衰退`, g: '營收年增連續為負', d: `${dn} 個月，${last.m} 月 ${pct(last.yoy)}`, text: `營收年增連 ${dn} 個月為負（${last.m} 月 ${pct(last.yoy)}）`, ev: EVIDENCE.revDown });
  }
  const q = quarters || [], c = q.at(-1);
  const p = c && q.find((x) => x.k === c.k - 4);
  if (c && p && c.op != null && p.op != null && c.op < 0 && p.op >= 0) {
    const y = Math.floor(c.k / 4), [dy, mm, dd] = DEADLINE[(c.k % 4) + 1], due = iso(y + dy, mm, dd);
    if (today <= plus(due, 110)) out.push({ k: 'opLoss', period: c.label, fresh: today <= plus(due, 20), short: '本業轉虧', g: '本業轉為虧損，去年同季有獲利', d: c.label, text: `${c.label} 本業轉為虧損，去年同季有獲利`, ev: EVIDENCE.opLoss });
  }
  return out;
}
// 同一期只在第一次看到後的 3 天內算新的，免得公布期間每天重複提醒。回傳更新後的 seen（鍵：代號:種類:期別 → 第一次看到的日期）
export function markFresh(id, signals, seen, today) {
  return signals.map((s) => {
    const key = `${id}:${s.k}:${s.period}`;
    seen[key] ||= today;
    return { ...s, fresh: s.fresh && today <= plus(seen[key], 3) };
  });
}
export function trimSeen(seen, today) { for (const [k, d] of Object.entries(seen)) if (plus(d, 200) < today) delete seen[k]; return seen; }
// 放進「三件事」：剛公布的排前面，之後留在「其他」裡
export function fundItems(id, name, signals, { holding = false } = {}) {
  return signals.map((s) => ({ pri: s.fresh ? (holding ? 1 : 2) : 4, kind: holding ? '持股' : '自選股', id, name, fresh: s.fresh, text: `${name}：${s.text}`, title: s.ev, reasons: [{ g: s.g, d: s.d }] }));
}
