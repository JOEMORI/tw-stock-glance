import { fetchWithTimeout } from './net.js';
// 長期歷史一次補齊，不用帳號或金鑰：
//   季財報：公開資訊觀測站「綜合損益表彙總」，一季一個全市場檔（上市、上櫃各一）→ fq:<年>Q<季>
//   月營收：公開資訊觀測站「營業收入統計表」，一個月四個檔（上市、上櫃，各分國內公司與外國公司；名稱有 -KY 的在外國公司）→ rev:<年-月>
//   本益比：證交所、櫃買中心的每日本益比檔，過去三年每週取一天 → pw:<日期>
// 都是全市場一個檔，跟自選股檔數無關。第一次約 5 分鐘（背景分次補），之後只補新的季度、月份。
// 交易所 openapi 的最新資料優先：同一季、同一個月已經有的股票不會被覆蓋。
import { localKeys } from './storage.js';
import { twseJSON, tstToday } from './market.js';
import { parse as arcParse, readArchive } from './archive.js';

const MOPS = 'https://mopsov.twse.com.tw';
let MOPS_GAP = 3000; // 觀測站對頻繁查詢會回「查詢過於頻繁」，間隔放寬
export function setMopsGap(ms) { MOPS_GAP = ms; } // 測試用
export const FIN_YEARS = 3; // 季財報往回補到三年前的第一季（算單季與年增需要前一季、去年同季）
export const REV_MONTHS = 24; // 月營收往回 24 個月（每個檔附去年同月，等於有三年）
export const PE_WEEKS = 156; // 本益比三年、每週一天

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const strip = (s) => String(s).replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').replace(/\s+/g, '').trim();
const num = (s) => { const t = String(s ?? '').replace(/,/g, '').trim(); if (t === '' || /^-+$/.test(t)) return null; const x = Number(t); return Number.isFinite(x) ? x : null; };
const k1000 = (s) => { const x = num(s); return x == null ? null : x * 1000; };
const cellsOf = (row, tag = 'td') => [...row.matchAll(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'gi'))].map((m) => strip(m[1]));

// ---------- 解析（純函式，Node 測試用真實回應） ----------
// 綜合損益表彙總：一般業、銀行、金控、保險、證券、其他各一張表，欄位不同，依表頭找欄。
// 和交易所 openapi 用同一套欄位（營業收入、營業毛利淨額、營業利益、基本每股盈餘），單季相減時才不會混用不同定義。
// 回傳 { id: [營收, 毛利, 營業利益, EPS] }（金額為元）；沒有資料回傳 null
export function parseMopsFin(html) {
  const map = {};
  for (const t of String(html).match(/<table class='hasBorder'[\s\S]*?<\/table>/gi) || []) {
    const head = cellsOf(t, 'th');
    const ix = (...names) => { for (const n of names) { const i = head.indexOf(n); if (i >= 0) return i; } return -1; };
    const iId = ix('公司代號'), iRev = ix('營業收入'), iGp = ix('營業毛利（毛損）淨額', '營業毛利（毛損）'), iOp = ix('營業利益（損失）'), iEps = ix('基本每股盈餘（元）');
    if (iId < 0 || iEps < 0) continue;
    for (const m of t.matchAll(/<tr class='(?:even|odd)'>([\s\S]*?)<\/tr>/gi)) {
      const c = cellsOf(m[1]);
      const id = c[iId];
      if (!/^\d{4}$/.test(id || '')) continue;
      const at = (i) => (i < 0 ? null : k1000(c[i]));
      map[id] = [at(iRev), at(iGp), at(iOp), num(c[iEps])];
    }
  }
  return Object.keys(map).length ? map : null;
}

// 營業收入統計表（國內公司、外國公司格式相同）：當月、上月、去年當月、當月累計、去年累計（元），和 exchange.parseRevenue 同格式
export function parseMopsRev(html) {
  const s = String(html);
  const t = s.match(/(\d{2,3})年(\d{1,2})月份/);
  if (!t) return null;
  const ym = `${Number(t[1]) + 1911}-${String(t[2]).padStart(2, '0')}`;
  const map = {};
  for (const m of s.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    if (/<th/i.test(m[1])) continue;
    const c = cellsOf(m[1]);
    if (c.length < 10 || !/^\d{4}$/.test(c[0])) continue;
    map[c[0]] = [k1000(c[2]), k1000(c[3]), k1000(c[4]), k1000(c[7]), k1000(c[8])];
  }
  return Object.keys(map).length ? { ym, map } : null;
}

// ---------- 要補哪些 ----------
const qKey = (y, s) => `${y}Q${s}`;
// 已經過了法定公布期限的季度：Q1 5/15、Q2 8/14、Q3 11/14、年報 隔年 3/31（多留 3 天）
export function publishedQuarters(today = tstToday()) {
  const [Y] = today.split('-').map(Number);
  const due = (y, s) => (s === 4 ? `${y + 1}-04-03` : `${y}-${['05-18', '08-17', '11-17'][s - 1]}`);
  const out = [];
  for (let y = Y - FIN_YEARS; y <= Y; y++) for (let s = 1; s <= 4; s++) if (due(y, s) <= today) out.push({ y, s, key: qKey(y, s) });
  return out;
}
// 已經過公布期限（隔月 10 日，多留 2 天）的月份，新到舊
export function publishedMonths(today = tstToday(), n = REV_MONTHS) {
  let [y, m, d] = today.split('-').map(Number);
  m -= d >= 12 ? 1 : 2;
  const out = [];
  for (let i = 0; i < n; i++) {
    while (m <= 0) { m += 12; y--; }
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m--;
  }
  return out;
}
// 過去三年每週五（新到舊，不含最近一週；最近的日子由每日存檔提供）
export function weeklyFridays(today = tstToday(), n = PE_WEEKS) {
  const d = new Date(today + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 2) % 7) - 7); // 上上個週五以前
  const out = [];
  for (let i = 0; i < n; i++) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() - 7); }
  return out;
}

// ---------- 抓取 ----------
let mopsAt = 0;
export async function mops(url, body) {
  for (let i = 0; i < 2; i++) {
    const at = Math.max(Date.now(), mopsAt + MOPS_GAP);
    mopsAt = at;
    if (at > Date.now()) await sleep(at - Date.now());
    try {
      const r = await fetchWithTimeout(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, cache: 'no-store' } : { cache: 'no-store' }, 25_000);
      if (r.ok) {
        const buf = await r.arrayBuffer();
        return /\/nas\//.test(url) ? new TextDecoder('big5').decode(buf) : new TextDecoder('utf-8').decode(buf);
      }
    } catch (e) { /* 重試 */ }
    await sleep(5000 * (i + 1));
  }
  throw new Error('公開資訊觀測站暫時連不上');
}
const finBody = (y, s, typek) => `encodeURIComponent=1&step=1&firstin=1&off=1&isQuery=Y&TYPEK=${typek}&year=${y - 1911}&season=${String(s).padStart(2, '0')}`;
// 市場代號後面加 1 是外國公司（-KY）那一頁。5.2 以前漏抓，KY 公司只有交易所每月公布後慢慢累積的部分
export const REV_PAGES = ['sii', 'otc', 'sii1', 'otc1'];
const revURL = (ym, mk) => { const [y, m] = ym.split('-').map(Number); return `${MOPS}/nas/t21/${mk.slice(0, 3)}/t21sc03_${y - 1911}_${m}_${mk[3] || 0}.html`; };

async function bump() {
  const { exVer = 0 } = await chrome.storage.local.get('exVer');
  await chrome.storage.local.set({ exVer: exVer + 1 });
}
// 進度記錄：{ fin: { '2025Q2': { sii: true|'na', otc: … } }, rev: {...}, pe: { 週五: 實際日期|'na' }, tries: { key: { n, at } } }
async function getBf() { const { bf } = await chrome.storage.local.get('bf'); return bf || { fin: {}, rev: {}, pe: {}, tries: {} }; }
// 財報營收（mops）和本益比（pe）會同時補，各自只寫自己那幾欄；整份寫回去會蓋掉對方剛記下的進度，下次又重抓
const MINE = { mops: ['fin', 'rev'], pe: ['pe'] };
export async function saveBf(bf, who) {
  const cur = await getBf(), mine = (k) => MINE[who].includes(k.split(':')[0]), pick = (t, f) => Object.entries(t).filter(([k]) => f(k));
  const next = { ...cur, tries: Object.fromEntries([...pick(cur.tries, (k) => !mine(k)), ...pick(bf.tries, mine)]) };
  for (const k of MINE[who]) next[k] = bf[k];
  if (who === 'mops') { if (bf.hold) next.hold = bf.hold; else delete next.hold; }
  await chrome.storage.local.set({ bf: next });
}
// 沒抓到時 6 小時內不重試；同一份連續三次沒有資料就放棄（例如那一季上櫃沒有資料）
function canTry(bf, k) { const t = bf.tries[k]; return !t || (t.n < 3 && Date.now() - t.at > 6 * 3600e3); }
function failed(bf, k) { const t = bf.tries[k] || { n: 0 }; bf.tries[k] = { n: t.n + 1, at: Date.now() }; }
// 月營收只抓已經公布的月份，不會整頁空白。連續四份都空白就是觀測站在擋：停手、不記成沒資料，6 小時後再抓
const BLANK_STOP = 4, HOLD = 6 * 3600e3;

// 公開資訊觀測站：季財報與月營收（新到舊）
export async function ensureMopsHistory({ onProgress, budgetMs = Infinity } = {}) {
  const t0 = Date.now();
  const bf = await getBf();
  if (Date.now() - (bf.hold || 0) < HOLD) return { done: false, wrote: 0, held: true };
  const jobs = [];
  for (const q of publishedQuarters().reverse()) for (const mk of ['sii', 'otc']) if (!bf.fin[q.key]?.[mk]) jobs.push({ kind: 'fin', ...q, mk });
  for (const ym of publishedMonths()) for (const mk of REV_PAGES) if (!bf.rev[ym]?.[mk]) jobs.push({ kind: 'rev', ym, mk });
  const todo = jobs.filter((j) => canTry(bf, `${j.kind}:${j.key || j.ym}:${j.mk}`));
  delete bf.hold;
  let n = 0, wrote = 0, blank = [];
  const keyOf = (j) => `${j.kind}:${j.key || j.ym}:${j.mk}`;
  const miss = (j) => { const k = keyOf(j); failed(bf, k); if (bf.tries[k].n >= 3) ((j.kind === 'fin' ? bf.fin : bf.rev)[j.key || j.ym] ||= {})[j.mk] = 'na'; };
  for (const j of todo) {
    if (Date.now() - t0 > budgetMs) break;
    n++;
    onProgress?.(`補齊財報與營收歷史 ${n}/${todo.length}（只有第一次）`);
    const book = j.kind === 'fin' ? bf.fin : bf.rev;
    const id = j.key || j.ym;
    try {
      let storeKey, map;
      if (j.kind === 'fin') {
        map = parseMopsFin(await mops(`${MOPS}/mops/web/ajax_t163sb04`, finBody(j.y, j.s, j.mk)));
        storeKey = 'fq:' + j.key;
      } else {
        const p = parseMopsRev(await mops(revURL(j.ym, j.mk)));
        map = p && p.ym === j.ym ? p.map : null;
        storeKey = 'rev:' + j.ym;
      }
      if (!map) {
        if (j.kind === 'fin') miss(j);
        else if (blank.push(j) >= BLANK_STOP) { blank = []; bf.hold = Date.now(); break; }
        continue;
      }
      blank.forEach(miss); blank = [];
      const { [storeKey]: cur = {} } = await chrome.storage.local.get(storeKey);
      await chrome.storage.local.set({ [storeKey]: { ...map, ...cur } });
      (book[id] ||= {})[j.mk] = true;
      wrote++;
    } catch (e) {
      failed(bf, keyOf(j));
    } finally {
      await saveBf(bf, 'mops');
    }
  }
  if (blank.length) { blank.forEach(miss); await saveBf(bf, 'mops'); }
  if (wrote) await bump();
  return { done: !bf.hold && (!todo.length || n === todo.length), wrote };
}

// 本益比：過去三年每週五一份（休市就往前一天，最多到週三）。已經有每日存檔的週跳過。
export async function ensurePeHistory({ onProgress, budgetMs = Infinity } = {}) {
  const t0 = Date.now();
  const bf = await getBf();
  const arc = (await readArchive()).filter((r) => r.v && Object.keys(r.v).length).map((r) => r.date);
  const weekOf = (d) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
  const arcWeeks = new Set(arc.map(weekOf));
  const todo = weeklyFridays().filter((f) => !bf.pe[f] && !arcWeeks.has(weekOf(f)) && canTry(bf, 'pe:' + f));
  let n = 0, wrote = 0;
  for (const fri of todo) {
    if (Date.now() - t0 > budgetMs) break;
    n++;
    onProgress?.(`補齊三年本益比 ${n}/${todo.length}（只有第一次）`);
    let got = null;
    for (let back = 0; back < 3 && !got; back++) {
      const d = new Date(fri + 'T00:00:00Z');
      d.setUTCDate(d.getUTCDate() - back);
      const day = d.toISOString().slice(0, 10);
      try {
        const [tw, otc] = await Promise.all([
          twseJSON(`https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU_d?date=${day.replaceAll('-', '')}&selectType=ALL&response=json`).then((j) => arcParse.twV(j, day)).catch(() => null),
          twseJSON(`https://www.tpex.org.tw/www/zh-tw/afterTrading/peQryDate?date=${encodeURIComponent(day.replaceAll('-', '/'))}&response=json`).then((j) => arcParse.otcV(j, day)).catch(() => null),
        ]);
        if (tw && Object.keys(tw).length) {
          const map = {};
          for (const [id, [per, , pbr]] of Object.entries({ ...(otc || {}), ...tw })) map[id] = [per, pbr];
          got = { day, map };
        }
      } catch (e) { /* 換前一天 */ }
    }
    if (got) {
      await chrome.storage.local.set({ ['pw:' + got.day]: got.map });
      bf.pe[fri] = got.day;
      wrote++;
    } else {
      failed(bf, 'pe:' + fri);
      if (bf.tries['pe:' + fri].n >= 3) bf.pe[fri] = 'na';
    }
    await saveBf(bf, 'pe');
  }
  // 超過三年的週不再需要
  const keep = new Set(weeklyFridays().map((f) => bf.pe[f]).filter(Boolean));
  const old = (await localKeys()).filter((k) => k.startsWith('pw:') && !keep.has(k.slice(3)));
  if (old.length) await chrome.storage.local.remove(old);
  for (const f of Object.keys(bf.pe)) if (!weeklyFridays().includes(f)) delete bf.pe[f];
  await saveBf(bf, 'pe');
  if (wrote || old.length) await bump();
  return { done: n === todo.length, wrote };
}

// 讀全市場的前綴資料（同一個頁面內快取，exVer 變了才重讀；營收、財報、本益比共用）
const memo = {};
export async function readPrefix(prefix) {
  const { exVer = 0 } = await chrome.storage.local.get('exVer');
  const m = memo[prefix];
  if (m && m.ver === exVer) return m.data;
  const ks = (await localKeys()).filter((k) => k.startsWith(prefix)).sort();
  const data = ks.length ? await chrome.storage.local.get(ks) : {};
  memo[prefix] = { ver: exVer, data };
  return data;
}
export { bump as bumpExVer };

// 單一股票的每週本益比、股價淨值比 → [{ date, PER, PBR }]
export async function peWeekly(id) {
  const all = await readPrefix('pw:');
  const out = [];
  for (const k of Object.keys(all).sort()) { const v = all[k]?.[id]; if (v) out.push({ date: k.slice(3), PER: v[0], PBR: v[1] }); }
  return out;
}

// 同業比較用：多檔股票的本益比（最新存檔）、最新月營收年增、今年累計 EPS 年增
export async function fundSnapshot(ids) {
  const out = {};
  const days = await readArchive();
  const lastV = [...days].reverse().find((r) => r.v && Object.keys(r.v).length);
  const rev = await readPrefix('rev:');
  const revKeys = Object.keys(rev).sort().reverse();
  const fq = await readPrefix('fq:');
  const fqKeys = Object.keys(fq).sort().reverse();
  for (const id of ids) {
    const o = { pe: lastV?.v?.[id]?.[0] ?? null, revYoy: null, revYm: null, epsYoy: null, epsSpan: null };
    const rk = revKeys.find((k) => rev[k]?.[id]?.[0] > 0);
    if (rk) { const r = rev[rk][id]; o.revYm = rk.slice(4); o.revYoy = r[2] > 0 ? (r[0] / r[2] - 1) * 100 : null; }
    const fk = fqKeys.find((k) => fq[k]?.[id]?.[3] != null);
    if (fk) {
      const y = Number(fk.slice(3, 7)), s = Number(fk.slice(8));
      const cur = fq[fk][id][3], ly = fq[`fq:${y - 1}Q${s}`]?.[id]?.[3];
      o.epsSpan = s === 4 ? `${y} 全年` : `${y} 前 ${s} 季`;
      o.epsYoy = ly ? ((cur - ly) / Math.abs(ly)) * 100 : null;
    }
    out[id] = o;
  }
  return out;
}
