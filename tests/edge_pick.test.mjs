import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  EDGE_PICK, tolerancePx, nodeGuardPx, clipSegmentNear, distanceToSegment, nodeBlocks,
  pickEdge, edgePickable, basisView,
} from '../edge_pick.js';
import { EDGE_CARD_STRINGS } from '../edge_card.js';

// 小さなグラフ: 画面上の 3 ノードと 2 本の線
const nodes = { A: { x: 100, y: 100, r: 10 }, B: { x: 300, y: 100, r: 10 }, C: { x: 100, y: 300, r: 10 } };
const circles = Object.values(nodes);
const segments = [
  { a: nodes.A, b: nodes.B, item: 'AB' },
  { a: nodes.A, b: nodes.C, item: 'AC' },
];
const pick = (x, y, pointer) => (nodeBlocks({ x, y }, circles, nodeGuardPx(pointer))
  ? null : pickEdge(segments, { x, y }, tolerancePx(pointer)));

test('線の近くは選び、離れた場所は選ばない', () => {
  assert.equal(pick(200, 105, 'mouse'), 'AB');
  assert.equal(pick(104, 200, 'mouse'), 'AC');
  assert.equal(pick(200, 109, 'mouse'), null);
  assert.equal(pick(200, 109, 'touch'), 'AB');
  assert.equal(pick(200, 200, 'touch'), null);
});

test('球とその周りの帯では線を選ばない', () => {
  assert.equal(pick(100, 100, 'mouse'), null);
  assert.equal(pick(114, 100, 'mouse'), null);
  assert.equal(pick(115, 100, 'mouse'), 'AB');
  assert.equal(pick(120, 100, 'touch'), null);
  assert.equal(pick(121, 100, 'touch'), 'AB');
});

test('複数の線が範囲内なら近い方', () => {
  const two = [
    { a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, item: 'far' },
    { a: { x: 0, y: 8 }, b: { x: 100, y: 8 }, item: 'near' },
  ];
  assert.equal(pickEdge(two, { x: 50, y: 5 }, 12), 'near');
  assert.equal(pickEdge(two, { x: 50, y: 4 }, 12), 'far');
});

test('未知のポインタ種別はマウス扱い', () => {
  assert.equal(tolerancePx(''), EDGE_PICK.tolerancePx.mouse);
  assert.equal(nodeGuardPx(undefined), EDGE_PICK.nodeGuardPx.mouse);
});

test('線分の距離は端点の外側と長さ 0 を扱う', () => {
  assert.equal(distanceToSegment({ x: 13, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 }), 5);
  assert.equal(distanceToSegment({ x: 3, y: 4 }, { x: 0, y: 0 }, { x: 0, y: 0 }), 5);
});

test('near 平面で切る', () => {
  const front = { x: 0, y: 0, z: -10 }, behind = { x: 10, y: 0, z: 10 };
  assert.deepEqual(clipSegmentNear(front, { ...front }, 1), [front, front]);
  assert.equal(clipSegmentNear(behind, behind, 1), null);
  assert.deepEqual(clipSegmentNear(front, behind, 1), [front, { x: 4.5, y: 0, z: -1 }]);
  assert.deepEqual(clipSegmentNear(behind, front, 1), [{ x: 4.5, y: 0, z: -1 }, front]);
});

test('減光した線は選ばず、選択中に沈めた線は選び直せる', () => {
  assert.equal(edgePickable(0.48, 0.48), true);
  assert.equal(edgePickable(0.48 * EDGE_PICK.othersDim, 0.48), true);
  assert.equal(edgePickable(0.48 * 0.06, 0.48), false);
  assert.equal(edgePickable(0, 0), false);
});

test('根拠文: 本文・なし・表示言語の文なし', () => {
  assert.deepEqual(basisView('師事した', '師事した'), { text: '師事した', missing: null });
  for (const empty of ['', '  ', null, undefined]) {
    assert.deepEqual(basisView(empty, empty), { text: '', missing: 'none' });
  }
  assert.deepEqual(basisView('', '師事した'), { text: '', missing: 'untranslated' });
});

test('札の文言は ja/en でキーがそろい、空でない', () => {
  assert.deepEqual(Object.keys(EDGE_CARD_STRINGS.ja), Object.keys(EDGE_CARD_STRINGS.en));
  for (const table of Object.values(EDGE_CARD_STRINGS)) {
    for (const v of Object.values(table)) assert.ok(typeof v === 'function' ? v('x') : v);
  }
});

// app.js は DOM と three.js に依存して読み込めないため、配線はソースで確かめる。
test('クリックはノードの判定を線より先に行う', () => {
  const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  // 照合台（#23）のタップ処理が間に入るため、隣接でなく順序で確かめる:
  // ノードに当たれば線を調べる前に selectNode で return し、線の判定はその後ろにあること
  const pickedAt = src.indexOf('const picked = pickNode(ev);');
  const selectAt = src.indexOf('if (picked) { selectNode(picked); return; }');
  const edgeAt = src.indexOf('const rec = pickEdgeAt(');
  assert.ok(pickedAt >= 0 && selectAt > pickedAt && edgeAt > selectAt);
});
