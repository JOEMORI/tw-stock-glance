// PTT 股板「盤中閒聊」推文：直接讀 PTT 網頁版（插件用你自己的網路連線）。
// 用站內搜尋找當天的「[閒聊] YYYY/MM/DD 盤中閒聊」，整篇讀下來解析推文；一篇約幾百 KB，30 秒讀一次。
// 推文內容是網友發言，只拿來看氣氛與被討論的股票，不當作資訊來源。
export const BOARD = 'https://www.ptt.cc/bbs/Stock';
export const CHAT_GAP = 30000;
export const KIND = { u: '推', d: '噓', a: '→' };
const TAG = { 推: 'u', 噓: 'd', '→': 'a' };
const unent = (s) => String(s).replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

// 搜尋結果 → [{ url, title, date: 'YYYY-MM-DD' }]（新到舊）
export function parseSearch(html) {
  const out = [];
  for (const m of String(html).matchAll(/<a href="(\/bbs\/Stock\/M\.[^"]+)">([^<]*盤中閒聊[^<]*)<\/a>/g)) {
    const d = m[2].match(/(\d{4})\/(\d{1,2})\/(\d{1,2})/);
    out.push({ url: 'https://www.ptt.cc' + m[1], title: unent(m[2]), date: d ? `${d[1]}-${d[2].padStart(2, '0')}-${d[3].padStart(2, '0')}` : '' });
  }
  return out;
}

// 文章 → { title, pushes: [{ seq, kind, user, text, time, at }] }
export function parseArticle(html) {
  const s = String(html);
  const title = unent((s.match(/<span class="article-meta-tag">標題<\/span><span class="article-meta-value">([^<]*)/) || [])[1] || '');
  const y = Number((title.match(/(\d{4})\/\d{1,2}\/\d{1,2}/) || [])[1]) || new Date(Date.now() + 8 * 3600e3).getUTCFullYear();
  const pushes = [];
  for (const m of s.matchAll(/<div class="push">([\s\S]*?)<\/div>/g)) {
    const b = m[1];
    const tag = unent((b.match(/push-tag">([^<]*)/) || [])[1] || '').trim();
    const user = unent((b.match(/push-userid">([^<]*)/) || [])[1] || '').trim();
    const text = unent((b.match(/push-content">([\s\S]*?)<\/span>/) || [])[1] || '').replace(/^:\s?/, '');
    const dt = (b.match(/(\d{2})\/(\d{2}) (\d{2}):(\d{2})/) || []);
    const at = dt.length ? Date.UTC(y, Number(dt[1]) - 1, Number(dt[2]), Number(dt[3]) - 8, Number(dt[4])) : null;
    pushes.push({ seq: pushes.length + 1, kind: TAG[tag] || 'a', user, text, time: dt.length ? `${dt[3]}:${dt[4]}` : '', at });
  }
  return { title, pushes };
}

async function getText(url) {
  const r = await fetch(url, { cache: 'no-store', credentials: 'omit' });
  if (!r.ok) throw new Error('PTT 暫時連不上（' + r.status + '）');
  return r.text();
}
// 找當天的盤中閒聊（找不到就用最新一篇）。art：上一次找到的 { url, date }，同一天不重找
export async function findChat(art, today) {
  if (art?.date === today) return art;
  const list = parseSearch(await getText(`${BOARD}/search?q=${encodeURIComponent('盤中閒聊')}`));
  if (!list.length) throw new Error('PTT 找不到盤中閒聊');
  return list.find((x) => x.date === today) || list[0];
}
export async function fetchChat(art) {
  const { title, pushes } = parseArticle(await getText(art.url));
  return { art: { ...art, title: title || art.title }, pushes };
}

// 股版常見暱稱
export const ALIASES = { GG: '2330', 積積: '2330', 神山: '2330', 護國神山: '2330', 積電: '2330', 發哥: '2454', 聯發哥: '2454', 海公公: '2317' };
// 名稱同時是常用詞，會誤判，不算
const STOP = new Set(['中華', '統一', '大眾', '全國', '國產', '新產', '光明', '日友', '友達光', '中央', '永大', '正道', '大成', '亞洲', '大同']);
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// names：{ 代號: 名稱 }；codes：只認這些代號的數字寫法（自選股），其他四位數多半是股價或點數。回傳 (text) => Set(代號)
export function mentionMatcher(names = {}, { codes = null } = {}) {
  const codeOk = codes ? new Set(codes) : null;
  const byName = new Map();
  for (const [id, n] of Object.entries(names)) {
    const nm = String(n || '').trim();
    if (nm.length >= 2 && !STOP.has(nm) && !/^00/.test(id)) byName.set(nm, id);
  }
  for (const [a, id] of Object.entries(ALIASES)) byName.set(a, id);
  const keys = [...byName.keys()].sort((a, b) => b.length - a.length).map(escRe);
  const re = keys.length ? new RegExp(keys.join('|'), 'gi') : null;
  const upper = new Map([...byName].map(([k, v]) => [k.toUpperCase(), v]));
  return (text) => {
    const out = new Set();
    if (re) for (const m of text.matchAll(re)) { const id = upper.get(m[0].toUpperCase()); if (id) out.add(id); }
    for (const m of text.matchAll(/(?<![\d.])(\d{4})(?![\d.%元塊點])/g)) if (names[m[1]] && (!codeOk || codeOk.has(m[1])) && !/^(19|20)\d\d$/.test(m[1])) out.add(m[1]);
    return out;
  };
}

// 最近 win 分鐘的氣氛：每分鐘推文數、推噓、被提到最多的股票。以最後一則推文的時間為準。
export function chatStats(pushes = [], match = () => new Set(), { win = 10, watch = [] } = {}) {
  if (!pushes.length) return null;
  const end = Math.max(...pushes.map((p) => p.at || 0));
  const recent = pushes.filter((p) => p.at > end - win * 60e3);
  const last5 = pushes.filter((p) => p.at > end - 5 * 60e3);
  const c = { u: 0, d: 0, a: 0 };
  const men = new Map();
  for (const p of recent) {
    c[p.kind] = (c[p.kind] || 0) + 1;
    for (const id of match(p.text)) {
      const m = men.get(id) || { id, n: 0, u: 0, d: 0 };
      m.n++;
      if (p.kind === 'u') m.u++;
      if (p.kind === 'd') m.d++;
      men.set(id, m);
    }
  }
  const ws = new Set(watch);
  const mentions = [...men.values()].map((m) => ({ ...m, watch: ws.has(m.id) })).sort((a, b) => b.n - a.n || b.watch - a.watch);
  return { end, win, n: recent.length, perMin: last5.length / 5, ...c, mood: c.u + c.d ? (c.u - c.d) / (c.u + c.d) : 0, mentions };
}
