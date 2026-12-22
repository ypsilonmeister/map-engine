import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_SHAPE, NODE_SHAPES, SHAPE_STRINGS, resolveTypeShapes, assignShapes, shapeLegendRows, shapeIcon, pickSphere,
} from '../node_shape.js';

const APP = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const DECL = {
  who: { shape: 'sphere', ja: 'ひと', en: 'Person' },
  work: { shape: 'plate', ja: 'さく', en: 'Work' },
  idea: { shape: 'octahedron', ja: 'かんがえ', en: 'Idea' },
  school: { shape: 'ring', ja: 'りゅう', en: 'School' },
};
const node = (id, kind) => ({ id, kind });
const byKind = n => n.kind;

test('宣言した全種別に形が割り当てられ、未定義の種別・種別なしは球に落ちる', () => {
  const nodes = [...Object.keys(DECL).map(k => node(k, k)), node('x', 'unknown'), node('y', undefined), node('z', 'toString')];
  const { shapes, failure } = assignShapes(nodes, resolveTypeShapes(DECL, byKind));
  assert.equal(failure, null);
  assert.deepEqual(nodes.map(n => shapes.get(n.id).shape),
    ['sphere', 'plate', 'octahedron', 'ring', DEFAULT_SHAPE, DEFAULT_SHAPE, DEFAULT_SHAPE]);
});

test('宣言が無い地図は全部球で、凡例の行も出ない', () => {
  for (const decl of [undefined, null]) {
    const r = resolveTypeShapes(decl, undefined);
    assert.deepEqual(r.warnings, []);
    const { shapes } = assignShapes([node('a', 'work')], r);
    assert.equal(shapes.get('a').shape, 'sphere');
    assert.deepEqual(shapeLegendRows(r, shapes, 'ja'), []);
  }
});

test('不正な宣言は警告して球にする', () => {
  for (const [decl, typeOf] of [[[], byKind], ['plate', byKind], [DECL, undefined], [DECL, 'kind']]) {
    const r = resolveTypeShapes(decl, typeOf);
    assert.equal(r.warnings.length, 1);
    assert.equal(r.types.size, 0);
  }
  const r = resolveTypeShapes({ a: { shape: 'cone' }, b: 'plate', c: { shape: 'toString' }, d: { shape: 'ring' } }, byKind);
  assert.equal(r.warnings.length, 3);
  assert.deepEqual([...r.types], [['d', { shape: 'ring', ja: 'd', en: 'd' }]]);
});

test('NODE_TYPE_OF が例外を投げても起動を止めず球にする', () => {
  const r = resolveTypeShapes(DECL, n => n.kind.toUpperCase());
  const { shapes, failure } = assignShapes([node('a', undefined)], r);
  assert.equal(shapes.get('a').shape, 'sphere');
  assert.match(failure, /NODE_TYPE_OF failed on a/);
});

test('凡例は宣言順でデータにある種別を出し、既定に落ちるノードがあれば「その他」を足す', () => {
  const r = resolveTypeShapes(DECL, byKind);
  const { shapes } = assignShapes([node('1', 'school'), node('2', 'work'), node('3', 'nope')], r);
  assert.deepEqual(shapeLegendRows(r, shapes, 'en'), [
    { shape: 'plate', label: 'Work' }, { shape: 'ring', label: 'School' },
    { shape: 'sphere', label: 'Other', other: true },
  ]);
  assert.deepEqual(shapeLegendRows(r, shapes, 'ja').map(x => x.label), ['さく', 'りゅう', 'その他']);
  assert.deepEqual(Object.keys(SHAPE_STRINGS.ja), Object.keys(SHAPE_STRINGS.en));
  for (const name of Object.keys(NODE_SHAPES)) assert.match(shapeIcon(name), /^<svg .*<\/svg>$/);
});

test('どの形も半径1の球に収まる', () => {
  const [w, h, d] = NODE_SHAPES.plate.args;
  assert.ok(Math.hypot(w, h, d) / 2 <= 1);
  assert.ok(NODE_SHAPES.octahedron.args[0] <= 1);
  assert.ok(NODE_SHAPES.ring.args[0] + NODE_SHAPES.ring.args[1] <= 1);
});

test('球の当たり判定は手前を選び、外れ・背後は拾わない', () => {
  const origin = { x: 0, y: 0, z: 10 }, direction = { x: 0, y: 0, z: -1 };
  const item = (id, x, z, radius) => ({ id, center: { x, y: 0, z }, radius });
  const pick = items => pickSphere(origin, direction, items)?.id ?? null;
  assert.equal(pick([item('far', 0, -5, 2), item('near', 0, 0, 1)]), 'near');
  assert.equal(pick([item('edge', 0.99, 0, 1)]), 'edge');
  assert.equal(pick([item('miss', 1.01, 0, 1), item('behind', 0, 20, 1)]), null);
  assert.equal(pick([item('inside', 0, 10, 1)]), 'inside');
});

test('app.js は判定にメッシュの形を使わず、品質段階の切り替えで形を上書きしない', () => {
  assert.doesNotMatch(APP, /intersectObjects?\(/);
  assert.match(APP, /pickSphere\(ray\.ray\.origin/);
  assert.match(APP, /if \(!shapeGeos\.has\(o\.shape\)\) o\.mesh\.geometry = geo/);
});

test('エンジン側の形の定義に地図の種別名を持たない', () => {
  const src = readFileSync(new URL('../node_shape.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /人物|作品|著作|概念|学派|様式|技法/);
});

test('pickNode は不可視メッシュ（開花待機中など）を拾わない（PR #77 レビュー項目4の回帰）', () => {
  assert.match(APP, /o\.appear > 0\.3 && o\.group\.visible && o\.mesh\.visible/);
});
