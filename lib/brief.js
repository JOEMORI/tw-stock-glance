// 「今天要看的三件事」：把持股、計畫、大盤、相對強度、題材輪動、自選股訊號放在同一把尺上排序。
// 參考 daily_stock_analysis 的決策儀表板，但用規則排序、不用 AI。純計算。
// 項目格式：{ pri: 1 最急 ~ 5, kind: '持股'|'計畫'|'大盤'|'走勢'|'題材'|'自選股'…, id?, text, href? }
// 5 是背景資訊：還沒有足夠歷史可以驗證的（籌碼、題材），或只是提醒部位大小的（波動）。
// 每檔都可能出現的項目另外帶 name 與 reasons: [{ g: 同樣的一句話, d: 這檔的細節 }]，好幾檔一樣時合成一行。
import { QUAD } from './pulse.js';

// 走勢（相對強度）跨過門檻才提：新進前 10%、跌出前段（從 70 以上掉到 50 以下）
export function rsItems(ids, now, prev, nameOf = (x) => x) {
  const out = [];
  for (const id of ids) {
    const a = now?.[id], b = prev?.[id];
    if (!a || !b) continue;
    if (a.rs >= 90 && b.rs < 90) out.push({ pri: 3, kind: '走勢', id, name: nameOf(id), text: `${nameOf(id)} 走勢進到全市場前 10%（相對強度 ${a.rs}），近 60 日 ${fmt(a.r60)}`, reasons: [{ g: '走勢進到全市場前 10%', d: `相對強度 ${b.rs} 到 ${a.rs}` }] });
    else if (a.rs < 50 && a.rs > 10 && b.rs >= 70) out.push({ pri: 4, kind: '走勢', id, name: nameOf(id), text: `${nameOf(id)} 相對強度從 ${b.rs} 掉到 ${a.rs}，開始落後大盤`, reasons: [{ g: '走勢掉到全市場一半以下，開始落後大盤', d: `相對強度 ${b.rs} 到 ${a.rs}` }] });
  }
  return out;
}
// 走勢掉進全市場最後 10%：七年實測裡最可靠的警訊（scripts/build-lab.mjs 的 weak）。
// 剛掉進去的三天排前面，之後留在「其他」；回到 20 分以上才算解除，免得在門檻上來回一直提醒。
// seen：{ 代號: 第一次看到的日期 }，會直接更新。成交太少的股票不看
export const WEAK_EV = '2019 年以來全市場實測：走勢落在最後 10% 的股票，之後 60 個交易日平均比全部股票少漲 3.9%，87 個月有 69 個月較差。這是平均值，單一股票仍可能相反。';
export function weakItems(ids, now, seen, date, { held = new Set(), nameOf = (x) => x } = {}) {
  const out = [];
  for (const id of ids) {
    const a = now?.[id];
    if (!a?.liquid) continue;
    if (a.rs > 20) { delete seen[id]; continue; }
    if (a.rs > 10 && !seen[id]) continue;
    seen[id] ||= date;
    if (a.rs > 10) continue;
    const fresh = Date.parse(date) - Date.parse(seen[id]) <= 4 * 864e5, h = held.has(id), n = nameOf(id);
    out.push({ pri: fresh ? (h ? 1 : 2) : 4, kind: h ? '持股' : '自選股', id, name: n, fresh, title: WEAK_EV, text: `${n}：走勢掉到全市場最弱的 10%（相對強度 ${a.rs}，近 60 日 ${fmt(a.r60)}），先弄清楚原因`, reasons: [{ g: '走勢掉到全市場最弱的 10%，先弄清楚原因', d: `近 60 日 ${fmt(a.r60)}` }] });
  }
  return out;
}

// 題材換到別的位置：合成一行，細節在市場頁
export function rotationItems(rot) {
  const list = (rot || []).filter((t) => t.prevQuad && t.prevQuad !== t.quad && (t.quad === 'lead' || t.quad === 'improve' || (t.quad === 'weak' && t.prevQuad === 'lead')));
  if (!list.length) return [];
  const one = (t) => `${t.name}進入「${QUAD[t.quad].label}」`;
  return [{ pri: 5, kind: '題材', text: list.length === 1 ? `${one(list[0])}：${QUAD[list[0].quad].hint}` : `${list.slice(0, 4).map(one).join('、')}${list.length > 4 ? ` 等 ${list.length} 個` : ''}`, href: 'radar.html#theme=rotation' }];
}

const fmt = (v) => (v == null ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`);

// 好幾檔是同一件事就合成一行：「創 60 日新低：南亞、中信金（跌破 20 日低點）」。parts 給畫面做每一檔的連結
export function mergeSame(items) {
  const out = [], buckets = new Map();
  items.forEach((it, i) => {
    if (!it?.id || !it.reasons?.length) return out.push({ i, it });
    const k = `${it.kind}|${it.pri}`;
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push({ i, it });
  });
  for (const list of buckets.values()) {
    const n = new Map(), groups = new Map();
    for (const { it } of list) for (const r of it.reasons) n.set(r.g, (n.get(r.g) || 0) + 1);
    for (const x of list) { // 用最多檔都有的那個原因分組
      const main = x.it.reasons.reduce((a, b) => (n.get(b.g) > n.get(a.g) ? b : a));
      if (!groups.has(main.g)) groups.set(main.g, []);
      groups.get(main.g).push({ ...x, main });
    }
    for (const [g, xs] of groups) {
      if (xs.length === 1) { out.push(xs[0]); continue; }
      const parts = xs.map(({ it, main }) => ({ id: it.id, name: it.name, d: [main.d, ...it.reasons.filter((r) => r !== main).map((r) => r.g + (r.d ? ` ${r.d}` : ''))].filter(Boolean).join('、') }));
      const { pri, kind, title } = xs[0].it;
      out.push({ i: xs[0].i, it: { pri, kind, title, g, parts, text: `${g}：${parts.map((p) => p.name + (p.d ? `（${p.d}）` : '')).join('、')}` } });
    }
  }
  return out.sort((a, b) => a.i - b.i).map((x) => x.it);
}

// 合併排序：同一則文字只留一次；前三名裡同一檔股票最多兩則，避免一檔洗版（其餘放到「其他」）
export function buildBrief(items, n = 3) {
  const seen = new Set();
  const all = [];
  for (const it of mergeSame(items).sort((a, b) => a.pri - b.pri)) {
    if (!it || !it.text || seen.has(it.text)) continue;
    seen.add(it.text);
    all.push(it);
  }
  const perId = {};
  const top = [];
  // 先排其他股票的重要事項（同一檔最多兩則）；不夠再放同一檔的；優先度 5 只是背景資訊，最後才補
  const passes = [[(x) => x.pri < 5, true], [(x) => x.pri < 5, false], [(x) => x.pri >= 5, false]];
  for (const [pass, cap] of passes) {
    for (const it of all) {
      if (top.length >= n) break;
      if (!pass(it) || top.includes(it)) continue;
      if (cap && it.id && (perId[it.id] || 0) >= 2) continue;
      if (it.id) perId[it.id] = (perId[it.id] || 0) + 1;
      top.push(it);
    }
  }
  return { top, rest: all.filter((x) => !top.includes(x)) };
}
