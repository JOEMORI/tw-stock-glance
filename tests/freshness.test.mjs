import test from 'node:test';
import assert from 'node:assert/strict';
import { gapDays, marketNotice, pipelineNotice } from '../lib/freshness.js';
const closed = (d) => ({ '2026-12-25': '行憲紀念日' })[d] || null;
const exp = (d) => Date.parse(d + 'T07:00:00Z');
test('分清楚公告的休市與沒抓到的日子，週末不算', () => {
  assert.deepEqual(gapDays('2026-12-24', exp('2026-12-29'), closed), { closed: [{ d: '2026-12-25', n: '行憲紀念日' }], missing: ['2026-12-28', '2026-12-29'] });
});
test('連續缺兩天以上才在首頁提醒，而且不說成颱風休市', () => {
  assert.equal(marketNotice('2026-12-21', exp('2026-12-22'), closed).level, '');
  assert.match(marketNotice('2026-12-21', exp('2026-12-22'), closed).status, /還沒有 12\/22 的資料/);
  const n = marketNotice('2026-12-15', exp('2026-12-22'), closed);
  assert.equal(n.level, 'warn'); assert.match(n.text, /12\/16 到 12\/22/); assert.match(n.text, /斷線/); assert.doesNotMatch(n.text, /颱風/);
  assert.deepEqual(marketNotice('2026-12-24', exp('2026-12-25'), closed), { status: '12/25 行憲紀念日休市', level: '', text: '' });
});
test('每晚整理的資料：落後 2 個交易日才提醒；時間換成台灣日期；讀不到不亂報', () => {
  assert.equal(pipelineNotice('2026-12-20T22:00:00Z', exp('2026-12-22'), closed).level, ''); // 台灣 12/21
  const n = pipelineNotice('2026-12-16T21:58:21Z', exp('2026-12-22'), closed); // 台灣 12/17
  assert.equal(n.behind, 3); assert.match(n.text, /停在 12\/17/);
  assert.equal(pipelineNotice(null, exp('2026-12-22'), closed).level, '');
});
