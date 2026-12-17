import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QUALITY_TIERS, effectiveTiers, p95, frameSampleGate, qualityMode, createQualityController,
} from '../quality_auto.js';

// load(tier) がフレーム時間(ms)を返す。時刻は ms の累積。
function run(c, load, seconds, from = 0) {
  let now = from;
  while (now < from + seconds * 1000) {
    const ms = load(c.tier);
    now += ms;
    c.sample(ms, now);
  }
  return now;
}
const path = c => c.switches.map(s => s.to);
const gaps = c => c.switches.slice(1).map((s, i) => s.t - c.switches[i].t);

test('軽い端末は段階0のまま', () => {
  const c = createQualityController({ dpr: 2 });
  run(c, () => 16.7, 60);
  assert.equal(c.tier, 0);
  assert.deepEqual(c.switches, []);
});

test('1段下げて足りれば、そこで止まる', () => {
  const c = createQualityController({ dpr: 2 });
  run(c, t => (t === 0 ? 40 : 20), 60);
  assert.deepEqual(path(c), [1]);
  assert.ok(c.switches[0].t <= 2100);
});

test('低 fps でも窓が成立して最下段まで下がる', () => {
  for (const [ms, sec] of [[600, 25], [100, 12]]) {
    const c = createQualityController({ dpr: 2 });
    run(c, () => ms, sec);
    assert.deepEqual(path(c).slice(0, 3), [1, 2, 3], `${ms}ms`);
  }
});

test('交互の負荷では間隔の下限を守り、上げの待ちが倍になる', () => {
  const c = createQualityController({ dpr: 2 });
  run(c, t => (t === 0 ? 40 : 15), 120);
  assert.ok(gaps(c).every(g => g >= 2000), String(gaps(c)));
  assert.ok(c.switches.length <= 8, String(c.switches.length));
  const downs = c.switches.filter(s => s.reason === 'down');
  const waits = c.switches.filter(s => s.reason === 'up')
    .map(u => (u.t - downs.filter(d => d.t < u.t).at(-1).t) / 1000);
  assert.deepEqual(waits.map(w => Math.round(w / 8) * 8), [8, 16, 32]);
});

test('2段目で効く負荷は段階2で止まる', () => {
  const c = createQualityController({ dpr: 2 });
  run(c, t => (t < 2 ? 40 : 20), 60);
  assert.deepEqual(path(c), [1, 2]);
});

for (const ms of [40, 33.3]) {
  test(`効かない下げ（${ms}ms 一定）は段階0に戻し、3回で打ち切る`, () => {
    const c = createQualityController({ dpr: 2 });
    run(c, () => ms, 600);
    assert.deepEqual(path(c), [1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3, 0]);
    assert.ok(gaps(c).every(g => g >= 2000));
    const s = c.switches;
    assert.ok(s[4].t - s[3].t >= 60000 && s[4].t - s[3].t < 62000);
    assert.ok(s[8].t - s[7].t >= 120000 && s[8].t - s[7].t < 122000);
    assert.equal(c.tier, 0);
  });
}

test('途中の段階で足りた後に負荷が増えても、古い基準値で段階0へ戻さない', () => {
  const c = createQualityController({ dpr: 2 });
  const end = run(c, t => (t === 0 ? 40 : 20), 20);
  run(c, () => 60, 30, end);
  assert.deepEqual(path(c), [1, 2, 3]);
});

test('最初の窓だけ軽く出ても、最下段で効いていれば段階0へ戻さない', () => {
  const c = createQualityController({ dpr: 2 });
  run(c, t => [500, 1800, 900, 600][t], 90);
  assert.deepEqual(path(c), [1, 2, 3]);
});

test('除外するサンプルは残らない', () => {
  const c = createQualityController({ dpr: 2 });
  c.start(0);
  assert.equal(c.sample(500, 500), false);
  c.sample(500, 1000);
  c.sample(0, 1500);
  c.sample(2001, 3600);
  assert.deepEqual(c.samples, []);
  c.sample(16, 3616);
  assert.deepEqual(c.samples, [[3616, 16]]);
  c.force(1, 3616);
  c.sample(300, 3916);
  c.sample(17, 3933);
  assert.deepEqual(c.samples, [[3616, 16], [3933, 17]]);
});

test('切り替えで窓が空になる', () => {
  const c = createQualityController({ dpr: 2 });
  let now = run(c, () => 100, 2.05);
  assert.deepEqual(path(c), [1]);
  // 切り替え直後の1個は run が消費済み。窓が空なので 9 個までは判定しない（下限 2 秒を過ぎた後でも）
  for (let i = 0; i < 9; i++) c.sample(300, now += 300);
  assert.deepEqual(path(c), [1]);
  c.sample(300, now += 300);
  assert.deepEqual(path(c), [1, 2]);
});

test('off と固定段階では変わらず、サンプルは残る', () => {
  for (const [mode, tier] of [['off', 0], [2, 2]]) {
    const c = createQualityController({ dpr: 2, mode });
    run(c, () => 500, 30);
    assert.equal(c.tier, tier);
    assert.deepEqual(c.switches, []);
    assert.ok(c.samples.length > 10);
  }
});

test('qualityMode', () => {
  assert.equal(qualityMode(null), 'auto');
  assert.equal(qualityMode(''), 'auto');
  assert.equal(qualityMode('off'), 'off');
  assert.equal(qualityMode('0'), 0);
  assert.equal(qualityMode('3'), 3);
  assert.equal(qualityMode('4'), 'auto');
});

test('effectiveTiers は実効設定が同じ段階を畳む', () => {
  assert.equal(effectiveTiers(1).length, QUALITY_TIERS.length);
  const table = [{ name: 'a', maxDpr: 2, glow: true }, { name: 'b', maxDpr: 1, glow: true }];
  assert.deepEqual(effectiveTiers(1, table).map(x => x.tier), [0]);
  assert.deepEqual(effectiveTiers(2, table).map(x => x.tier), [0, 1]);
});

test('p95 と、描画が連続したときだけのサンプル', () => {
  assert.equal(p95([1, 2, 3, 4, 5, 6, 7, 8, 9, 100]), 100);
  assert.equal(frameSampleGate(true, true, 0.016), 16);
  assert.equal(frameSampleGate(false, true, 0.016), null);
  assert.equal(frameSampleGate(true, false, 0.016), null);
  assert.equal(frameSampleGate(true, true, 0), null);
});
