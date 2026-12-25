// 2.0 資料層的離線測試：node tests/data.test.mjs
// fixture 是 2026-11-17、11-18 從 Yahoo、證交所、櫃買中心存下的真實回應（只留幾檔股票）。
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installChrome } from '../scripts/chrome-shim.mjs';

const store = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tsg-')), 'store.json');
installChrome(store);
const fx = (f) => JSON.parse(fs.readFileSync(new URL('./fixtures/' + f, import.meta.url), 'utf8'));

const { parseChart, yahooSymbol, yahooDivs } = await import('../lib/yahoo.js');
const { parse, seriesOf } = await import('../lib/archive.js');
const { buildInfo, parseRevenue, parseSuspension, parseFinancials, INDUSTRY } = await import('../lib/exchange.js');

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e.stack || e.message).split('\n').slice(0, 3).join('\n       ')); }
}

console.log('Yahoo 日 K');
await test('台積電兩年日 K：日期、開高低收、成交股數、除息', () => {
  const r = parseChart(fx('yahoo_2330.json'), Date.UTC(2026, 10, 18, 12));
  assert.ok(r.rows.length > 450);
  const d = Object.fromEntries(r.rows.map((x) => [x[0], x]));
  // 和證交所 11/17 的收盤（2,170）一致
  assert.deepEqual(d['2026-11-17'].slice(1, 5), [2195, 2270, 2155, 2170]);
  assert.ok(d['2026-11-17'][5] > 1e7);
  assert.ok(r.rows.every((x, i) => i === 0 || x[0] > r.rows[i - 1][0]), '日期要遞增且不重複');
  assert.ok(r.divs.some((x) => x.date === '2026-09-16' && Math.abs(x.cash - 7) < 0.01));
  assert.deepEqual(yahooDivs(r.divs).at(-1), { cashDate: r.divs.at(-1).date, cash: r.divs.at(-1).cash, stockDate: '', stock: 0 });
});
await test('盤中最後一根（還沒收盤）會去掉', () => {
  const j = fx('yahoo_2330.json');
  const tp = j.chart.result[0].meta.currentTradingPeriod.regular;
  const during = parseChart(j, (tp.start + 3600) * 1000);
  const after = parseChart(j, (tp.end + 3600) * 1000);
  assert.equal(after.rows.length - during.rows.length, 1);
});
await test('查無代號會丟出錯誤', () => {
  assert.throws(() => parseChart({ chart: { result: null, error: { description: 'No data found, symbol may be delisted' } } }), /No data/);
});
await test('代號對照', () => {
  assert.equal(yahooSymbol('tw', '2330', 'twse'), '2330.TW');
  assert.equal(yahooSymbol('tw', '6488', 'tpex'), '6488.TWO');
  assert.equal(yahooSymbol('tw', 'TAIEX'), '^TWII');
  assert.equal(yahooSymbol('fx', 'USD'), 'TWD=X');
  assert.equal(yahooSymbol('fx', 'JPY'), 'JPYTWD=X');
  assert.equal(yahooSymbol('us', 'NVDA'), 'NVDA');
  assert.equal(yahooSymbol('gold', 'GOLD'), 'GC=F');
});

console.log('全市場籌碼存檔');
const D = '2026-11-17';
await test('三大法人：上市 T86、上櫃（張）', () => {
  const tw = parse.twI(fx('twse_t86.json'), D);
  // 台積電 外資 −14,606,092 股、投信 +2,275,372、自營商 +6,825,426
  assert.deepEqual(tw['2330'], [-14606, 2275, 6825]);
  const otc = parse.otcI(fx('tpex_inst.json'), D);
  assert.deepEqual(otc['6488'], [2464, -1684, 175]);
  assert.equal(parse.twI(fx('twse_t86.json'), '2026-11-18'), null, '日期不符要回傳 null');
});
await test('融資融券：餘額、限額、資券互抵', () => {
  const tw = parse.twM(fx('twse_margn.json'), D);
  assert.deepEqual(tw['1101'], [31774, 156, 1880795, 5]);
  const otc = parse.otcM(fx('tpex_margin.json'), D);
  assert.ok(otc['6488'] && otc['6488'][0] > 0 && otc['6488'][2] > 0);
});
await test('本益比、殖利率、股價淨值比', () => {
  assert.deepEqual(parse.twV(fx('twse_bwibbu.json'), D)['2330'], [22.09, 1.01, 8.04]);
  const o = parse.otcV(fx('tpex_pe.json'), D);
  assert.ok(o['6488'] || o['8299'] || o['1240']);
});
await test('借券賣出餘額與外資持股比例', () => {
  assert.equal(parse.twS(fx('twse_twt93u.json'), D)['2330'], 24116);
  assert.ok(Object.keys(parse.otcS(fx('tpex_sbl.json'), D)).length > 0);
  const q = parse.twQ(fx('twse_qfiis.json'), D)['2330'];
  assert.ok(q[0] > 60 && q[0] < 80 && q[1] > 2.5e7);
  const oq = parse.otcQ(fx('tpex_qfii.json'), D);
  assert.ok(Object.values(oq).every((x) => x[0] >= 0 && x[0] <= 100));
});
await test('單一股票序列：各種資料各自取有的日子', () => {
  const days = [
    { date: '2026-11-14', i: { 2330: [1, 2, 3] }, m: { 2330: [10, 1, 100, 0] } },
    { date: D, i: parse.twI(fx('twse_t86.json'), D), v: parse.twV(fx('twse_bwibbu.json'), D), s: parse.twS(fx('twse_twt93u.json'), D), q: parse.twQ(fx('twse_qfiis.json'), D) },
  ];
  const s = seriesOf(days, '2330');
  assert.equal(s.inst.length, 2);
  assert.equal(s.margin.length, 1);
  assert.equal(s.per[0].PER, 22.09);
  assert.equal(s.sbl[0].bal, 24116);
  assert.ok(s.hold[0].issued > 0);
});

console.log('交易所開放資料');
await test('股票清單：上市、上櫃、ETF 與產業名稱', () => {
  const mi = fx('twse_mi_index.json').tables.find((t) => t.fields?.[0] === '證券代號').data.map((r) => [r[0], r[1]]);
  const otc = fx('tpex_otc.json').tables[0].data.map((r) => [r[0], r[1]]);
  const info = buildInfo({ twCo: fx('open_info_l.json'), otcCo: fx('open_info_o.json'), twAll: mi, otcAll: otc });
  assert.deepEqual(info['1101'], { name: '台泥', industries: ['水泥工業'], type: 'twse', date: '' });
  assert.equal(info['6488'].type, 'tpex');
  assert.deepEqual(info['6488'].industries, ['半導體業']);
  assert.deepEqual(info['0050'].industries, ['ETF']);
  assert.equal(INDUSTRY['24'], '半導體業');
});
await test('月營收：民國年月換算、單位千元換成元', () => {
  const [r, ...more] = parseRevenue(fx('open_rev_l.json'));
  assert.equal(more.length, 0);
  assert.equal(r.ym, '2026-10');
  assert.deepEqual(r.map['1101'], [16357176000, 14321556000, 13882248000, 129405701000, 123320545000]);
  assert.equal(parseRevenue(fx('open_rev_o.json'))[0].ym, '2026-10');
});
await test('停券預告', () => {
  const s = parseSuspension(fx('open_bfi84u.json'));
  assert.ok(s.length > 0);
  assert.match(s[0].date, /^\d{4}-\d\d-\d\d$/);
  assert.ok(s[0].end >= s[0].date);
});
await test('季財報：累計數字（千元）', () => {
  const [p] = parseFinancials([{ 年度: '115', 季別: '3', 公司代號: '2330', 營業收入: '3898726974.00', '營業毛利（毛損）淨額': '2603984766.00', '營業利益（損失）': '2302013957.00', '基本每股盈餘（元）': '78.75' }]);
  assert.equal(p.key, '2026Q3');
  assert.deepEqual(p.map['2330'], [3898726974000, 2603984766000, 2302013957000, 78.75]);
});

await test('季財報：櫃買的英文欄位也讀得到', () => {
  const [p] = parseFinancials([{ Year: '115', Season: '3', SecuritiesCompanyCode: '6147', 營業收入: '19968972.00', '營業毛利（毛損）': '5716290.00', '營業利益（損失）': '3723539.00', '基本每股盈餘（元）': '4.33' }]);
  assert.deepEqual(p.map['6147'], [19968972000, 5716290000, 3723539000, 4.33]);
});
await test('新聞：Google 時間錯置的舊聞濾掉', async () => {
  const { staleTitle } = await import('../lib/gnews.js');
  const now = new Date('2026-11-19T05:00:00Z');
  assert.ok(staleTitle('頎邦前2月營收達37.21億元年增12.18%', now));
  assert.ok(staleTitle('台股3/18大漲494點', now));
  assert.ok(staleTitle('11/5 外資大買', now));
  for (const t of ['營收成長帶動買盤！頎邦(6147)盤中亮燈漲停！', '頎邦10月營收年增5%', '11/18台股收盤', '12/30除息', '殖利率5/8%']) assert.ok(!staleTitle(t, now), t);
  assert.ok(!staleTitle('12/30 台股封關', new Date('2027-01-05T05:00:00Z')));
  assert.ok(staleTitle('12/10 外資', new Date('2027-01-05T05:00:00Z')));
});

console.log('組合成個股資料（模擬網路，不碰 FinMind）');
await test('新增自選股：不需要 FinMind，股價、法人、本益比、營收都有', async () => {
  const calls = [];
  globalThis.fetch = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.includes('finmindtrade')) throw new Error('不應該呼叫 FinMind');
    if (u.includes('finance.yahoo.com')) return new Response(JSON.stringify(fx('yahoo_2330.json')));
    return new Response('{}', { status: 404 });
  };
  const exch = await import('../lib/exchange.js');
  const [rv] = parseRevenue(fx('open_rev_l.json'));
  rv.map['2330'] = [3e11, 2.9e11, 2.5e11];
  await chrome.storage.local.set({ ['rev:' + rv.ym]: rv.map, ['arc:' + D]: { date: D, i: parse.twI(fx('twse_t86.json'), D), v: parse.twV(fx('twse_bwibbu.json'), D), ok: {} }, arcVer: 1,
    stockinfo: { fetchedAt: Date.now(), src: 'ex', map: { 2330: { name: '台積電', type: 'twse', industries: ['半導體業'] } } } });
  const { loadStock, getCachedStock } = await import('../lib/api.js');
  const d = await loadStock('2330');
  assert.ok(d.price.length > 450);
  assert.equal(d.per.PER, 22.09);
  assert.ok(d.inst.some((r) => r.date === D && r.name === 'Foreign_Investor' && r.buy === -14606000));
  assert.deepEqual(d.revenue.map((r) => `${r.y}-${r.m}`), ['2025-10', '2026-9', '2026-10']);
  // 今年累計：交易所公布的數字（測試資料沒有，2330 改成只有前三個值時為 null）
  assert.equal(d.revYtd, null);
  assert.ok(!calls.some((u) => u.includes('finmindtrade')));
  const { analyze } = await import('../lib/indicators.js');
  const a = analyze(d);
  assert.ok(!a.empty && a.last.close > 0);
  assert.ok((await getCachedStock('2330')).price.length === d.price.length);
  void exch;
});

await test('從 1.x 升級：舊快取的營收、本益比歷史保留下來', async () => {
  globalThis.fetch = async (url) => { if (String(url).includes('finance.yahoo.com')) throw new Error('Yahoo 連不上'); return new Response('{}', { status: 404 }); };
  const v1 = { id: '1101', fetchedAt: 1, price: [['2026-11-14', 26, 27, 26, 26.5, 5e6], ['2026-11-17', 26.5, 27, 26.4, 26.55, 6e6]],
    inst: [{ date: '2026-11-14', name: 'Foreign_Investor', buy: 3e6, sell: 1e6 }], margin: [{ date: '2026-11-14', fin: 31000, short: 150 }],
    revenue: Array.from({ length: 24 }, (_, i) => ({ y: 2024 + Math.floor((i + 10) / 12), m: ((i + 10) % 12) + 1, revenue: 1e10 + i })), perHist: [['2024-01-02', 20, 1.1]], div: [] };
  await chrome.storage.local.set({ 'stock:1101': v1 });
  const { loadStock } = await import('../lib/api.js');
  const d = await loadStock('1101');
  assert.equal(d.price.length, 2, 'Yahoo 連不上時沿用舊的價格');
  assert.ok(d.revenue.length >= 24, '兩年營收要保留');
  assert.ok(d.perHist.some((r) => r[0] === '2024-01-02'));
  assert.ok(d.inst.some((r) => r.date === '2026-11-14' && r.name === 'Foreign_Investor' && r.buy === 2000000));
  assert.ok(d.error);
});

console.log('年度累計 EPS');
await test('單季加總成年度，和去年同季數比較；交易所累計較新時以交易所為準', async () => {
  const { epsYears } = await import('../lib/indicators.js');
  const qd = { 1: '03-31', 2: '06-30', 3: '09-30', 4: '12-31' };
  const q = [[2025, 1, 10], [2025, 2, 11], [2025, 3, 12], [2025, 4, 13], [2026, 1, 15], [2026, 2, 16]].map(([y, s, eps]) => ({ date: `${y}-${qd[s]}`, eps }));
  let r = epsYears(q);
  assert.equal(r.years[0].year, 2026);
  assert.equal(r.years[0].upTo, 2);
  assert.equal(r.years[0].eps, 31);
  assert.equal(r.years[0].ly, 21);
  assert.equal(r.years[1].full, true);
  assert.equal(r.years[1].eps, 46);
  assert.equal(r.ttm, 56);
  r = epsYears(q, { year: 2026, season: 3, eps: 50 });
  assert.equal(r.years[0].upTo, 3);
  assert.equal(r.years[0].eps, 50);
  assert.equal(r.years[0].ly, 33);
  // 缺一季：不算近四季
  assert.equal(epsYears(q.filter((x) => x.date !== '2025-12-31')).ttm, null);
});

console.log(`\n${passed} 通過，${failed} 失敗`);
process.exit(failed ? 1 : 0);
