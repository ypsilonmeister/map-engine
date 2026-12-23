import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PHYS, ADAPT, DEFAULT_SEED, hashSeed, createRng, initialPosition, knnMeanDistances,
  targetMultiplier, createAdaptive, updateAdaptive, stepSimulation,
} from '../physics_sim.js';
import {
  simulate, compare, groupCentersFor, syntheticData, SYNTHETIC_GROUPS,
} from '../tools/perf/adaptive_sim.mjs';

const data = syntheticData();
const centers = groupCentersFor(data, SYNTHETIC_GROUPS);
const base = simulate(data, centers, { adaptive: false });
const next = simulate(data, centers);
const result = compare(data, base, next, knnMeanDistances);

test('受け入れ条件: 0.5 x restLen 未満のノード対が基準から 30% 以上減る', () => {
  assert.ok(result.closeBase >= 10, `基準に近接対が必要: ${result.closeBase}`);
  assert.ok(result.closeNext <= result.closeBase * 0.7, `${result.closeBase} -> ${result.closeNext}`);
});

test('受け入れ条件: 局所密度が下位 50% のノードの移動量の中央値（シード 1〜7 の中央値）が restLen 以下', () => {
  const moves = [1, 2, 3, 4, 5, 6, 7].map(seed => compare(
    data,
    simulate(data, centers, { seed, adaptive: false }),
    simulate(data, centers, { seed }),
    knnMeanDistances,
  ).sparseMoveMedian).sort((a, b) => a - b);
  assert.ok(moves[3] <= PHYS.restLen, moves.join(', '));
});

test('受け入れ条件: 重心からの距離の95パーセンタイルが基準の 1.10 倍以下', () => {
  assert.ok(result.r95Ratio <= 1.10, `${result.r95Ratio}`);
});

test('受け入れ条件: 収束までの反復回数が基準の 1.2 倍以下', () => {
  assert.ok(result.frozen);
  assert.ok(result.frameRatio <= 1.2, `${result.framesBase} -> ${result.framesNext}`);
});

test('受け入れ条件: 同じデータ・同じシードの2回の計算で座標の差が 1e-6 以下', () => {
  const again = simulate(syntheticData(), centers);
  let max = 0;
  for (const [id, p] of next.pos) {
    const q = again.pos.get(id);
    max = Math.max(max, Math.abs(p.x - q.x), Math.abs(p.y - q.y), Math.abs(p.z - q.z));
  }
  assert.ok(max <= 1e-6, `${max}`);
  const other = simulate(data, centers, { seed: DEFAULT_SEED + 1, maxFrames: 1 });
  const first = simulate(data, centers, { maxFrames: 1 });
  assert.notDeepEqual(other.pos.get('dense0'), first.pos.get('dense0'));
});

test('初期位置はノードの並び順に依存せず、中心の半径 3 以内', () => {
  const at = id => initialPosition(createRng(hashSeed(DEFAULT_SEED, id)));
  assert.deepEqual(at('a'), at('a'));
  assert.notDeepEqual(at('a'), at('b'));
  for (let i = 0; i < 200; i++) {
    const p = at(`n${i}`);
    assert.ok(Math.hypot(p.x, p.y, p.z) <= 3 + 1e-9);
  }
  const c = initialPosition(createRng(1), { x: 100, y: 0, z: 0 });
  assert.ok(Math.hypot(c.x - 100, c.y, c.z) <= 3 + 1e-9);
});

test('k は 6、倍率は [0.7, 1.6] にクランプされる', () => {
  assert.equal(ADAPT.k, 6);
  assert.equal(targetMultiplier(0.001, 10), 1.6);
  assert.equal(targetMultiplier(1000, 10), 0.7);
  assert.equal(targetMultiplier(10, 10), 1);
  assert.equal(targetMultiplier(NaN, 10), 1);
  for (const m of next.multipliers.values()) assert.ok(m >= 0.7 && m <= 1.6);
});

test('knnMeanDistances は自分を除く近い順の k 件（足りなければ全件）の平均', () => {
  const line = [0, 1, 3, 7].map(x => ({ x, y: 0, z: 0 }));
  assert.deepEqual(knnMeanDistances(line, 2), [2, 1.5, 2.5, 5]);
  assert.deepEqual(knnMeanDistances(line.slice(0, 2)), [1, 1]);
  assert.ok(Number.isNaN(knnMeanDistances(line.slice(0, 1))[0]));
});

test('倍率は移動平均で近づき、適応期間の後は固定、起こし直すと再開する', () => {
  const nodes = Array.from({ length: 12 }, (_, i) => ({ id: i }));
  // 前半8点は密、残り4点は疎
  const pos = new Map(nodes.map((n, i) => [n.id, { x: i < 8 ? i : i * 100, y: 0, z: 0 }]));
  const state = createAdaptive();
  assert.equal(updateAdaptive(state, nodes, pos, 0), true);
  const first = state.mult.get(11);
  assert.ok(Math.abs(first - (1 + (ADAPT.minMultiplier - 1) * ADAPT.smoothing)) < 1e-12);
  assert.equal(updateAdaptive(state, nodes, pos, 0.1), false); // 間隔内
  assert.equal(updateAdaptive(state, nodes, pos, 0.3), true);
  assert.ok(state.mult.get(11) < first);
  const held = new Map(state.mult);
  assert.equal(updateAdaptive(state, nodes, pos, ADAPT.untilSec), false);
  assert.equal(updateAdaptive(state, nodes, pos, ADAPT.untilSec + 5), false);
  assert.deepEqual(state.mult, held);
  assert.equal(updateAdaptive(state, nodes, pos, 0), true);
});

test('倍率を掛けても斥力の作用・反作用は打ち消し合う', () => {
  const nodes = [{ id: 'a' }, { id: 'b' }];
  const pos = new Map([['a', { x: -5, y: 0, z: 0 }], ['b', { x: 5, y: 0, z: 0 }]]);
  const zero = () => new Map(nodes.map(n => [n.id, { x: 0, y: 0, z: 0 }]));
  const vel = zero();
  stepSimulation(0.01, 1, {
    nodes, edges: [], pos, vel, force: zero(), centerOf: () => undefined,
    multipliers: new Map([['a', 1.6], ['b', 0.7]]),
  });
  assert.ok(vel.get('a').x < 0);
  assert.ok(Math.abs(vel.get('a').x + vel.get('b').x) < 1e-12);
});

test('app.js は初期配置と出現に Math.random / randomDirection を使わず、適応斥力を配線する', () => {
  const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const spawn = src.slice(src.indexOf('function spawnNode'), src.indexOf('let dragId'));
  const init = src.slice(src.indexOf('const pos = new Map();'), src.indexOf('const vel = new Map'));
  for (const part of [spawn, init]) {
    assert.doesNotMatch(part, /Math\.random|randomDirection/);
    assert.match(part, /hashSeed\(DEFAULT_SEED/);
  }
  assert.match(src, /updateAdaptive\(adaptive, activeNodes, pos, sinceWake\)/);
  assert.match(src, /multipliers: adaptive\?\.mult/);
});
