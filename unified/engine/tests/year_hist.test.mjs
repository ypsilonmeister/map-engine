import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  HIST, histBinCount, yearHistogram, binAtX, centroid, histVisible, easeOutCubic,
} from '../year_hist.js';

const load = dir => JSON.parse(fs.readFileSync(new URL(`../tools/perf/${dir}/data.json`, import.meta.url))).nodes;
const synthetic = [
  ...Array.from({ length: 40 }, (_, i) => ({ id: `dup${i}`, year: 1900 })),
  ...Array.from({ length: 10 }, (_, i) => ({ id: `none${i}`, year: null })),
  { id: 'neg1', year: -3000 }, { id: 'neg2', year: -500 }, { id: 'new', year: 2020 },
];
const oneYear = Array.from({ length: 5 }, (_, i) => ({ id: `o${i}`, year: 1000 }));
const inputs = {
  fixture: load('fixture'), flow: load('fixture_flow'), synthetic, oneYear,
};
const distinct = nodes => new Set(nodes.filter(n => n.year != null).map(n => n.year)).size;

for (const [name, nodes] of Object.entries(inputs)) {
  test(`${name}: 合計が年を持つノード数と一致し、同じ年は割れず、順序が保たれる`, () => {
    const dated = nodes.filter(n => n.year != null);
    for (const B of [1, 7, 48, histBinCount(344, distinct(nodes))]) {
      const bins = yearHistogram(nodes, B);
      assert.equal(bins.reduce((s, b) => s + b.count, 0), dated.length);
      const binOf = new Map(bins.flatMap(b => b.ids.map(id => [id, b.index])));
      assert.equal(binOf.size, dated.length);
      const sorted = [...dated].sort((a, b) => a.year - b.year);
      for (let i = 1; i < sorted.length; i++) {
        const a = binOf.get(sorted[i - 1].id), b = binOf.get(sorted[i].id);
        assert.ok(sorted[i - 1].year === sorted[i].year ? a === b : a <= b);
      }
    }
  });
}

test('密度は年幅あたりの件数で、年の空白は手前のビンに含む', () => {
  const nodes = [0, 1, 100, 101].map((year, i) => ({ id: `n${i}`, year }));
  const bins = yearHistogram(nodes, 2);
  assert.deepEqual(bins.map(b => [b.yearMin, b.yearMax, b.yearLo, b.yearHi, b.span]),
    [[0, 1, 0, 100, 100], [100, 101, 100, 102, 2]]);
  assert.deepEqual(bins.map(b => b.density), [0.02, 1]);
  assert.deepEqual(bins.map(b => b.height01), [0.02, 1]);
});

test('空ビンは高さ 0', () => {
  const empty = yearHistogram(synthetic, 48).filter(b => b.count === 0);
  assert.ok(empty.length > 0);
  assert.ok(empty.every(b => b.height01 === 0 && b.yearLo === null));
});

test('ビン数と 1 ビンの幅', () => {
  assert.equal(histBinCount(344, 1000), 48);
  assert.equal(histBinCount(100, 1000), 25);
  assert.equal(histBinCount(344, 5), 5);
  assert.equal(histBinCount(0, 5), 1);
  for (let w = 4; w <= 2000; w++) assert.ok(w / histBinCount(w, 1000) >= HIST.minBinPx, `${w}`);
});

test('binAtX は境界を右のビンに割り当て、範囲外を端に丸める', () => {
  assert.deepEqual([-5, 0, 9.9, 10, 99.9, 100, 500].map(x => binAtX(x, 100, 10)), [0, 0, 0, 1, 9, 9, 9]);
});

test('centroid は平均し、欠損を除き、空なら null', () => {
  const pos = new Map([['a', { x: 0, y: 0, z: 0 }], ['b', { x: 2, y: 4, z: -6 }]]);
  assert.deepEqual(centroid(['a', 'b', 'missing'], id => pos.get(id)), { x: 1, y: 2, z: -3 });
  assert.equal(centroid([], id => pos.get(id)), null);
});

test('histVisible はどれか1つの条件で隠れる', () => {
  const base = { enabled: true, playing: false, epochOpen: false, guideActive: false, introShown: false };
  assert.equal(histVisible(base), true);
  for (const key of Object.keys(base)) assert.equal(histVisible({ ...base, [key]: !base[key] }), false, key);
});

test('移動は最初のフレームから目に見えて進み、1.0 秒に余裕がある', () => {
  assert.ok(HIST.moveSec <= 0.5);
  assert.ok(easeOutCubic(1 / 60 / HIST.moveSec) > 0.05);
  assert.equal(easeOutCubic(0), 0);
  assert.equal(easeOutCubic(1), 1);
});
