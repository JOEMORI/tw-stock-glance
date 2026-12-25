// 公司的兩個基本數字：最新月營收年增、近四季毛利率（和前一年比）。族群圖解與個股頁共用。
// 資料是本機已經有的 rev:<年-月>（月營收）與 fq:<年>Q<季>（季報，今年累計），不增加查詢。
import { finOf } from './chain.js';
import { latestMonth } from './condition.js';
import { isFinancial, isBuilder } from './quality.js';

const med = (a) => { const s = a.filter((x) => x != null && Number.isFinite(x)).sort((x, y) => x - y), k = s.length >> 1; return !s.length ? null : s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
// 回傳 (id) => { kind, ym, yoy, q, gm, gmChg, growth }，都沒有資料時是 null。
// kind：fin 金融業（沒有毛利率，2026 年起換會計制度，營收年增也不能比）；build 建商（交屋才認列，看近四季營收）；co 其他
export function coNums(rev, fq, industryOf = () => '') {
  const ym = latestMonth(rev || {}), memo = new Map();
  return (id) => {
    if (memo.has(id)) return memo.get(id);
    const ind = industryOf(id), kind = isFinancial(ind) ? 'fin' : isBuilder(ind) ? 'build' : 'co';
    const v = ym && rev['rev:' + ym]?.[id], f = kind === 'fin' ? null : finOf(fq || {}, id);
    const yoy = kind === 'co' && v && v[0] != null && v[2] > 0 ? (v[0] / v[2] - 1) * 100 : null;
    const o = kind !== 'fin' && (yoy != null || f) ? { kind, ym, yoy, q: f?.label ?? null, gm: f?.gm ?? null, gmChg: f?.gmChg ?? null, growth: f?.growth ?? null } : null;
    memo.set(id, o);
    return o;
  };
}
// 一段的中位數；有資料的不到 min 檔就不算
export function stageNums(ids, nums, min = 2) {
  const l = ids.map((id) => nums?.(id)).filter(Boolean), y = l.map((x) => (x.kind === 'build' ? x.growth : x.yoy)).filter((x) => x != null), g = l.map((x) => x.gm).filter((x) => x != null);
  return { yoy: y.length >= min ? med(y) : null, gm: g.length >= min ? med(g) : null, n: l.length, build: l.length > 0 && l.every((x) => x.kind === 'build') };
}

// 「先看哪個數字」要去哪裡看：毛利率畫面上就有；其他依項目分到季報、市場行情、公開統計，剩下的只有法說會才講
const WHERE = [
  ['here', /^毛利率/],
  ['季報', /營業利益|存貨|庫存|負債|淨值|CSM|避險成本|淨利差|手續費|逾放比|本業是否獲利|股利/],
  ['市場行情', /報價|合約價|現貨價|原料價格|匯率|銅價|SCFI|BDI|長約價|閒置船舶|油價|日均成交/],
  ['公開統計', /標案|建照|手機出貨|耳機出貨|滲透率|摺疊機出貨|維修/],
  ['法說會', /./],
];
// '月產能、毛利率' → '月產能（法說會）；毛利率（看下方）'
export function whereOf(text, here = '看下方') {
  const m = new Map();
  for (const x of String(text).split(/[、；，]/).map((t) => t.trim()).filter(Boolean)) { const w = WHERE.find((r) => r[1].test(x))[0]; m.set(w, [...(m.get(w) || []), x]); }
  return [...m].map(([w, l]) => `${l.join('、')}（${w === 'here' ? here : w}）`).join('；');
}
