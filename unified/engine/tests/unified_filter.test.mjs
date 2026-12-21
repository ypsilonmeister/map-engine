import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAP_FILTER_MID, MAP_FILTER_DIM, mapFilterEnabled, mapFilterCoefficients,
  mapFilterFactor, mapFilterEdgeFactor, composeDimFactor,
} from '../unified_filter.js';

const nodes = [
  { id: 'A1', map: 'a' }, { id: 'A2', map: 'a' },
  { id: 'B1', map: 'b' }, { id: 'C1', map: 'c' }, { id: 'D1', map: 'd' },
];
const edges = [
  { s: 'A1', t: 'B1' },   // 同定辺のつもり（種別は問わない）
  { s: 'B1', t: 'C1' },
  { s: 'A2', t: 'A1' },
];

test('mapFilterEnabled: 系譜・ガイド中は無効、未選択も無効', () => {
  assert.equal(mapFilterEnabled({ selected: 'a' }), true);
  assert.equal(mapFilterEnabled({ selected: 'a', lineageActive: true }), false);
  assert.equal(mapFilterEnabled({ selected: 'a', guideActive: true }), false);
  assert.equal(mapFilterEnabled({ selected: null }), false);
});

test('mapFilterCoefficients: 自地図と1ホップは1、2ホップは0.5、他は0.15', () => {
  const coef = mapFilterCoefficients(nodes, edges, 'a');
  assert.equal(coef.get('A1'), 1);
  assert.equal(coef.get('A2'), 1);
  assert.equal(coef.get('B1'), 1);   // 1ホップ
  assert.equal(coef.get('C1'), MAP_FILTER_MID); // 2ホップ
  assert.equal(coef.get('D1'), MAP_FILTER_DIM); // 無関係
  assert.equal(mapFilterCoefficients(nodes, edges, null), null);
});

test('mapFilterEdgeFactor: 両端の小さい方。橋は両端が残れば1', () => {
  const coef = mapFilterCoefficients(nodes, edges, 'a');
  assert.equal(mapFilterEdgeFactor(coef, { s: 'A1', t: 'B1' }), 1);
  assert.equal(mapFilterEdgeFactor(coef, { s: 'B1', t: 'C1' }), MAP_FILTER_MID);
  assert.equal(mapFilterEdgeFactor(coef, { s: 'C1', t: 'D1' }), MAP_FILTER_DIM);
  assert.equal(mapFilterEdgeFactor(null, { s: 'A1', t: 'B1' }), 1);
});

test('composeDimFactor: フィルターで沈んだノードにフォーカスを重ねない', () => {
  const coef = mapFilterCoefficients(nodes, edges, 'a');
  const keep = new Set(['A1', 'B1']);
  // 2ホップ（0.5）にフォーカス外（0.15）を掛けると 0.5 * 0.15 相当の合成になる
  const mid = composeDimFactor({ coef, focusKeep: keep, focusLevel: 1, id: 'C1' });
  assert.ok(Math.abs(mid - MAP_FILTER_MID * 0.15) < 1e-9);
  // 沈んだノード（0.15）はフォーカスでそれ以上沈まない
  assert.equal(composeDimFactor({ coef, focusKeep: keep, focusLevel: 1, id: 'D1' }), MAP_FILTER_DIM);
  // フィルター無しでは従来のフォーカス係数そのもの
  assert.equal(composeDimFactor({ coef: null, focusKeep: keep, focusLevel: 1, id: 'C1' }), 0.15);
  assert.equal(composeDimFactor({ coef: null, focusKeep: null, focusLevel: 0, id: 'C1' }), 1);
});

test('mapFilterFactor: 係数表が無ければ1、未知のidは DIM', () => {
  assert.equal(mapFilterFactor(null, 'X'), 1);
  const coef = mapFilterCoefficients(nodes, edges, 'a');
  assert.equal(mapFilterFactor(coef, 'UNKNOWN'), MAP_FILTER_DIM);
});

test('legendGroupDimmed: 分野の最大係数が1未満なら淡くする', async () => {
  const { legendGroupDimmed } = await import('../unified_filter.js');
  const ns = [
    { id: 'A1', map: 'a', group: 'G1' }, { id: 'B1', map: 'b', group: 'G2' }, { id: 'C1', map: 'c', group: 'G3' },
  ];
  const es = [{ s: 'A1', t: 'B1' }, { s: 'B1', t: 'C1' }];
  const coef = mapFilterCoefficients(ns, es, 'a');
  assert.equal(legendGroupDimmed(coef, ns, 'G1'), false); // 自地図は1
  assert.equal(legendGroupDimmed(coef, ns, 'G2'), false); // 1ホップも1
  assert.equal(legendGroupDimmed(coef, ns, 'G3'), true);  // 2ホップは0.5 → 淡い
  assert.equal(legendGroupDimmed(null, ns, 'G3'), false); // フィルター無しでは淡くしない
});
