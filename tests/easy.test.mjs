// 大字版的句子與唸法
import test from 'node:test';
import assert from 'node:assert/strict';
import { easyLines, easySummary, speech, spoken } from '../lib/easy.js';
const base = { name: '甲', close: 100, pct: 2.5, date: '2026-12-16', today: '2026-12-16' };
test('沒有警訊的股票只講漲跌和原因', () => {
  const l = easyLines({ ...base, parts: { r: 2.5, cat: '海運', why: { k: 'peer' } } });
  assert.deepEqual(l, { price: '今天收 100 元，漲 2.5%。', why: '主要是「海運」這一類一起漲。', alerts: [], notes: [], odds: '' });
  assert.equal(easyLines({ ...base, date: '2026-12-15' }).price, '12 月 15 日收 100 元，漲 2.5%。'); assert.equal(easyLines({ ...base, close: null }).price, '今天沒有行情。');
});
test('要注意的事：停損、提醒價、走勢最弱、營收、本業、新低、處置', () => {
  const l = easyLines({ ...base, close: 88.5, pct: -4, stop: 90, alert: { below: 95 }, rs: 8, revDown: 3, opLoss: true, low60: true, warn: { end: '2026-12-30' } });
  assert.equal(l.alerts.length, 7); assert.match(l.alerts.join(''), /跌破你設的停損 90 元/); assert.match(l.alerts.join(''), /最弱的一成/); assert.match(l.alerts.join(''), /連續 3 個月/);
  assert.equal(easyLines({ ...base, rs: 11, revDown: 1, alert: { above: 120 } }).alerts.length, 0);
});
test('接下來的事與勝算用白話寫', () => {
  const l = easyLines({ ...base, high60: true, odds: { up: 0.31, dn: 0.03 }, events: [{ date: '2027-01-10', t: '上月營收公布期限' }, { date: '2027-01-15', t: '除息', note: '現金股利 2.50 元（交易所預告）' }, { date: '2027-01-20', t: '法說會 14:00' }] });
  assert.deepEqual(l.notes, ['股價創了三個月來的新高。', '1 月 10 日前會公布上個月的營收。', '1 月 15 日除息，每股配 2.5 元。', '1 月 20 日開法說會。']); assert.match(l.odds, /大約有 3 檔漲過兩成、不到 1 檔跌過兩成/);
});
test('最上面的總結', () => {
  const rows = [{ name: '甲', pct: 1, lines: { alerts: ['x'] } }, { name: '乙', pct: -1, lines: { alerts: [] } }, { name: '丙', pct: 0, lines: { alerts: [] } }];
  assert.deepEqual(easySummary({ index: { pct: -0.53 }, rows, date: '2026-12-16', today: '2026-12-16' }), ['今天大盤跌 0.5%。', '你的 3 檔裡，漲 1 檔、跌 1 檔、沒動 1 檔。', '要注意的有 1 檔：甲。']);
  assert.deepEqual(easySummary({ rows: [], date: '2026-12-16', today: '2026-12-16' }), ['還沒有自選股。']);
});
test('唸的時候：千分位拿掉、百分比改說法、名稱去掉 -KY', () => {
  assert.equal(spoken('收 2,020 元，漲 1.0%。'), '收 2020 元，漲百分之1。'); assert.equal(spoken('1,234,567 元'), '1234567 元');
  assert.deepEqual(speech({ name: '世芯-KY', lines: easyLines(base) }), ['世芯', '今天收 100 元，漲百分之2.5。']);
});
