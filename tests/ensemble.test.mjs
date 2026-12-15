import assert from 'node:assert/strict';
import { calibrateProbability, ensembleForecast } from '../lib/ensemble.js';

const good = (skill = 0.08, p = 0.75) => ({
  n: 50, sessions: 35, independentSessions: 10, skill, ok: true,
  buckets: [null, null, { n: 12, p, y: 0.75 }],
});
assert.ok(calibrateProbability(0.8, { buckets: [null, null, { n: 10, y: 0.8 }] }) < 0.8);
assert.equal(calibrateProbability(0.9, { buckets: [] }), null);

const forecast = ensembleForecast({ analog: { pUp: 0.8 }, kronos: { pUp: 0.7 }, base: { pUp: 0.99 }, factor: { score: 99 } }, {
  analog: good(0.10, 0.8), kronos: good(0.05, 0.7),
});
assert.equal(forecast.status, 'consensus');
assert.equal(forecast.direction, 'up');
assert.deepEqual(forecast.sources.map((x) => x.name), ['analog', 'kronos']);

const single = ensembleForecast({ analog: { pUp: 0.8 }, kronos: { pUp: 0.2 } }, {
  analog: good(), kronos: { ...good(), ok: false },
});
assert.equal(single.status, 'single');
assert.equal(single.sources.length, 1);
assert.ok(single.excluded.some((x) => x.name === 'kronos'));

const rejected = ensembleForecast({ analog: { pUp: 0.8 } }, {
  analog: { n: 50, sessions: 35, independentSessions: 10, skill: -0.1, ok: false },
});
assert.equal(rejected.status, 'uncalibrated');
assert.equal(rejected.pUp, null);
console.log('多模型資格、機率校準與綜合方向：9 項通過');
