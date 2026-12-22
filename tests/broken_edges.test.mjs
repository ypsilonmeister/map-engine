import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BROKEN_DASHES, resolveBrokenEdges, patchBrokenShader } from '../broken_edges.js';
import { patchLineShader } from '../edge_style.js';
import * as fixture from './fixtures/line_shader_r160.mjs';

const EDGES = [
  { s: 'A', t: 'B', type: 'x' },
  { s: 'A', t: 'B', type: 'y' },
  { s: 'B', t: 'C', type: 'x' },
  { s: 'C', t: 'D', type: 'x' },
];
const names = r => r.edges.map(e => `${e.s}-${e.type}->${e.t}`);

test('宣言した辺だけが、データの並び順で対象一覧になる', () => {
  const r = resolveBrokenEdges([
    { s: 'C', t: 'D', type: 'x' },
    { s: 'A', t: 'B', type: 'y' },
    { s: 'A', t: 'B', type: 'y' },
  ], EDGES);
  assert.deepEqual(names(r), ['A-y->B', 'C-x->D']);
  assert.equal(r.edges[0], EDGES[1]);
  assert.deepEqual(r.warnings, []);
});

test('宣言が無ければ対象は空で警告も出ない', () => {
  assert.deepEqual(resolveBrokenEdges(undefined, EDGES), { edges: [], warnings: [] });
});

test('向き・種別の違う項目、不正な項目は警告して無視する', () => {
  const r = resolveBrokenEdges([
    { s: 'B', t: 'A', type: 'x' },
    { s: 'B', t: 'C', type: 'y' },
    { s: 'B', t: 'C' },
    null,
    { s: 'B', t: 'C', type: 'x' },
  ], EDGES);
  assert.deepEqual(names(r), ['B-x->C']);
  assert.equal(r.warnings.length, 4);
  const bad = resolveBrokenEdges('A', EDGES);
  assert.deepEqual(bad.edges, []);
  assert.equal(bad.warnings.length, 1);
});

test('静的な破線は両端を描き、中央が空く', () => {
  assert.equal(BROKEN_DASHES[0][0], 0);
  assert.equal(BROKEN_DASHES.at(-1)[1], 1);
  assert.ok(BROKEN_DASHES.every(([a, b], i) => a < b && (i === 0 || BROKEN_DASHES[i - 1][1] < a)));
  assert.ok(BROKEN_DASHES.every(([a, b]) => b < 0.5 || a > 0.7));
});

test('three r160 のシェーダに当たり、辺ごとの不透明度の書き換えと重ねられる', () => {
  const broken = patchBrokenShader(fixture.vertexShader, fixture.fragmentShader);
  const both = patchLineShader(broken.vertexShader, broken.fragmentShader);
  assert.ok(both.vertexShader.includes('vBreakT ='));
  assert.ok(both.vertexShader.includes('vEdgeAlpha = instanceAlpha'));
  assert.ok(both.fragmentShader.includes('alpha *= brokenAlpha( vBreakT );'));
  assert.ok(both.fragmentShader.includes('alpha * vEdgeAlpha'));
  assert.throws(() => patchBrokenShader(fixture.vertexShader, 'void main() {}'));
});

// app.js は DOM と three.js に依存して読み込めないため、配線はソースで確かめる。
test('app.js は config の宣言を渡し、動きを減らす設定の切替を断絶の線へ伝える', () => {
  const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  assert.match(src, /resolveBrokenEdges\(CONFIG\.BROKEN_EDGES, data\.edges\)/);
  assert.match(src, /batch\.setReduced\(reducedMotion\)/);
  assert.doesNotMatch(src, /edgeBatches\.get\(rec\.type\)/);
});
