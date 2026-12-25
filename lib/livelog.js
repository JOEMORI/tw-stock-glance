// 今天盤中記事：從當天的價格走勢找出跌破、站回、漲跌停、急漲急跌，照時間排。
// 用走勢回頭算，不靠當時有沒有開著：電腦睡著、人不在，事後打開也補得回來。純計算，可在 Node 測試。
import { twClock, OPEN_MIN, CLOSE_MIN } from './intraday.js';
import { fmtP } from './format.js';

const hm = (t) => new Date(t + 8 * 3600e3).toISOString().slice(11, 16);
const EDGE = 0.002; // 回到價位的另一邊 0.2% 以上才算這一段結束，免得在同一個價位來回就記一堆

// 5 分鐘線 [[毫秒, 開, 高, 低, 收]] ＋ 自己記的每分鐘價 [[毫秒, 價, 低, 高]] → [{ t, p, lo, hi }]，只留指定那天的交易時間
export function daySeries(bars = [], ticks = [], date = '') {
  const inDay = (t) => { const c = twClock(t); return c.date === date && c.min >= OPEN_MIN && c.min <= CLOSE_MIN + 5; };
  const a = bars.filter((b) => inDay(b[0])).map((b) => ({ t: b[0], p: b[4], lo: b[3], hi: b[2], o: b[1] }));
  const last = a.length ? a.at(-1).t + 5 * 60e3 : 0;
  const b = ticks.filter((x) => x[0] >= last && inDay(x[0])).map((x) => ({ t: x[0], p: x[1], lo: x[2] ?? x[1], hi: x[3] ?? x[1] }));
  return [...a, ...b].sort((x, y) => x.t - y.t);
}
// 自己記的每分鐘價有沒有大洞（超過 6 分鐘沒記到）。有的話才去抓 5 分鐘線來補；最近 25 分鐘的洞 Yahoo 也還沒有，先不抓
export function hasHole(pts = [], date, now = Date.now()) {
  const c = twClock(now), [y, m, d] = date.split('-').map(Number), at = (min) => Date.UTC(y, m - 1, d, 0, min - 480);
  const end = c.date === date ? Math.min(now - 25 * 60e3, at(CLOSE_MIN)) : at(CLOSE_MIN);
  let t = at(OPEN_MIN);
  for (const x of pts) { if (x[0] > end) break; if (x[0] - t > 6 * 60e3) return true; t = Math.max(t, x[0]); }
  return end - t > 6 * 60e3;
}

// 落在價位外側的各段時間。side −1：跌到價位以下；+1：漲到價位以上。
// to 是回到價位的時間；走勢結束時已經回到價位，就算還沒離開 0.2% 也算站回，才會和畫面上的現價說法一致
export function spans(pts, level, side, { edge = EDGE, equal = false } = {}) {
  const out = [];
  let cur = null;
  for (const x of pts) {
    const hit = side < 0 ? (equal ? x.lo <= level : x.lo < level) : equal ? x.hi >= level : x.hi > level;
    const home = side < 0 ? (equal ? x.p > level : x.p >= level) : equal ? x.p < level : x.p <= level;
    const far = !edge ? home : side < 0 ? x.p >= level * (1 + edge) : x.p <= level * (1 - edge);
    if (!cur && hit) cur = { from: x.t, to: null };
    if (!cur) continue;
    if (!home) cur.to = null; else if (hit || cur.to == null) cur.to = x.t;
    if (far) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  return out;
}

// 一個價位 → 一則記事。label 例：支撐；side −1 往下跌破、+1 往上站上
function levelLine(pts, level, side, label, { pri, done, open, equal = false }) {
  if (!(level > 0) || !pts.length) return null;
  const sp = spans(pts, level, side, { equal });
  if (!sp.length) return null;
  const f = sp[0], l = sp.at(-1), at0 = pts[0], first = f.from === at0.t, late = first && twClock(at0.t).min > OPEN_MIN + 6;
  const gap = first && !late && (side < 0 ? open < level : open > level);
  const [go, back] = side < 0 ? ['跌破', '站回'] : ['站上', '跌回'];
  const head = `${gap ? '一開盤就' : late ? '在這之前就' : ''}${go}${label} ${fmtP(level)}`; // late：前面的走勢還沒補到，只知道開始記的時候已經這樣
  const tail = l.to ? `${sp.length > 1 ? '最後 ' : ''}${hm(l.to)} ${back}` : side < 0 ? (done ? '收盤沒站回' : '還沒站回') : done ? '收盤還在上面' : '';
  return { t: f.from, to: l.to, d: side, pri, back: !!l.to, n: sp.length, text: [head + (sp.length > 1 ? `，來回 ${sp.length} 次` : ''), tail].filter(Boolean).join('，') };
}
function limitItem(pts, level, side, done) {
  if (!(level > 0)) return null;
  const sp = spans(pts, level, side, { edge: 0, equal: true });
  if (!sp.length) return null;
  const l = sp.at(-1), name = side > 0 ? '漲停' : '跌停';
  return { t: sp[0].from, to: l.to, d: side, pri: 2, n: sp.length, text: `${name} ${fmtP(level)}${l.to ? `，${hm(l.to)} 打開` : done ? '，鎖到收盤' : ''}` };
}
// 半小時內最大的急漲、急跌，各記一次。開盤跳空不算在內。
// idx：同一段時間的大盤走勢；有給的話看「比大盤多動多少」，整個市場一起跌時不會每檔都記一筆
export function bigMoves(pts, need = 3, span = 30 * 60e3, idx = []) {
  const at = (t) => { let v = null; for (const x of idx) { if (x.t > t) break; v = x.p; } return v; };
  const ix = pts.map((x) => (idx.length ? at(x.t) : null)), out = [];
  for (const side of [-1, 1]) {
    let best = null;
    for (let j = 1; j < pts.length; j++) for (let i = j - 1; i >= 0 && pts[j].t - pts[i].t <= span; i--) {
      const r = (pts[j].p / pts[i].p - 1) * 100, m = ix[i] && ix[j] ? (ix[j] / ix[i] - 1) * 100 : 0, e = r - m;
      if (e * side >= need && r * side >= Math.min(need, 2) && (!best || e * side > best.e * side)) best = { r, e, m, i, j };
    }
    if (!best) continue;
    const more = !idx.length || Math.abs(best.m) < 0.5 ? '' : Math.sign(best.m) === side ? `，比大盤多${side > 0 ? '漲' : '跌'} ${Math.abs(best.e).toFixed(1)}%` : `，同時大盤${side > 0 ? '跌' : '漲'} ${Math.abs(best.m).toFixed(1)}%`;
    out.push({ t: pts[best.i].t, to: pts[best.j].t, d: side, pri: 4, r: best.r, text: `${Math.max(1, Math.round((pts[best.j].t - pts[best.i].t) / 60e3))} 分鐘${side > 0 ? '急漲' : '急跌'} ${Math.abs(best.r).toFixed(1)}%${more}` });
  }
  return out;
}

// 一檔的記事。x：{ id, name, prev, open, sup, res, up, down, stop, plans, alert }
export function stockLog(x, pts, { done = false, idx = [] } = {}) {
  if (!pts.length) return [];
  const out = [], push = (it) => { if (it) out.push({ id: x.id, name: x.name, ...it }); };
  const open = x.open || (pts[0].o ?? pts[0].p), gap = x.prev ? (open / x.prev - 1) * 100 : 0;
  const levelItem = (p, lv, side, label, o) => levelLine(p, lv, side, label, { ...o, open });
  if (Math.abs(gap) >= 2 && (x.open || pts[0].o != null || twClock(pts[0].t).min <= OPEN_MIN + 6)) push({ t: pts[0].t - ((pts[0].t + 8 * 3600e3) % 86400e3) + OPEN_MIN * 60e3, d: Math.sign(gap), pri: 4, text: `開盤跳空 ${gap > 0 ? '+' : '−'}${Math.abs(gap).toFixed(1)}%（${fmtP(open)}）` });
  push(levelItem(pts, x.stop, -1, '停損', { pri: 1, done, equal: true }));
  // 計畫：還沒進場的記碰到買價，進場後記停損與目標。買價、目標碰到就算，不管之後回不回去
  const touch = (level, side, text) => { const sp = level > 0 ? spans(pts, level, side, { equal: true }) : []; return sp.length ? { t: sp[0].from, d: side, pri: 2, n: sp.length, text: `${text} ${fmtP(level)}` } : null; };
  for (const p of x.plans || []) {
    if (p.entered) {
      push(levelItem(pts, p.stop, -1, '計畫停損', { pri: 1, done, equal: true }));
      push(touch(p.target, 1, '到計畫目標'));
    } else push(p.entryMode === 'limit' ? touch(p.entry, -1, '拉回到計畫買價') : touch(p.entry, 1, '碰到計畫觸發價'));
  }
  // 昨天收盤就已經在提醒價外面的，不算今天發生的事
  if (!(x.prev < x.alert?.below)) push(levelItem(pts, x.alert?.below, -1, '提醒價', { pri: 2, done }));
  if (!(x.prev > x.alert?.above)) push(levelItem(pts, x.alert?.above, 1, '提醒價', { pri: 2, done }));
  push(levelItem(pts, x.sup, -1, '支撐', { pri: 3, done }));
  push(levelItem(pts, x.res, 1, '壓力', { pri: 3, done }));
  push(limitItem(pts, x.up, 1, done));
  push(limitItem(pts, x.down, -1, done));
  for (const m of bigMoves(pts, 3, 30 * 60e3, idx)) push(m);
  return out;
}
// 大盤：漲跌超過 2% 記一筆（附當天最多到哪裡），半小時內急跌、急漲 1% 以上各記一筆。
// 開盤前五分鐘很多股票還沒成交，指數還沒到位，不算急跌
export function indexLog(prev, pts, { done = false } = {}) {
  if (!prev || !pts.length) return [];
  const out = [], add = (o) => out.push({ id: 't00', name: '大盤', pri: 2, ...o });
  for (const side of [-1, 1]) {
    const lv = prev * (1 + side * 0.02), sp = spans(pts, lv, side, { edge: 0.001, equal: true });
    if (!sp.length) continue;
    let far = pts[0];
    for (const x of pts) if (side < 0 ? x.lo < far.lo : x.hi > far.hi) far = x;
    const most = Math.abs(((side < 0 ? far.lo : far.hi) / prev - 1) * 100), w = side < 0 ? '跌' : '漲', l = sp.at(-1);
    add({ t: sp[0].from, to: l.to, d: side, pri: side < 0 && most >= 3 ? 1 : 2, text: `${w}超過 2%，最多${w} ${most.toFixed(1)}%（${hm(far.t)}）${l.to ? `，${hm(l.to)} 縮小到 2% 以內` : done ? '，收盤還超過 2%' : ''}` });
  }
  const c0 = pts[0].t - ((pts[0].t + 8 * 3600e3) % 86400e3) + (OPEN_MIN + 5) * 60e3;
  for (const m of bigMoves(pts.filter((p) => p.t >= c0), 1)) add({ ...m, pri: 2 });
  return out;
}

// 排成一份：新的在上面。同一檔同一時間只差一兩分鐘的，急的排前面
export const sortLog = (items) => items.slice().sort((a, b) => b.t - a.t || a.pri - b.pri);
// 一句話總結：打開時先看這句
export function logSummary(items, n) {
  const ids = (f) => [...new Set(items.filter((x) => x.id !== 't00' && f(x)).map((x) => x.id))];
  const isStop = (x) => /停損/.test(x.text), isSup = (x) => /跌破支撐/.test(x.text), isRes = (x) => /站上壓力/.test(x.text);
  const st = ids(isStop), su = ids(isSup), re = ids(isRes), upOK = ids((x) => isSup(x) && x.back), rs = ids((x) => isRes(x) && !x.back);
  const p = [];
  if (st.length) p.push(`${st.length} 檔碰到停損`);
  if (su.length) p.push(`${su.length} 檔跌破支撐，${upOK.length === su.length ? '都站回了' : upOK.length ? `其中 ${upOK.length} 檔站回` : '都還沒站回'}`);
  if (re.length) p.push(`${re.length} 檔站上壓力${rs.length === re.length ? '' : rs.length ? `，其中 ${rs.length} 檔還在上面` : '，都跌回來了'}`);
  return p.length ? `${n} 檔裡，${p.join('；')}。` : `${n} 檔都沒有碰到支撐、壓力或你設的價位。`;
}
