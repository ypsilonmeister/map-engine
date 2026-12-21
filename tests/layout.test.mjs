import test from 'node:test';
import assert from 'node:assert/strict';
import { presentGroups, spiralPoints } from '../layout.js';

const nodes = (...groups) => groups.map(group => ({ group }));
const common = ['数学', '物理', '化学', 'プロジェクト', 'ハブ', '数秘術', '計測・実験', '技術'];

test('unused colors do not shift architecture clusters toward one pole', () => {
  const colors = [...common, '建築', '土木', '絵画'];
  const groups = presentGroups(colors, nodes('絵画', '建築', '土木', '建築'));
  assert.deepEqual(groups, ['建築', '土木', '絵画']);
  assert.deepEqual(spiralPoints(groups.length).map(p => p.y), [1, 0, -1]);
});

test('maps using all their colors keep their original order', () => {
  const music = ['理論', 'クラシック', 'ジャズ', 'ポップス', '民族・伝統', '電子音楽'];
  for (const colors of [music, [...common, '生物・医学']]) {
    assert.deepEqual(presentGroups(colors, nodes(...colors).reverse()), colors);
  }
});

test('unknown groups follow configured groups in order of first appearance', () => {
  assert.deepEqual(presentGroups(['a', 'b'], nodes('z', 'b', 'y', 'z')), ['b', 'z', 'y']);
  assert.deepEqual(presentGroups(['a'], []), []);
});

test('nine cluster centers retain the original golden-angle positions', () => {
  const points = spiralPoints(9);
  assert.equal(points.length, 9);
  points.forEach((p, i) => {
    const y = 1 - i / 8 * 2;
    const r = Math.sqrt(1 - y * y);
    assert.deepEqual(p, { x: Math.cos(i * 2.399963) * r, y, z: Math.sin(i * 2.399963) * r });
  });
  assert.deepEqual(spiralPoints(1), [{ x: 0, y: 1, z: 0 }]);
  assert.deepEqual(spiralPoints(0), []);
});

test('clusterCenters: scaleToFit で最大クラスタが収まるよう中心が広がる', async () => {
  const { clusterCenters } = await import('../layout.js');
  const counts = new Map([['a', 576], ['b', 10]]);
  const plain = clusterCenters(['a', 'b'], counts);
  const fitted = clusterCenters(['a', 'b'], counts, { scaleToFit: true });
  const r = m => Math.hypot(m.get('a').x, m.get('a').y, m.get('a').z);
  assert.ok(Math.abs(r(plain) - 52) < 1e-9);
  assert.ok(r(fitted) > 52);
});

test('clusterCenters: scaleToFit なしでは半径そのまま、キーごとに中心が返る', async () => {
  const { clusterCenters } = await import('../layout.js');
  const c = clusterCenters(['x', 'y', 'z'], new Map([['x', 1], ['y', 1], ['z', 1]]));
  assert.equal(c.size, 3);
  for (const v of c.values()) assert.ok(Math.abs(Math.hypot(v.x, v.y, v.z) - 52) < 1e-9);
});
