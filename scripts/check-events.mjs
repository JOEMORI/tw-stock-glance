// 用過去真的發生過的日期驗證大事範本，並產生插件附的資料。
// node scripts/check-events.mjs <history.json 全市場行情> [近兩個月新聞資料夾]   → data/event-history.json
// 日期清單：scripts/event-dates.json（每種大事的認定標準寫在 how；日期先定好，才算股價）。
// 分組與計算和插件用同一份程式（lib/event-track.js）。
import fs from 'node:fs';
import { installChrome } from './chrome-shim.mjs';
import { EVENTS, matches, triggers, headlines, byDay, addDays } from '../lib/event-templates.js';
import { groupIds, measure, summary, verdict } from '../lib/event-track.js';
import { setBuiltin, fineAll } from '../lib/classify.js';
installChrome((process.env.TMPDIR || '/tmp') + '/ev-store.json');
const [histFile, newsDir] = process.argv.slice(2), here = (p) => new URL(p, import.meta.url);
setBuiltin(JSON.parse(fs.readFileSync(here('../data/companies.json'))));
const fine = fineAll({}), market = JSON.parse(fs.readFileSync(histFile)), dates = JSON.parse(fs.readFileSync(here('./event-dates.json')));
const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);
const res = {}, pool = [];
for (const ev of EVENTS) {
  const src = dates[ev.id] || { how: '', list: [] };
  const hurt = groupIds(ev.hurt, fine), help = groupIds(ev.help, fine);
  const list = src.list.map(([date, what]) => ({ date, what, ...(date <= market.dates.at(-1) ? measure(market, date, hurt, help) : null) }));
  const s5 = summary(list, 'd5'), s20 = summary(list, 'd20');
  pool.push(...list);
  res[ev.id] = { how: src.how, verdict: verdict(s20), s5, s20, events: list };
  const f = (s) => (s.n ? `${s.mean > 0 ? '+' : ''}${s.mean.toFixed(1)}%（對 ${s.win}/${s.n}，受傷 ${s.hurt?.toFixed(1) ?? '–'}、受惠 ${s.help?.toFixed(1) ?? '–'}）` : '沒有');
  const now = summary(list, 'now');
  console.log(`${verdict(s20).padEnd(4)} ${ev.name}：${list.length} 次｜當下 ${f(now)}｜5 日 ${f(s5)}｜20 日 ${f(s20)}${s20.t ? ` t ${s20.t.toFixed(1)}` : ''}`);
}
for (const k of ['now', 'd5', 'd20']) { const s = summary(pool, k); if (s.n) console.log(`全部合計 ${k}：${s.mean.toFixed(2)}%，對 ${s.win}/${s.n}，t ${s.t?.toFixed(2)}，受傷 ${s.hurt.toFixed(2)}、受惠 ${s.help.toFixed(2)}`); }

// 起始資料：近兩個月每天有幾家媒體報導（新使用者才有「平常量」可以比），和這段時間已經發生的大事
// 沒給新聞資料夾就沿用原本的
const old = fs.existsSync(here('../data/event-history.json')) ? JSON.parse(fs.readFileSync(here('../data/event-history.json'))) : {};
const news = (ev) => { const o = JSON.parse(fs.readFileSync(`${newsDir}/${ev.id}.json`)); return Object.entries(o.months).flatMap(([m, l]) => (m >= '2026-10-01' ? l : [])).map(([date, source, title, at, link]) => ({ date, source, title, at, link })).filter((x) => matches(ev, x.title)); };
const seed = newsDir ? {} : old.seed || {}, recent = newsDir ? {} : old.recent || {};
const seedTo = newsDir ? EVENTS.flatMap((ev) => news(ev).map((x) => x.date)).sort().at(-1) : old.seedTo || '';
if (newsDir) for (const ev of EVENTS) {
  const items = news(ev), days = byDay(items), end = seedTo, from = addDays(end, -33);
  seed[ev.id] = Object.fromEntries(Object.entries(days).filter(([d]) => d >= from).sort().map(([d, v]) => [d, d >= addDays(end, -2) ? v : v.length]));
  const t = triggers(days, addDays(end, -22), end);
  if (t.length) recent[ev.id] = t.map((x) => ({ ...x, heads: headlines(items, x.date).map(({ title, source, date, link }) => ({ title, source, date, ...(link ? { link } : {}) })) }));
}
const side = (x) => (x ? { hurt: r1(x.hurt), help: r1(x.help), spread: r1(x.spread) } : null);
const slim = (e) => ({ date: e.date, what: e.what, ...(e.now ? { now: side(e.now) } : {}), ...(e.d20 ? { d20: side(e.d20) } : {}) });
const total = (k) => { const s = summary(pool, k); return { n: s.n, win: s.win, mean: Math.round(s.mean * 100) / 100 }; };
fs.writeFileSync(here('../data/event-history.json'), JSON.stringify({ generated: market.dates.at(-1), from: market.dates[0], total: { now: total('now'), d5: total('d5'), d20: total('d20') }, templates: Object.fromEntries(Object.entries(res).map(([k, v]) => [k, { how: v.how, events: v.events.map(slim) }])), seedTo, seed, recent }));
for (const [k, l] of Object.entries(recent)) for (const x of l) console.log('近期', k, x.date, x.n, x.heads[0]?.title);
