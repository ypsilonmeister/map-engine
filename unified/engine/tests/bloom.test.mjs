import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOOM, bloomSchedule, initBloom, reduceBloom, leftWaiting, bloomAlpha, bloomNeedsFrame, bloomStorageKey,
} from '../bloom.js';
import { needsAnotherFrame } from '../physics_freeze.js';

const mk = years => years.map((year, i) => ({ id: `n${i}`, year }));
const FIXED = mk([-500, -500, 1200, 1900, 2000, null, undefined]);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
const WAITING = initBloom({});
const RUNNING = reduceBloom(WAITING, { type: 'ready' });
const DONE = reduceBloom(WAITING, { type: 'skip' });

function assertMonotonic(nodes) {
  const start = bloomSchedule(nodes);
  const sorted = nodes.filter(n => n.year != null).sort((a, b) => a.year - b.year);
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1], b = sorted[i];
    assert.ok(start.get(a.id) <= start.get(b.id));
    if (a.year === b.year) assert.equal(start.get(a.id), start.get(b.id));
  }
}

test('点灯開始時刻は年について単調非減少', () => {
  assertMonotonic(FIXED);
  let seed = 9;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  assertMonotonic(mk(Array.from({ length: 200 }, () => Math.floor(rand() * 5000) - 3000)));
});

test('年のないノードは最後にまとめて点灯', () => {
  const start = bloomSchedule(FIXED);
  assert.equal(start.get('n5'), start.get('n6'));
  for (const n of FIXED) assert.ok(start.get('n5') >= start.get(n.id));
});

test('総時間は 2.5 秒', () => {
  assert.equal(BLOOM.totalSec, 2.5);
  for (const nodes of [FIXED, mk([10, 10, null])]) {
    near(Math.max(...bloomSchedule(nodes).values()) + BLOOM.fadeSec, 2.5);
  }
  assert.equal(reduceBloom(RUNNING, { type: 'tick', dt: 2.5 - 1e-6 }).phase, 'running');
  assert.equal(reduceBloom(RUNNING, { type: 'tick', dt: 2.5 }).phase, 'done');
});

test('枠が1つ以下の境界ケース', () => {
  for (const nodes of [mk([10, 10]), mk([null, undefined])]) {
    assert.deepEqual([...bloomSchedule(nodes).values()], [0, 0]);
  }
  assert.equal(bloomSchedule([]).size, 0);
});

test('入力で即完了', () => {
  for (const s of [WAITING, RUNNING]) {
    const done = reduceBloom(s, { type: 'skip' });
    assert.equal(done.phase, 'done');
    for (const t of bloomSchedule(FIXED).values()) assert.equal(bloomAlpha(done, t), 1);
  }
});

test('再訪と reduced-motion では演出しない', () => {
  assert.equal(initBloom({ seen: true }).phase, 'done');
  assert.equal(initBloom({ reduced: true }).phase, 'done');
  assert.equal(reduceBloom(RUNNING, { type: 'reduced' }).phase, 'done');
});

test('開始条件の前は不可視。timeout は待機中だけ効く', () => {
  for (const t of bloomSchedule(FIXED).values()) assert.equal(bloomAlpha(WAITING, t), 0);
  assert.deepEqual(reduceBloom(WAITING, { type: 'tick', dt: 99 }), WAITING);
  assert.equal(reduceBloom(WAITING, { type: 'timeout' }).phase, 'done');
  assert.equal(reduceBloom(RUNNING, { type: 'timeout' }).phase, 'running');
  assert.equal(reduceBloom(DONE, { type: 'ready' }).phase, 'done');
});

test('印は待機を抜ける遷移で書く', () => {
  for (const type of ['ready', 'skip', 'timeout', 'reduced']) {
    assert.ok(leftWaiting(WAITING, reduceBloom(WAITING, { type })), type);
  }
  assert.equal(leftWaiting(RUNNING, DONE), false);
  assert.equal(leftWaiting(DONE, DONE), false);
});

test('描画の継続は開花中だけ', () => {
  assert.equal(bloomNeedsFrame(WAITING), false);
  assert.equal(bloomNeedsFrame(RUNNING), true);
  assert.equal(bloomNeedsFrame(DONE), false);
  assert.equal(needsAnotherFrame({ bloomAnimating: true }), true);
});

test('保存キーは言語のキーと衝突しない', () => {
  assert.equal(bloomStorageKey('music-map:lang'), 'music-map:bloom-seen');
  assert.equal(bloomStorageKey('foo'), 'foo:bloom-seen');
});
