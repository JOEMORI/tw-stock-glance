// 5.3.1：產業關係頁的關係圖、右邊的說明、自選股位置、網址
import test from 'node:test';
import assert from 'node:assert/strict';
import { AT, netHTML, relHTML, mineHTML, mineCount, parseMapHash, shortName } from '../lib/group-net.js';
import { MAPS, LINKS } from '../lib/group-map.js';
import { LINK_CHECK, linkShort } from '../lib/link-check.js';
import { mapHref, mapHTML } from '../lib/group-ui.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'), opt = { esc, sPct: (v) => `${v}%`, tone: (v) => (v > 0 ? 'up' : 'down'), calc: () => ({ ex5: 1.5 }) };
test('每個族群都有位置，不重疊；沒有兩個族群的簡稱一樣', () => {
  assert.deepEqual(Object.keys(AT).sort(), MAPS.map((m) => m.name).sort());
  assert.equal(new Set(Object.values(AT).map(String)).size, MAPS.length);
  assert.equal(new Set(MAPS.map((m) => shortName(m.name))).size, MAPS.length);
});
test('線不穿過別的族群的框', () => {
  const W = 61, H = 23, c = (n) => [AT[n][0] * 162 + W + 4, AT[n][1] * 96 + H + 4];
  const svg = netHTML('散熱', opt), ds = [...svg.matchAll(/class="gnet-l[^"]*" d="M([\d.-]+) ([\d.-]+)(?:L([\d.-]+) ([\d.-]+)|Q([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+))"/g)];
  assert.equal(ds.length, LINKS.length);
  for (const d of ds) {
    const p = [+d[1], +d[2]], q = d[3] ? [+d[3], +d[4]] : [+d[7], +d[8]], m = d[3] ? [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] : [+d[5], +d[6]];
    for (let t = 0.02; t < 0.99; t += 0.02) {
      const at = [0, 1].map((k) => (1 - t) ** 2 * p[k] + 2 * t * (1 - t) * m[k] + t ** 2 * q[k]);
      for (const n of Object.keys(AT)) assert.ok(!(Math.abs(at[0] - c(n)[0]) < W && Math.abs(at[1] - c(n)[1]) < H), `${d[0]} 穿過 ${n}`);
    }
  }
});
test('每個族群都畫得出來：進出的線數對、可用鍵盤、沒有行情也能畫', () => {
  for (const m of MAPS) {
    const h = netHTML(m.name, opt), into = LINKS.filter((l) => l[1] === m.name).length, out = LINKS.filter((l) => l[0] === m.name).length;
    assert.equal((h.match(/gnet-l in"/g) || []).length, into, m.name); assert.equal((h.match(/gnet-l out"/g) || []).length, out, m.name);
    assert.equal(h.match(/aria-pressed="true"/g).length, 1); assert.equal(h.match(/tabindex="0"/g).length, MAPS.length);
    const r = relHTML(m.name, opt);
    assert.equal((r.match(/data-map=/g) || []).length, into + out); assert.doesNotMatch(h + r + netHTML(m.name, { esc }) + relHTML(m.name, { esc }), /undefined|null|NaN/);
  }
  assert.match(relHTML('資安', opt), /沒有直接的上下游關係/);
});
test('一句話的證據只在七年資料看得到時寫，和檢查結果一致', () => {
  for (const [a, b] of LINKS) { const x = LINK_CHECK.links[`${a}>${b}`], s = linkShort(a, b); assert.equal(/營收/.test(s), ['lead', 'hint'].includes(x.rev)); assert.equal(/股價/.test(s), ['lead', 'hint'].includes(x.v)); }
  assert.equal(linkShort('資安', '散熱'), '');
  assert.match(mapHTML(MAPS[0], { ...opt, link: (i) => i, mine: new Set(), calc: null }), /七年資料檢查的結果[\s\S]*→/);
});
test('自選股：照自選股的順序，寫出在哪個產業的上中下游；每個族群算有幾檔', () => {
  const h = mineHTML(['1216', '6805', '7861'], { esc, nameOf: (i) => ({ 1216: '統一', 6805: '<富世達', 7861: '新股' }[i]), focus: '6805', tag: (i) => ({ 1216: '食品・上、中游', 6805: '散熱・上游' }[i]) });
  assert.ok(h.indexOf('統一') < h.indexOf('&lt;富世達')); assert.match(h, /統一 <span>食品・上、中游/); assert.match(h, /新股 <span>剛掛牌/); assert.match(h, /gnet-chip on" data-find="6805"/);
  assert.deepEqual(mineCount(['6805', '2330', '1216']), { 散熱: 1, 手機零組件: 1, 晶圓代工: 1 });
  assert.match(netHTML('散熱', { ...opt, mine: { 散熱: 2 } }), /有 2 檔自選股/);
});
test('網址：族群名可以帶股票代號，壞掉的不會出錯', () => {
  for (const m of MAPS) for (const id of ['', '6805']) assert.deepEqual(parseMapHash(mapHref(m.name, id).split('#map=')[1]), { name: m.name, id });
  assert.deepEqual(parseMapHash(undefined), { name: '', id: '' }); assert.deepEqual(parseMapHash('%E0%A4%A'), { name: '', id: '' });
});
