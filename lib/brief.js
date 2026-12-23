// 「今天要看的三件事」：把持股、計畫、大盤、相對強度、題材輪動、自選股訊號放在同一把尺上排序。
// 參考 daily_stock_analysis 的決策儀表板，但用規則排序、不用 AI。純計算。
// 項目格式：{ pri: 1 最急 ~ 5, kind: '持股'|'計畫'|'大盤'|'強度'|'題材'|'自選股'…, id?, text, href? }
// 5 是背景資訊：還沒有足夠歷史可以驗證的（籌碼、題材），或只是提醒部位大小的（波動）。
// 每檔都可能出現的項目另外帶 name 與 reasons: [{ g: 同樣的一句話, d: 這檔的細節 }]，好幾檔一樣時合成一行。
import { REGIME, QUAD } from './pulse.js';

// 大盤體質只在改變的那天提；平常的狀態就寫在三件事的標題旁，不佔一行
export function regimeItems(cur, prev) {
  if (!cur || !prev || prev.level === cur.level) return [];
  return [{ pri: 2, kind: '大盤', text: `大盤體質由${REGIME[prev.level].label}轉為${cur.label}：${cur.why.slice(0, 2).join('，')}。計畫的建議部位${cur.factor < 1 ? `打 ${cur.factor * 10} 折` : '恢復正常'}`, href: 'plan.html' }];
}

// RS 跨過門檻才提：新進前 10%（RS 90 以上）、跌出前段（從 70 以上掉到 50 以下）
export function rsItems(ids, now, prev, nameOf = (x) => x) {
  const out = [];
  for (const id of ids) {
    const a = now?.[id], b = prev?.[id];
    if (!a || !b) continue;
    if (a.rs >= 90 && b.rs < 90) out.push({ pri: 3, kind: '強度', id, name: nameOf(id), text: `${nameOf(id)} 相對強度升到 ${a.rs}（前 10%），近 60 日 ${fmt(a.r60)}`, reasons: [{ g: '相對強度升到前 10%', d: `${b.rs} 到 ${a.rs}` }] });
    else if (a.rs < 50 && b.rs >= 70) out.push({ pri: 3, kind: '強度', id, name: nameOf(id), text: `${nameOf(id)} 相對強度從 ${b.rs} 掉到 ${a.rs}，開始落後大盤`, reasons: [{ g: '相對強度掉到一半以下，開始落後大盤', d: `${b.rs} 到 ${a.rs}` }] });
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

const fmt = (v) => (v == null ? '–' : (v > 0 ? '+' : '') + v.toFixed(1) + '%');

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
