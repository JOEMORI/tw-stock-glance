// 「今天要看的三件事」：把持股、計畫、大盤、相對強度、題材輪動、自選股訊號放在同一把尺上排序。
// 參考 daily_stock_analysis 的決策儀表板，但用規則排序、不用 AI。純計算。
// 項目格式：{ pri: 1 最急 ~ 5, kind: '持股'|'計畫'|'大盤'|'強度'|'題材'|'自選股'|'型態', id?, text, href? }
import { REGIME, QUAD } from './pulse.js';

export function regimeItems(cur, prev) {
  if (!cur) return [];
  const why = cur.why.slice(0, 2).join('，');
  const href = 'plan.html';
  if (prev && prev.level !== cur.level) {
    return [{ pri: 2, kind: '大盤', text: `大盤體質由${REGIME[prev.level].label}轉為${cur.label}：${why}。隔日計畫建議部位${cur.factor < 1 ? `打 ${cur.factor * 10} 折` : '恢復正常'}`, href }];
  }
  if (cur.level === 'off') return [{ pri: 3, kind: '大盤', text: `大盤仍${cur.label}：${why}。隔日計畫建議部位打 ${cur.factor * 10} 折`, href }];
  return [{ pri: 5, kind: '大盤', text: `大盤${cur.label}：${why}`, href }];
}

// RS 跨過門檻才提：新進前 10%（RS 90 以上）、跌出前段（從 70 以上掉到 50 以下）
export function rsItems(ids, now, prev, nameOf = (x) => x) {
  const out = [];
  for (const id of ids) {
    const a = now?.[id], b = prev?.[id];
    if (!a || !b) continue;
    if (a.rs >= 90 && b.rs < 90) out.push({ pri: 3, kind: '強度', id, text: `${nameOf(id)} 相對強度升到 ${a.rs}（前 10%），近 60 日 ${fmt(a.r60)}` });
    else if (a.rs < 50 && b.rs >= 70) out.push({ pri: 3, kind: '強度', id, text: `${nameOf(id)} 相對強度從 ${b.rs} 掉到 ${a.rs}，開始落後大盤` });
  }
  return out;
}

export function rotationItems(rot) {
  const out = [];
  for (const t of rot || []) {
    if (!t.prevQuad || t.prevQuad === t.quad) continue;
    if (t.quad === 'lead' || t.quad === 'improve' || (t.quad === 'weak' && t.prevQuad === 'lead')) {
      out.push({ pri: 4, kind: '題材', text: `${t.name} 題材進入「${QUAD[t.quad].label}」：${QUAD[t.quad].hint}`, href: 'radar.html#theme=rotation' });
    }
  }
  return out;
}

const fmt = (v) => (v == null ? '–' : (v > 0 ? '+' : '') + v.toFixed(1) + '%');

// 合併排序：同一則文字只留一次；前三名裡同一檔股票最多兩則，避免一檔洗版（其餘放到「其他」）
export function buildBrief(items, n = 3) {
  const seen = new Set();
  const all = [];
  for (const it of items.slice().sort((a, b) => a.pri - b.pri)) {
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
