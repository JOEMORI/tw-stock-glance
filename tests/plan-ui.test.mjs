// 個股頁的價位表與隔日計畫：買點、停損、目標只能有一組，風險報酬只出現一次
import test from 'node:test';
import assert from 'node:assert/strict';
import { priceCheck, entryCheck } from '../lib/entry.js';
import { makePlan } from '../lib/nextday.js';
import { sma } from '../lib/indicators.js';
import { roundTick } from '../lib/twrules.js';
import { PLAN_FORM, PLAN_SETTINGS, isDefault, formSpec, priceRows, priceTableHTML, planSize, planHTML, planWarnings } from '../lib/plan-ui.js';
const day = (i) => new Date(Date.UTC(2025, 0, 1) + i * 864e5).toISOString().slice(0, 10);
const mk = (f, n) => { let s = 7; const u = () => (s = (s * 16807) % 2147483647) / 2147483647; return Array.from({ length: n }, (_, i) => { const c = roundTick(f(i)), o = Math.round(c * (1 + (u() - 0.5) * 0.01) * 10) / 10; return { time: day(i), open: o, high: Math.round(Math.max(o, c) * 1.008 * 10) / 10, low: Math.round(Math.min(o, c) * 0.992 * 10) / 10, close: c, volume: 1000 }; }); };
const pull = (i) => (i < 100 ? 90 + i * 0.3 : i < 140 ? 120 + 2 * Math.sin(i / 3) : i < 175 ? 120 + (i - 140) * 0.45 : 135.75 - (i - 175) * 0.6);
const strip = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const build = (bars, form = PLAN_FORM) => {
  const check = priceCheck(bars), plan = makePlan(bars, formSpec(form, { check })), close = bars.at(-1).close, risk = { half: 0.05, bad: 0.15, p10: 0.3, pStop: 0.6 };
  return { check, plan, close, risk, rows: priceRows({ close, lv: check.lv, ma: sma(bars, 20).at(-1).value, check, plan, risk }) };
};

for (const n of [180, 185, 190, 195, 200]) test(`第 ${n} 天：價位表和計畫用同一組數字，由高到低`, () => {
  const bars = mk(pull, n), { plan, check, rows, close, risk } = build(bars);
  assert.ok(plan.ok, (plan.errors || []).join()); assert.equal(plan.entry, check.entry); assert.equal(plan.stop, check.stop); assert.equal(plan.target, check.target);
  const at = (l) => rows.find((r) => r.label.split('・').includes(l))?.p;
  assert.ok(Math.abs(at('買點') - plan.entry) < 0.05); assert.equal(at('停損'), plan.stop); assert.equal(at('目標'), plan.target);
  assert.ok(rows.every((r, i) => !i || rows[i - 1].p > r.p), '由高到低');
  const e = entryCheck(bars, {}), all = strip(e.items.map((x) => x.value + ' ' + x.why).join(' ') + e.why + priceTableHTML(rows, close) + planHTML(plan, { ps: PLAN_SETTINGS, risk }));
  assert.equal((all.match(/\d+(\.\d)? 倍(?! ?以上)/g) || []).filter((x) => !/^2 倍/.test(x) || plan.targetR === 2).length, 1, '風險報酬只寫一次：' + all);
});
test('同一個價位合成一列；自己調整後價位表跟著變，並標明是自己設的', () => {
  const bars = mk(pull, 200), a = build(bars), f = { ...PLAN_FORM, entry: 'open', stop: 'pct', stopVal: '4', targetR: '3' }, b = build(bars, f);
  assert.ok(isDefault(PLAN_FORM) && !isDefault(f)); assert.notEqual(a.plan.stop, b.plan.stop);
  const now = b.rows.find((r) => r.label.includes('今日收盤')); assert.match(now.label, /買點/); assert.match(now.k, /now buy/);
  assert.match(b.rows.find((r) => r.label.includes('停損')).text, /你設的停損/); assert.match(b.rows.find((r) => r.label.includes('目標')).text, /3 倍/);
});
test('漲跌幅四捨五入一致：2,000 到 1,925 兩邊都寫 −3.8%', () => {
  const p = { ok: true, entry: 2000, refClose: 2000, entryMode: 'breakout', entrySpec: 'check', stop: 1925, target: 2580, targetR: 7.7, holdDays: 20, riskPct: 3.75, warnings: [], limits: { up: 2200, down: 1800 } };
  const rows = priceRows({ close: 2000, check: { target: 2580, stop: 1925, targetHow: 'hi60', sup: 1960, nearSup: true }, plan: p });
  assert.match(strip(priceTableHTML(rows, 2000)), /1,925 停損 −3\.8%/); assert.match(strip(planHTML(p, { ps: PLAN_SETTINGS })), /到停損 −3\.8%/);
  assert.match(planHTML(p, { ps: PLAN_SETTINGS }), /超過單筆上限/); // 一張就超過上限：寫原因，不寫賺賠
  const s = planSize(p, { ...PLAN_SETTINGS, lotMode: 'odd' }); assert.ok(s.shares > 0 && s.lossAtStop <= 5000 && s.lossAtStop > 4000 && s.win > 0); // 用滿單筆上限，不再因為大盤打折
});
test('提醒：停損比平常一天的跌幅還近、常跳空；價位不合理時直接說原因', () => {
  const p = { warnings: [], stop: 98, refClose: 100 };
  assert.equal(planWarnings(p, { base: { day1: [0.96, 1.04] }, gap: { f3: 0.2 } }).length, 2); assert.equal(planWarnings(p, { base: { day1: [0.985, 1.02] }, gap: { f3: 0.02 } }).length, 0);
  const bad = makePlan(mk(pull, 200), formSpec({ ...PLAN_FORM, entry: 'price', entryPrice: '' }, { check: priceCheck(mk(pull, 200)) }));
  assert.match(planHTML(bad, { ps: PLAN_SETTINGS }), /請輸入買價/);
});
