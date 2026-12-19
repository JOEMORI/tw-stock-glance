import test from 'node:test';
import assert from 'node:assert/strict';
import { rankStocks } from '../lib/stock-suggest.js';
const L = [['2330','台積電'],['3406','玉晶光'],['2884','玉山金'],['2454','聯發科'],['2303','聯電'],['1101','台泥'],['2308','台達電'],['0050','元大台灣50'],['00878','國泰永續高股息']].map(([code,name])=>({code,name}));
const codes = (q) => rankStocks(L, q).map((x) => x.code);
test('打一個字就有候選：開頭符合排前面', () => {
  assert.deepEqual(codes('玉').slice(0, 2).sort(), ['2884', '3406']);
  assert.equal(codes('聯')[0], '2303');
});
test('記錯一個字也找得到，並標成相近', () => {
  assert.equal(codes('玉金光')[0], '3406');
  assert.equal(rankStocks(L, '玉金光')[0].near, true);
  assert.equal(codes('連發科')[0], '2454');
  assert.equal(codes('臺積電')[0], '2330');
});
test('代號照開頭比對，四碼差一碼也列', () => {
  assert.equal(codes('23')[0], '2303');
  assert.equal(codes('2331')[0], '2330');
  assert.equal(codes('0087')[0], '00878');
  assert.equal(codes('2330 台積電')[0], '2330');
});
test('差太多就不列', () => { assert.deepEqual(codes('鴻海精密'), []); });
