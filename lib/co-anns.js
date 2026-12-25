// 族群圖解用的官方公告：從每天累積的重大訊息（lib/announce.js，保留 45 天）挑出和營運有關的，例行公告不列。
// 近況是人工查證的，會變舊；這裡每天自己更新，內容就是公司發的公告主旨。
import { fetchWithTimeout } from './net.js';
import { section } from './intel.js';

export const CO_ANNS_URL = 'https://joemori.github.io/tw-stock-glance/data/co-anns.json';
export const ANN_MAX = 3; // 每家最多留幾則

// 不看：法說會通知、股東會、除權息、人事、背書保證、資金貸與、租約、有價證券與基金買賣、債券、例行財報與營收公告
const SKIP = /法人說明會|法說|受邀|投資論壇|論壇|投資人說明會|業績發表會|記者會|股東(常|臨時)?會|除權|除息|基準日|發放(現金)?股利|股利分派|盈餘分配|背書保證|資金貸與|不動產使用權|不動產之使用權|設備使用權|向.*使用權資產|租入|租賃|租約|有價證券|理財商品|公司債|金融債|債券|票券|定存|異動|推選|擔任|競業|捐贈|捐助|會計師|更名|變更登記|限制員工權利|員工認股|催繳|代收|存儲|衍生性|內部稽核|簡報內容|財務報告業?(已|經)|(通過|提報).{0,20}(財務報告|財務報表)|合併營業額|營收|高爾夫|授信資產|出資額證明|投資諮詢|投資說明會|詐騙|金融資產|債權|私募基金|Fund\b|無形資產/;
const HARD = ['停工事故', '資安事件', '裁罰', '訴訟', '澄清', '更正財報']; // 這幾類不受上面的例行字眼影響
// 順序就是優先順序：同一則只歸一類。廠房設備排在簽約前面，公司自己蓋廠的工程約才不會變成接單
const RULES = [
  ['停工事故', /火災|爆炸|停工|停產|停電|災害|工安/],
  ['資安事件', /駭客|網路攻擊|遭受攻擊|未經授權存取|資通安全事件|資安事件|個資外洩/],
  ['裁罰', /裁罰|罰鍰|裁處/],
  ['訴訟', /民事裁定|訴訟|判決|仲裁|專利侵權/],
  ['澄清', /澄清|媒體報導|報載/],
  ['更正財報', /(更正|重編).*(財報|財務報告|財務報表)/],
  ['增減資', /減資|私募|(辦理|擬|決議).*(現金增資|增資發行)|暫(停|緩).*現金增資|股份.*增資發行/],
  ['資本支出', /資本(支出|預算)(?!.*實際執行情形)|投資興建|(設備|產線)採購案/],
  ['處分資產', /處分|出售|標售|解散|清算|裁撤/],
  ['廠房設備', /建廠|擴廠|擴建|擴產|興建|新建|建大樓|建築物改良|購買建物|(取得|購買|購置|訂購).*(設備|土地|不動產|廠房|廠務|建物|建築物|船|發動機|飛機)|委建|土建工程|廠務工程|機電|設備公告|採購案|地上權/],
  ['入股併購', /股份交換|公開收購|收購|合併案|公告合併|合資|股權|參與.*現金增資|對.*增資|增加投資|入資|取得.*(股份|普通股)|投資(?!人|案)|設立.*公司/],
  ['簽約得標', /得標|承攬|供貨|供應合約|長期合約|簽訂.*(合約|契約|協議)|合作意向書|策略合作|接獲.*訂單|最優申請人|獲選|投標/],
  ['庫藏股', /買回.*(庫藏股|股份)|庫藏股/],
];
const EXCEPT = { 庫藏股: /達一定標準|期間屆滿|執行完畢|執行情形|億元以上|轉讓|註銷/, 簽約得標: /裝修|保險|聯貸|授信|捐/, 增減資: /完成|生效|時程|期限|價格|註銷|參與/, 入股併購: /基金|Fund|L\.P\.|百分之百持股.*(減資|股利)/i, 廠房設備: /使用權|房屋|住宅/ };
const entity = (s) => String(s || '').replace(/&#(\d+);/g, (_, n) => { const c = String.fromCodePoint(Number(n)); return /[\u200b-\u200f]/.test(c) ? '' : c.normalize('NFKC'); }).replace(/\s+/g, ' ').trim();
// 主旨去掉「公告本公司」「代子公司…公告」這類開頭，留下做了什麼；子公司名稱另外寫
function split(s) {
  let t = entity(s).replace(/^[（([【]\s*(補充|更正)[^）)\]】]*[）)\]】]\s*/, '').replace(/[。.]$/, '').replace(/(相關資料|相關訊息|之相關資料|之相關資訊|公告)$/, '').replace(/之$/, ''), sub = '';
  const m = t.match(/^[（(]?(?:.{2,8}金控|本公司)?(?:公告)?代(?:本公司之)?(?:重要)?(?:(?:子|孫)公司之?)?\s*(.{2,70}?)公告(.+)$/);
  if (m) { sub = m[1].replace(/\(股\)\s*公司|（股）公司|股份有限公司|有限公司|\(股\)|,? ?(Co\.?, ?Ltd\.?|Company Limited|Limited|Ltd\.?|Inc\.?|Corp\.?|Corporation)$/gi, '').replace(/^本公司(之)?(子公司)?|補充$/g, '').trim(); t = m[2]; }
  t = t.replace(/^.{2,14}(金控|金融控股股份有限公司)公告/, '').replace(/^(公告)?(本公司|本行)?(公告)?(之)?/, '').replace(/^(應證交所要求)/, '').replace(/^[，,、：:]/, '').trim();
  return { sub, t };
}
export const annText = (s) => { const { sub, t } = split(s), x = `${sub ? `子公司${sub}：` : ''}${t}`; return x.length > 80 ? `${x.slice(0, 79)}…` : x; };
export function annKind(s) {
  const t = split(s).t.replace(/取得或處分資產/g, '');
  for (const [k, re] of RULES) if (re.test(t) && !EXCEPT[k]?.test(t)) return k === '資本支出' || HARD.includes(k) || !SKIP.test(t) ? k : null;
  return null;
}
// 內文裡的總金額：有新台幣就用新台幣，沒有才用外幣；讀不到就不寫
const CUR = [[/新?[台臺]幣|NTD?\$?|TWD/i, ''], [/美金|美元|USD|US\$/i, '美元'], [/人民幣|RMB|CNY/i, '人民幣'], [/日圓|日幣|JPY/i, '日圓'], [/歐元|EUR/i, '歐元'], [/越南?盾|VND/i, '越南盾'], [/泰銖|THB/i, '泰銖']];
const MUL = { 億: 1e8, 佰萬: 1e6, 百萬: 1e6, 萬: 1e4, 仟: 1e3, 千: 1e3 };
export function amountOf(body) {
  // 董事會核准的投資案寫在「預計投資金額」；寫「同上」的在「投資計畫內容」
  const plan = section(body, /預計投資金額/), sec = plan ? (/\d.*(元|億)/.test(plan.replace(/^[^:：]*[:：]/, '')) ? plan : section(body, /投資計畫內容/)) : section(body, /總金額/) || section(body, /發生緣由/).replace(/^.*(?=投資總金額)/s, ''), t = sec.replace(/^[^:：]*[:：]/, ''), hit = [];
  if (!plan && !/金額/.test(sec)) return null;
  for (const m of t.matchAll(/(新?[台臺]幣|NTD?\$?|TWD|美金|美元|USD|US\$|人民幣|RMB|CNY|日圓|日幣|JPY|歐元|EUR|越南?盾|VND|泰銖|THB)?\s*(?:NT\$|約)?\s*(?<![\d,.])(\d[\d,]*(?:\.\d+)?)\s*(億|佰萬|百萬|萬|仟|千)?\s*(美元|人民幣|日圓|歐元|元)?/gi)) {
    if (!m[1] && !m[4]) continue;
    if (/(每|平均|單價|單位價格|租金|帳面)(?:(?!總)[^。；;，,（(]){0,14}$/.test(t.slice(0, m.index))) continue; // 單價不是總額
    const name = m[1] || (m[4] !== '元' ? m[4] : '新台幣'), cur = CUR.find(([re]) => re.test(name)), v = Number(m[2].replace(/,/g, '')) * (MUL[m[3]] || 1);
    if (cur && v >= 1e6) hit.push([v, cur[1]]);
  }
  // 同一種幣別有兩個以上不同的金額（分項、A 案 B 案、累計和本次），不知道該取哪個，就不寫
  const x = hit.find((h) => !h[1]) || hit[0];
  if (!x || hit.some((h) => h[1] === x[1] && Math.abs(h[0] / x[0] - 1) > 0.01)) return null;
  const v = x[0], n = v >= 1e8 ? `${v < 1e10 ? (v / 1e8).toFixed(1).replace(/\.0$/, '') : Math.round(v / 1e8).toLocaleString('en-US')} 億` : `${Math.round(v / 1e4).toLocaleString('en-US')} 萬`;
  return `${n}${x[1] || '元'}`;
}
// 媒體報導了什麼。公司發公告說明不等於證實，文字要寫清楚
function reportOf(body) {
  const what = section(body, /報導內容/).replace(/^[^:：]*[:：]/, '').replace(/\s+/g, ' ').replace(/[「」『』"“”]/g, '').replace(/([\u4e00-\u9fff，。、；])\s+(?=[\u4e00-\u9fff])/g, '$1').trim(), who = section(body, /媒體名稱/).replace(/^[^:：]*[:：]/, '').replace(/^澄清|報導|\s+/g, '').replace(/^(\d{2,4}[/年])?\d{1,2}[/月]\d{1,2}日?/, '').trim();
  if (what.length < 6 || /^(詳|請參|如|略|同上)/.test(what)) return null;
  return `${who && who.length <= 14 ? who : '媒體'}報導「${what.length > 46 ? `${what.slice(0, 45)}…` : what}」，公司發了公告說明，不等於證實`;
}
// 金控每月的自結公告裡，累計每股盈餘是多少。兩種寫法：表格（金控那一列最後一個數字）、文字（每股稅後盈餘為 x 元）
const MON = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 };
export function selfEps(a) {
  const b = String(a.b || '');
  if (!/自結/.test(a.s) || !/(損益|盈餘)/.test(a.s) || !/每股|EPS/i.test(b)) return null;
  const mm = entity(a.s).match(/(\d{3})\s*年度?\s*(\d{1,2}|十[一二]?|[一二三四五六七八九])\s*月/);
  if (!mm) return null;
  const month = MON[mm[2]] || Number(mm[2]), rows = b.split(/\r?\n/).map((l) => l.replace(/[（(]註[^）)]*[）)]/g, '').trim());
  const say = b.match(/累計[^。；]*?每股(?:稅後)?盈餘為?\s*(-?\d+\.\d+)\s*元/);
  let eps = say ? Number(say[1]) : null;
  if (eps == null) {
    const row = rows.find((l) => /^\S{0,8}金控\S{0,4}\s/.test(l) && (l.match(/[-(（]?\d[\d,]*(\.\d+)?/g) || []).length >= 4), last = row?.match(/([-(（]?)\s*(\d[\d,]*\.\d+)[)）]?\s*$/);
    if (last) eps = Number(last[2].replace(/,/g, '')) * (last[1] ? -1 : 1);
  }
  return eps != null && month >= 1 && month <= 12 && Math.abs(eps) < 60 ? { month, eps } : null;
}
// 一家公司的公告清單（新到舊）→ [{ d, k, s }]。同一類、內容幾乎一樣的只留最新一則
export function pickAnns(list, n = ANN_MAX) {
  const out = [], seen = new Set();
  let self = null, capex = null; // 自結獲利、董事會核准的資本支出各留最新一則，不會被後來的小公告擠掉
  for (const a of (list || []).slice().sort((x, y) => (x.d + (x.t || '') < y.d + (y.t || '') ? 1 : -1))) {
    const e = selfEps(a);
    if (e) { self ||= { d: a.d, k: '自結獲利', s: `${e.month > 1 ? `前 ${e.month} 個月` : '1 月'}每股盈餘 ${e.eps.toFixed(2)} 元（未經會計師查核）` }; continue; }
    const k = annKind(a.s);
    if (!k || (k === '資本支出' && capex) || (k !== '資本支出' && out.length >= n)) continue;
    const said = k === '澄清' ? reportOf(a.b) : null, amt = ['資本支出', '廠房設備', '入股併購', '處分資產', '簽約得標'].includes(k) ? amountOf(a.b) : null;
    if (k === '澄清' && !said) continue; // 只寫「澄清媒體報導」等於沒說
    const text = said || annText(a.s), x = { d: a.d, k, s: `${text}${amt ? `（${amt}）` : ''}` }, key = k + text.replace(/[\d\s]/g, '').slice(0, 14);
    if (seen.has(key)) continue;
    seen.add(key);
    if (k === '資本支出') capex = x; else out.push(x);
  }
  return [self, capex, ...out].filter(Boolean).slice(0, n);
}
// 圖上每家只放一則，而且只放和營運直接有關的；澄清、裁罰、庫藏股這些在個股頁看
const MINOR = ['澄清', '裁罰', '更正財報', '庫藏股', '訴訟', '處分資產'];
const FIRST = ['自結獲利', '資本支出'], rank = (x) => (FIRST.includes(x.k) ? 0 : MINOR.includes(x.k) ? 2 : 1);
export const topAnn = (l) => (l || []).filter((x) => rank(x) < 2).sort((a, b) => rank(a) - rank(b) || (a.d < b.d ? 1 : -1))[0] || null;
export const buildCoAnns = (anns, ids) => Object.fromEntries(ids.map((id) => [id, pickAnns(anns?.[id])]).filter(([, l]) => l.length));
// 本機收集的和網站整理的合起來：電腦沒開的日子由網站補
export function mergeCoAnns(local, site, ids) {
  const out = {};
  for (const id of ids) {
    const seen = new Set(), one = new Set();
    const l = [...(local?.[id] || []), ...(site?.[id] || [])].sort((x, y) => (x.d < y.d ? 1 : x.d > y.d ? -1 : 0))
      .filter((x) => !seen.has(x.d + x.k + x.s) && seen.add(x.d + x.k + x.s)).filter((x) => !FIRST.includes(x.k) || (!one.has(x.k) && one.add(x.k)));
    if (l.length) out[id] = l.sort((x, y) => FIRST.includes(y.k) - FIRST.includes(x.k)).slice(0, ANN_MAX);
  }
  return out;
}
const HOURS = 6 * 3600e3;
export async function loadCoAnns(ids, fetchFn = fetchWithTimeout) {
  const { anns = {}, coAnns = null } = await chrome.storage.local.get(['anns', 'coAnns']);
  let site = coAnns;
  if (!site || Date.now() - site.at > HOURS) {
    try {
      const r = await fetchFn(CO_ANNS_URL, { cache: 'no-store' });
      const j = r.ok ? await r.json() : null;
      if (j?.list && typeof j.list === 'object') { site = { at: Date.now(), list: j.list }; await chrome.storage.local.set({ coAnns: site }); }
    } catch (e) { /* 網站暫時連不上就用本機的 */ }
  }
  const from = new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10), fresh = Object.fromEntries(Object.entries(site?.list || {}).map(([id, l]) => [id, l.filter((x) => x.d >= from)]));
  return mergeCoAnns(buildCoAnns(anns, ids), fresh, ids);
}
