// 買進理由與失效條件：寫下為什麼買，選幾個「發生了就要重新檢討」的條件，每天收盤自動對照。
// 只存在這台電腦（chrome.storage.local），不需要成本或股數，不必是持股。條件判斷是純函式，可在 Node 測試。
const KEY = 'thesis';

export const RULES = [
  { k: 'rev', label: '月營收年增連續為負', unit: '個月', def: 2, min: 1, max: 6 },
  { k: 'gm', label: '單季毛利率低於', unit: '%', min: -100, max: 100, step: 0.1 },
  { k: 'op', label: '單季本業變成虧損' },
  { k: 'ma60', label: '收盤在季線下連續', unit: '天', def: 5, min: 1, max: 60 },
  { k: 'price', label: '收盤價低於', unit: '元', min: 0, step: 0.01 },
  { k: 'pe', label: '本益比高於', unit: '倍', min: 1, step: 0.1 },
  { k: 'date', label: '到這天重新檢討一次', type: 'date' },
];

export async function getTheses() {
  const { [KEY]: t } = await chrome.storage.local.get(KEY);
  return t && typeof t === 'object' ? t : {};
}
export async function saveThesis(id, t) {
  const all = await getTheses();
  if (t && (t.why || Object.keys(t.rules || {}).length)) all[id] = t; else delete all[id];
  await chrome.storage.local.set({ [KEY]: all });
}

// 表單內容 → 乾淨的條件；不合理的數字丟掉並回報
export function cleanRules(raw) {
  const rules = {}, errors = [];
  for (const r of RULES) {
    const v = raw[r.k];
    if (v == null || v === false || v === '') continue;
    if (!('unit' in r) && r.type !== 'date') { rules[r.k] = true; continue; }
    if (r.type === 'date') { if (/^\d{4}-\d{2}-\d{2}$/.test(v)) rules[r.k] = v; else errors.push(r.label); continue; }
    const n = Number(v);
    if (!Number.isFinite(n) || (r.min != null && n < r.min) || (r.max != null && n > r.max) || (r.k === 'price' && n <= 0)) { errors.push(r.label); continue; }
    rules[r.k] = n;
  }
  return { rules, errors };
}

const yoyList = (rev) => {
  const by = new Map((rev || []).map((x) => [x.y * 12 + x.m, x.revenue]));
  return [...by.keys()].sort((a, b) => a - b).map((k) => ({ y: Math.floor((k - 1) / 12), m: ((k - 1) % 12) + 1, yoy: by.get(k - 12) > 0 ? (by.get(k) / by.get(k - 12) - 1) * 100 : null })).filter((x) => x.yoy != null);
};

// ctx：close（實際收盤價）、date、daily（還原日 K）、revenue、quarters（chain.js singles 的結果）、pe、today
// 回傳 [{ k, status: 'ok' | 'hit' | 'na', text }]
export function checkRules(rules, ctx) {
  const out = [];
  const add = (k, status, text) => out.push({ k, status, text });
  for (const { k } of RULES) {
    const v = rules?.[k];
    if (v == null || v === false) continue;
    if (k === 'rev') {
      const l = yoyList(ctx.revenue);
      if (l.length < v) { add(k, 'na', '月營收資料不足'); continue; }
      let n = 0;
      while (n < l.length && l.at(-1 - n).yoy < 0) n++;
      const last = l.at(-1);
      add(k, n >= v ? 'hit' : 'ok', n ? `月營收年增已連續 ${n} 個月為負（${last.m} 月 ${last.yoy.toFixed(1)}%）` : `${last.m} 月營收年增 ${last.yoy.toFixed(1)}%`);
    } else if (k === 'gm' || k === 'op') {
      const q = (ctx.quarters || []).filter((x) => (k === 'gm' ? x.rev > 0 && x.gp != null : x.op != null)).at(-1);
      if (!q) { add(k, 'na', '財報資料不足'); continue; }
      if (k === 'gm') { const g = (q.gp / q.rev) * 100; add(k, g < v ? 'hit' : 'ok', `${q.label} 毛利率 ${g.toFixed(1)}%${g < v ? `，低於你設的 ${v}%` : ''}`); }
      else add(k, q.op < 0 ? 'hit' : 'ok', `${q.label} 本業${q.op < 0 ? '虧損' : '有獲利'}`);
    } else if (k === 'ma60') {
      const d = ctx.daily || [];
      if (d.length < 60 + v) { add(k, 'na', '日 K 不足'); continue; }
      let n = 0;
      for (let i = d.length - 1; i >= 59; i--) { let s = 0; for (let j = i - 59; j <= i; j++) s += d[j].close; if (d[i].close < s / 60) n++; else break; }
      add(k, n >= v ? 'hit' : 'ok', n ? `收盤已連續 ${n} 天在季線下` : '收盤在季線上');
    } else if (k === 'price') {
      if (!(ctx.close > 0)) { add(k, 'na', '還沒有收盤價'); continue; }
      add(k, ctx.close < v ? 'hit' : 'ok', `收盤 ${ctx.close}${ctx.close < v ? `，低於你設的 ${v}` : `，高於 ${v}`}`);
    } else if (k === 'pe') {
      if (!(ctx.pe > 0)) { add(k, 'na', '沒有本益比（可能虧損）'); continue; }
      add(k, ctx.pe > v ? 'hit' : 'ok', `本益比 ${ctx.pe.toFixed(1)} 倍${ctx.pe > v ? `，高於你設的 ${v} 倍` : ''}`);
    } else if (k === 'date') add(k, ctx.today >= v ? 'hit' : 'ok', ctx.today >= v ? `已到你設的檢討日 ${v.replaceAll('-', '/')}` : `檢討日 ${v.replaceAll('-', '/')}`);
  }
  return out;
}

// 記住每個條件第一次發生的日期；解除就清掉。回傳新的 hit 表與今天新發生的條件
export function updateHits(prev = {}, results, today) {
  const hit = {}, fresh = [];
  for (const r of results) {
    if (r.status === 'hit') { hit[r.k] = prev[r.k] || today; if (!prev[r.k] || prev[r.k] === today) fresh.push(r); }
    else if (r.status === 'na' && prev[r.k]) hit[r.k] = prev[r.k]; // 資料暫時讀不到，不當作解除
  }
  return { hit, fresh };
}

// 每天收盤：算所有寫過理由的股票。getCtx(id) → checkRules 的 ctx。回傳放進「三件事」與通知的項目
export async function evaluateTheses({ getCtx, nameOf, today, commit = true }) {
  const all = await getTheses(), items = [], states = {};
  let dirty = false;
  for (const [id, t] of Object.entries(all)) {
    let ctx = null;
    try { ctx = await getCtx(id); } catch (e) { /* 這檔讀不到就略過 */ }
    if (!ctx) continue;
    const res = checkRules(t.rules, { ...ctx, today });
    const { hit, fresh } = updateHits(t.hit, res, today);
    states[id] = res;
    if (JSON.stringify(hit) !== JSON.stringify(t.hit || {})) { all[id] = { ...t, hit }; dirty = true; }
    for (const r of res.filter((x) => x.status === 'hit')) {
      const isNew = fresh.some((x) => x.k === r.k);
      if (isNew) items.push({ pri: 1, kind: '失效條件', id, fresh: true, text: `${nameOf(id)}：${r.text}。你買進時寫的理由可能不成立了` });
      else items.push({ pri: 4, kind: '失效條件', id, text: `${nameOf(id)}：${r.text}（${hit[r.k].slice(5).replace('-', '/')} 起）` });
    }
  }
  if (commit && dirty) await chrome.storage.local.set({ [KEY]: all });
  return { items, states };
}
