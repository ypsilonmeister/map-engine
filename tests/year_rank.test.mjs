import { test } from 'node:test';
import assert from 'node:assert/strict';
import { yearRankT } from '../year_rank.js';

const mk = years => years.map((year, i) => ({ id: `N${i}`, year }));
const values = years => [...yearRankT(mk(years)).values()];

test('ノード単位の中間順位を最古 0・最新 1 に正規化する', () => {
  const got = values([-500, -500, 1200, 1900, 2000]);
  [0, 0, 3 / 7, 5 / 7, 1].forEach((want, i) => assert.ok(Math.abs(got[i] - want) < 1e-12, `${i}: ${got[i]}`));
});

test('最新の年が重複しても 1 になる', () => {
  assert.deepEqual(values([1, 2, 2]), [0, 1, 1]);
});

test('年が無いノードは null で、順位の母集団に入らない', () => {
  assert.deepEqual(values([null, 1, undefined, 2, 3]), [null, 0, null, 0.5, 1]);
});

test('年が1種類以下なら 0.5', () => {
  assert.deepEqual(values([7, 7, null]), [0.5, 0.5, null]);
  assert.deepEqual(values([null]), [null]);
  assert.deepEqual(values([]), []);
});

test('ノード順に依存しない', () => {
  const nodes = mk([2000, -500, 1200, -500, 1900]);
  const a = yearRankT(nodes);
  const b = yearRankT([...nodes].reverse());
  for (const n of nodes) assert.equal(a.get(n.id), b.get(n.id));
});
