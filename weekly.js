import { initScale } from './lib/ui.js';
import { initShell } from './lib/shell.js';
initScale();
initShell();
import { getWatchlist, getSettings, localKeys } from './lib/storage.js';
import { loadStock, getStockInfo, loadEntityLong } from './lib/api.js';
import { analyze, aggregate, levels, breakouts, sma, instDaily, weekBand, weekKeyOf } from './lib/indicators.js';
import { getRelations } from './lib/relations.js';
import { ensureMarket, readMarket } from './lib/market.js';
import { THEMES, rankSpan } from './lib/sectors.js';
import { loadCalendar } from './lib/calendar.js';
import { breadthSeries } from './lib/pulse.js';
import { readArchive } from './lib/archive.js';
import { instDays } from './lib/flow.js';
import { readWarn, warnOf } from './lib/warn.js';
import { macroEvents, loadUsEarnings, earningsEvents, US_BIG, MACRO_UNTIL } from './lib/macro.js';
import { loadEventResults, impactOf, NEWS_Q } from './lib/event-results.js';
import { googleNews } from './lib/gnews.js';
import { loadBuiltin, fineAll } from './lib/classify.js';
import { getHoldings } from './lib/tracking.js';
import { weekAhead, checkWeek, weekClose, tally, settleDates, weekChanges } from './lib/weekahead.js';
import { initHolidays, closedName } from './lib/holidays.js';
import { $, esc, fmtInt, sPct, tone, md } from './lib/format.js';

const W = ['日', '一', '二', '三', '四', '五', '六'];
const wd = (date) => W[new Date(date + 'T00:00:00Z').getUTCDay()];
const weekKey = (t) => {
  const d = new Date(t + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};
function isoWeek(date) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const y = d.getUTCFullYear(), y0 = new Date(Date.UTC(y, 0, 1)); // 跨年那一週算哪一年，看星期四
  return `${y} 第 ${Math.ceil(((d - y0) / 86400000 + 1) / 7)} 週`;
}
const link = (id, name) => `<a class="stock-link" href="dashboard.html#${esc(id)}">${esc(name || id)}</a>`;
const setStatus = (t, err = false) => { $('status').textContent = t; $('status').classList.toggle('err', err); };

$('print').addEventListener('click', () => window.print());

// 每檔的週資料
function weekStats(a, data) {
  const d = a.daily;
  const wk = weekKey(d.at(-1).time);
  const thisWeek = d.filter((x) => weekKey(x.time) === wk);
  const before = d.filter((x) => weekKey(x.time) < wk);
  const prevKey = before.length ? weekKey(before.at(-1).time) : null;
  const prevWeek = before.filter((x) => weekKey(x.time) === prevKey);
  const close = thisWeek.at(-1).close;
  const prevClose = before.length ? before.at(-1).close : thisWeek[0].open;
  const vol = thisWeek.reduce((s, x) => s + x.volume, 0);
  const pvol = prevWeek.reduce((s, x) => s + x.volume, 0);
  const days = new Set(thisWeek.map((x) => x.time));
  const inst = instDaily(data.inst || []).filter((x) => days.has(x.date));
  const sum = (k) => inst.reduce((s, x) => s + x[k], 0);
  const weekly = aggregate(d, 'w');
  const lv = levels(weekly, 2, 52);
  // 本週發生的訊號
  const events = [];
  for (const b of breakouts(d, 20)) if (days.has(b.time)) events.push({ t: `${md(b.time)} ${b.type === 'up' ? '帶量突破 20 日高點' : '跌破 20 日低點'}`, d: b.type === 'up' ? 1 : -1 });
  const ma = new Map(sma(d, 20).map((x) => [x.time, x.value]));
  for (let i = 1; i < d.length; i++) {
    if (!days.has(d[i].time)) continue;
    const m = ma.get(d[i].time), mp = ma.get(d[i - 1].time);
    if (m == null || mp == null) continue;
    if (d[i].close > m && d[i - 1].close <= mp) events.push({ t: `${md(d[i].time)} 站上月線`, d: 1 });
    if (d[i].close < m && d[i - 1].close >= mp) events.push({ t: `${md(d[i].time)} 跌破月線`, d: -1 });
  }
  const band = weekBand(d);
  return {
    first: thisWeek[0].time, last: thisWeek.at(-1).time, close, chg: close - prevClose, pct: (close / prevClose - 1) * 100,
    vol, volRatio: pvol ? vol / pvol : null,
    foreign: sum('foreign'), trust: sum('trust'), dealer: sum('dealer'),
    res: lv.res?.price ?? null, sup: lv.sup?.price ?? null, events,
    low: band?.low ?? close, high: band?.high ?? close,
  };
}

// 剛公布的大事：官方結果；沒有固定格式的（日銀、電價）或還沒整理到的，列新聞標題
async function renderDone(lastDay, impactHTML) {
  const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  const from = new Date(Date.parse(lastDay) - 9 * 864e5).toISOString().slice(0, 10);
  const evs = macroEvents(from, today).filter((e) => e.key && !/待公告/.test(e.t) && (e.date < today || e.scope === 'tw')).reverse();
  const res = await loadEventResults().catch(() => []);
  const rows = [];
  for (const e of evs) {
    const r = res.find((x) => x.date === e.date && x.key === e.key);
    let body = r ? `<b>${esc(r.text)}</b> <a class="small" href="${esc(r.url)}" target="_blank" rel="noopener">官方公告</a>` : '';
    if (!r) {
      const age = Math.ceil((Date.now() - Date.parse(e.date)) / 864e5) + 1;
      const news = (await googleNews(NEWS_Q[e.key], { days: Math.max(4, age), limit: 12 }).catch(() => [])).filter((n) => n.date.slice(0, 10) >= e.date).slice(0, 2);
      body = news.length ? news.map((n) => `<a href="${esc(n.link)}" target="_blank" rel="noopener">${esc(n.title)}</a> <span class="muted small">${esc(n.source)}</span>`).join('<br>') : '<span class="muted">結果還沒整理到</span>';
    }
    rows.push(`<div class="intl"><span class="muted num">${md(e.date)}（${wd(e.date)}）</span><span><span class="tag-intl">${e.scope === 'tw' ? '國內政策' : '國際'}</span>${esc(e.t)}：${body}${impactHTML(e.key, r ? r.dir : null)}</span></div>`);
  }
  $('calDone').innerHTML = rows.join('') || '<div><span></span><span class="muted">最近沒有央行會議、美國重要數據或電價審議。</span></div>';
}

async function init() {
  const settings = await getSettings();
  document.documentElement.dataset.convention = settings.convention;
  const ids = await getWatchlist();
  let info = {};
  try { info = await getStockInfo(); } catch (e) { /* 名稱用代號 */ }
  const name = (id) => info[id]?.name || id;

  setStatus('整理自選股資料');
  await initHolidays().catch(() => {});
  const got = [];
  for (const id of ids) {
    try {
      const data = await loadStock(id);
      const a = analyze(data);
      if (!a.empty) got.push({ id, name: name(id), data, a, w: weekStats(a, data) });
    } catch (e) { /* 單檔失敗略過 */ }
  }
  if (!got.length) return setStatus('沒有可用的自選股資料，請先開啟收盤速覽頁更新', true);

  const lastDay = got.map((r) => r.w.last).sort().at(-1);
  // 停牌的股票最後一筆是以前的，不能混進這一週
  const rows = got.filter((r) => weekKey(r.w.last) === weekKey(lastDay)), idle = got.filter((r) => !rows.includes(r));
  const firstDay = rows.map((r) => r.w.first).sort()[0];
  // 上週記下的波動區間（背景每週六存，或上週打開週報時存）
  const thisKey = weekKeyOf(lastDay);
  const prevKey = new Date(Date.parse(thisKey + 'T00:00:00Z') - 7 * 86400000).toISOString().slice(0, 10);
  const stored = await chrome.storage.local.get(['wkPred:' + prevKey, 'wk:' + prevKey]);
  const prevPred = stored['wkPred:' + prevKey] || stored['wk:' + prevKey]?.preds || {};
  $('wkLabel').textContent = `WEEKLY REPORT · ${isoWeek(lastDay)}`;
  $('wkRange').textContent = `涵蓋 ${md(firstDay)}（${wd(firstDay)}）至 ${md(lastDay)}（${wd(lastDay)}）`;
  document.title = `每週報告 ${md(firstDay)}–${md(lastDay)}`;

  // 自選股這週什麼變了
  let warn = null;
  try { warn = await readWarn(); } catch (e) { /* 沒有 */ }
  const wkFirst = firstDay;
  const changed = [], quiet = [];
  for (const r of rows) {
    const d = r.a.daily;
    const cut = d.findIndex((x) => x.time >= wkFirst) - 1;
    const ch = cut > 0 ? weekChanges(d, cut, { inst: instDaily(r.data.inst || []), warn: warnOf(warn, r.id), val: r.a.valuation, per: r.a.per?.PER }) : [];
    (ch.length ? changed : quiet).push({ ...r, ch });
  }
  $('changes').innerHTML = (changed.map((r) => `<div class="wk-ch"><div><b>${link(r.id, r.name)}</b> <span class="muted small">${r.id}</span><br><span class="num ${tone(r.w.pct)} small">本週 ${sPct(r.w.pct)}</span></div><ul>${r.ch.map((c) => `<li class="${c.d > 0 ? 'up' : 'down'}"><span style="color:var(--ink)">${esc(c.t)}</span></li>`).join('')}</ul></div>`).join('')
    || '<div class="wk-ch"><div></div><div class="muted">這週自選股沒有明顯轉折。</div></div>')
    + (changed.length && quiet.length ? `<div class="wk-ch"><div class="muted small">沒有明顯轉折</div><div class="muted small">${quiet.map((r) => esc(r.name)).join('、')}</div></div>` : '')
    + (idle.length ? `<div class="wk-ch"><div class="muted small">這週沒有成交</div><div class="muted small">${idle.map((r) => `${esc(r.name)}（最後交易 ${md(r.w.last)}）`).join('、')}</div></div>` : '');

  // 族群輪動與強勢股
  setStatus('整理全市場行情');
  let market = await readMarket();
  if (market.dates.length < 11 || market.dates.at(-1) < lastDay) {
    try { market = await ensureMarket({ onProgress: (t) => setStatus(t) }); } catch (e) { setStatus('全市場行情：' + e.message, true); }
  }
  let rotFact = null, topFact = null;
  // 用這一週實際的交易日算，連假少一天時不會多算到上週
  const from = market.dates.findIndex((d) => d >= firstDay) - 1;
  if (from >= 5 && market.dates.at(-1) >= firstDay) {
    const end = market.dates.length - 1, was = market.dates.findIndex((d) => d >= weekKey(market.dates[from])) - 1;
    const now = rankSpan(market, THEMES, from, end);
    const prev = rankSpan(market, THEMES, was, from);
    const prevRank = new Map(prev.map((s, i) => [s.name, i + 1]));
    const riser = now.map((s, i) => ({ s, up: (prevRank.get(s.name) ?? i + 1) - (i + 1), rank: i + 1 })).sort((a, b) => b.up - a.up)[0];
    topFact = now[0];
    if (riser && riser.up >= 2) rotFact = riser;
  }

  // 下週大盤：加權指數近兩年日 K
  setStatus('推估下週大盤');
  let wa = null, idxWeek = null, bars = [];
  try {
    const rowsI = await loadEntityLong({ kind: 'tw', id: 'TAIEX' });
    const ib = rowsI.map((r) => ({ time: r[0], open: r[1], high: r[2], low: r[3], close: r[4], volume: 0 })).filter((x) => x.close > 0);
    bars = ib;
    let inst = [];
    try { inst = instDays(await readArchive()); } catch (e) { /* 法人存檔還沒有 */ }
    const k0 = ib.findIndex((x) => x.time >= firstDay);
    if (k0 > 0) idxWeek = { close: ib.at(-1).close, pct: (ib.at(-1).close / ib[k0 - 1].close - 1) * 100 };
    wa = weekAhead(ib, { bs: market.dates.length > 21 ? breadthSeries(market) : null, inst, market });
  } catch (e) { /* 指數資料暫時抓不到 */ }
  renderMarket(wa, thisKey, prevKey, bars);

  // 下週大事
  setStatus('整理行事曆');
  const nextMon = new Date(weekKey(lastDay) + 'T00:00:00Z');
  nextMon.setUTCDate(nextMon.getUTCDate() + 7);
  const days = [...Array(5)].map((_, i) => { const d = new Date(nextMon); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10); });
  const cal = [];
  const seenEv = new Set();
  for (const r of rows) {
    try {
      const evs = await loadCalendar({ id: r.id, name: r.name, industries: info[r.id]?.industries }, await getRelations(r.id), { from: days[0], to: days[4], divs: r.data.div });
      for (const e of evs) {
        const rev = e.t === '上月營收公布期限';
        const k = rev ? e.date + e.t : e.date + e.who.id + e.t;
        if (seenEv.has(k)) continue;
        seenEv.add(k);
        const who = rev ? '自選股' : e.who.self ? e.who.name : `${e.who.name}（${r.name} 的${e.who.rel}）`;
        cal.push({ d: e.date, t: `${who} ${e.t}${e.note ? '：' + e.note : ''}` });
      }
    } catch (e) { /* 略過 */ }
  }
  for (const d of settleDates(days[0], days[4], (d) => !!closedName(d))) cal.push({ d, t: '台指期、台指選擇權月結算（結算前後波動常放大）' });
  // 國際與國內政策：央行、電價審議會、美國數據、美股休市；美股大型科技股財報（含週末，週五晚上、週六凌晨的事件台股週一反應）
  const intlTo = new Date(Date.parse(days[4] + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
  // 和你有關：依細分類對照自選股與持股
  let fine = {};
  try { await loadBuiltin(); fine = fineAll((await chrome.storage.sync.get('clsOverride')).clsOverride || {}); } catch (e) { /* 沒有分類就不列 */ }
  const mine = [...new Set([...(await getHoldings().catch(() => [])).map((h) => h.id), ...ids])];
  const impactHTML = (key, dir) => impactOf(key, mine, (x) => fine[x], dir).map((g) => `<span class="cal-hit">和你有關：${g.ids.map((x) => link(x, name(x))).join('、')}${g.why ? `<span class="muted">（${esc(g.why)}）</span>` : ''}</span>`).join('');
  for (const e of macroEvents(days[0], intlTo)) cal.push({ d: e.date, t: e.t, note: e.note, intl: true, tw: e.scope === 'tw', hit: impactHTML(e.key, null) });
  await renderDone(lastDay, impactHTML);
  const earn = await loadUsEarnings();
  const bigIds = new Set(Object.keys(US_BIG));
  const big = earningsEvents(earn, days[0], intlTo, bigIds);
  if (big.length) cal.push(...Object.values(big.reduce((g, x) => ((g[x.date] ||= []).push(x), g), {})).map((xs) => ({ d: xs[0].date, t: `美股財報：${xs.map((x) => x.name).join('、')}`, note: '預估日期，來自 Nasdaq（Zacks），公司正式公告前可能變動', intl: true })));
  const intlNote = days[4] > MACRO_UNTIL ? '國際行事曆內建到 2027 年底，請更新插件。' : (!earn ? '美股財報日這次沒抓到，稍後重新整理。' : '');
  cal.sort((a, b) => (a.d < b.d ? -1 : 1));
  $('calendar').innerHTML = cal.length
    ? cal.map((c) => `<div${c.intl ? ' class="intl"' : ''}><span class="muted num">${md(c.d)}（${wd(c.d)}）</span><span>${c.intl ? `<span class="tag-intl">${c.tw ? '國內政策' : '國際'}</span>` : ''}${esc(c.t)}${c.note ? `<span class="muted small cal-note">${esc(c.note)}</span>` : ''}${c.hit || ''}</span></div>`).join('') + (intlNote ? `<div><span></span><span class="muted small">${esc(intlNote)}</span></div>` : '')
    : `<div><span class="muted num">${md(days[0])}–${md(days[4])}</span><span>自選股與關聯公司下週沒有已知的法說會、財報、除權息或營收公布。</span></div>`;

  // 摘要
  const sorted = rows.slice().sort((x, y) => y.w.pct - x.w.pct);
  const ups = rows.filter((r) => r.w.pct > 0).length, dns = rows.filter((r) => r.w.pct < 0).length, flat = rows.length - ups - dns;
  const s = [];
  if (idxWeek) s.unshift(`加權指數本週 ${sPct(idxWeek.pct)}，收 ${Math.round(idxWeek.close).toLocaleString('en-US')}。`);
  s.push(`自選股 ${rows.length} 檔，${ups} 漲 ${dns} 跌${flat ? ` ${flat} 平` : ''}。表現最好的是 ${sorted[0].name}（${sPct(sorted[0].w.pct)}）` + (rows.length > 1 ? `，最弱的是 ${sorted.at(-1).name}（${sPct(sorted.at(-1).w.pct)}）。` : '。'));
  const fBig = rows.slice().sort((x, y) => Math.abs(y.w.foreign) - Math.abs(x.w.foreign))[0];
  if (fBig && fBig.w.foreign) s.push(`外資本週對 ${fBig.name} ${fBig.w.foreign > 0 ? '買超' : '賣超'} ${fmtInt(Math.abs(fBig.w.foreign))} 張，是自選股中動作最大的一檔。`);
  if (topFact) s.push(`題材族群本週最強是 ${topFact.name}（${sPct(topFact.r, 1)}）` + (rotFact ? `；${rotFact.s.name} 排名上升 ${rotFact.up} 名，升到第 ${rotFact.rank}。` : '。'));
  if (changed.length) s.push(`自選股有 ${changed.length} 檔出現轉折，見上方。`);
  const checked = rows.filter((r) => prevPred[r.id]);
  if (checked.length) {
    const hit = checked.filter((r) => r.w.close >= prevPred[r.id].low && r.w.close <= prevPred[r.id].high).length;
    s.push(`上週預估的波動區間：${checked.length} 檔中有 ${hit} 檔本週收在區間內（理論上約 68%）。`);
  }
  $('summary').innerHTML = s.map((x) => `<li>${esc(x)}</li>`).join('');
  setStatus('資料日期 ' + md(lastDay));

  // 存檔：本週內容與下週預估區間，可在「週次」切換回看
  const preds = Object.fromEntries(rows.map((r) => [r.id, { close: r.w.close, low: r.w.low, high: r.w.high, date: r.w.last }]));
  const label = `${isoWeek(lastDay)}（${md(firstDay)}–${md(lastDay)}）`;
  await chrome.storage.local.set({ ['wk:' + thisKey]: { label, savedAt: Date.now(), html: $('report').innerHTML, preds }, ['wkPred:' + thisKey]: preds });
  await pruneArchive();
  await fillWeekSelect(thisKey);
}

// 下週大盤區塊；推估存起來，下週對答案
async function renderMarket(wa, thisKey, prevKey, bars = []) {
  if (!wa) { $('mktHead').innerHTML = '<p class="empty">加權指數資料暫時抓不到，稍後重新整理。</p>'; $('mktSigs').innerHTML = ''; return; }
  const n0 = (v) => Math.round(v).toLocaleString('en-US');
  const LEAN_TONE = { up: 'up', upLean: 'up', down: 'down', downLean: 'down', flat: '' };
  $('mktHead').innerHTML = `
    <div><span class="k">未來 5 個交易日（下週）80% 機率區間</span><span class="v num">${n0(wa.lo)}～${n0(wa.hi)}</span><span class="s num">${sPct((wa.lo / wa.close - 1) * 100, 1)}～${sPct((wa.hi / wa.close - 1) * 100, 1)}，目前 ${n0(wa.close)}（${md(wa.date)}）</span></div>
    <div><span class="k">一半機率在</span><span class="v num">${n0(wa.q25)}～${n0(wa.q75)}</span><span class="s">${wa.volPct != null ? `目前波動在過去一年的 ${wa.volPct}% 位置${wa.volPct >= 80 ? '，偏大' : wa.volPct <= 20 ? '，偏小' : ''}` : ''}</span></div>
    <div><span class="k">方向（綜合有參考價值的依據）</span><span class="v ${LEAN_TONE[wa.lean.key]}">${wa.lean.label}</span><span class="s">${wa.lean.vote ? `${Math.abs(wa.lean.vote)} 個夠準的依據同方向` : '夠準的依據沒有一致的方向'}</span></div>`;
  const J = { 1: ['偏多', 'up'], '-1': ['偏空', 'down'], 0: ['中性', ''] };
  $('mktSigs').innerHTML = wa.signals.map((x) => {
    const trusted = x.bt.n >= 15 && x.bt.rate >= 0.55;
    const acc = x.bt.n ? `${Math.round(x.bt.rate * 100)}%（${x.bt.n} 次）${trusted ? '' : x.bt.n < 15 ? '，次數太少' : '，參考價值低'}` : '還沒有足夠紀錄';
    return `<tr><td class="l"><b>${esc(x.label)}</b></td><td class="l">${esc(x.why)}</td><td class="${J[x.s][1]}">${J[x.s][0]}</td><td class="${trusted ? '' : 'muted'}">${acc}</td></tr>`;
  }).join('');
  // 對答案
  const rec = { date: wa.date, close: wa.close, lo: wa.lo, hi: wa.hi, lean: wa.lean };
  const all = await chrome.storage.local.get(null);
  const keys = Object.keys(all).filter((k) => k.startsWith('wkMkt:') && k !== 'wkMkt:' + thisKey).sort();
  const hist = keys.map((k) => all[k]);
  const checks = hist.map((h) => checkWeek(h, weekClose(bars, h.date)));
  const prev = all['wkMkt:' + prevKey];
  const last = prev ? checkWeek(prev, wa.close) : null;
  const t = tally(checks);
  $('mktCheck').innerHTML = last
    ? `上週推估：區間 ${n0(prev.lo)}～${n0(prev.hi)}、方向「${esc(prev.lean?.label || '–')}」；實際到 ${md(wa.date)} ${sPct(last.ret * 100, 1)}，<b>${last.inRange ? '落在區間內' : '超出區間'}</b>${last.right == null ? '' : `，方向<b class="${last.right ? 'up' : 'down'}">${last.right ? '猜對' : '猜錯'}</b>`}。累積 ${t.weeks} 週：區間命中 ${t.inRange} 週（理論上約 80%）${t.dirN ? `，有方向的 ${t.dirN} 週猜對 ${t.dirHit} 週` : ''}。`
    : keys.length ? `上週沒有留下推估，這次先記下，下週再對。${t.weeks ? `之前 ${t.weeks} 週有 ${t.inRange} 週落在區間內。` : ''}` : '這是第一次記下推估，下週打開週報會先對答案。';
  await chrome.storage.local.set({ ['wkMkt:' + thisKey]: rec });
}

async function pruneArchive() {
  const allKeys = await localKeys();
  const keys = allKeys.filter((k) => k.startsWith('wk:')).sort();
  const old = keys.slice(0, Math.max(0, keys.length - 26));
  const oldPred = allKeys.filter((k) => k.startsWith('wkPred:')).sort().slice(0, -27);
  const oldMkt = allKeys.filter((k) => k.startsWith('wkMkt:')).sort().slice(0, -104);
  if (old.length || oldPred.length || oldMkt.length) await chrome.storage.local.remove([...old, ...oldPred, ...oldMkt]);
}

async function fillWeekSelect(current) {
  const weeks = (await localKeys()).filter((k) => k.startsWith('wk:')).sort().reverse();
  const all = await chrome.storage.local.get(weeks);
  $('wkSel').innerHTML = weeks.map((k) => `<option value="${esc(k)}"${k === 'wk:' + current ? ' selected' : ''}>${esc(all[k].label)}${k === 'wk:' + current ? '（最新）' : ''}</option>`).join('');
  $('wkSel').onchange = async () => {
    const k = $('wkSel').value;
    const isCurrent = k === 'wk:' + current;
    $('report').hidden = !isCurrent;
    $('archive').hidden = isCurrent;
    if (!isCurrent) {
      const { [k]: rec } = await chrome.storage.local.get(k);
      $('archive').innerHTML = `<p class="note">這是 ${esc(rec.label)} 的存檔，內容停在當週，不會再更新。</p>` + rec.html;
      setStatus('存檔：' + rec.label);
    } else setStatus('最新一週');
  };
}

init();
