import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { themeVars, contrastRatio, DEFAULT_THEME_VARS } from '../theme.js';
import { edgeAlphas, patchLineShader, resolveNormalAlphaScale, EDGE_NORMAL_ALPHA_SCALE_DEFAULT } from '../edge_style.js';
import * as fixture from './fixtures/line_shader_r160.mjs';

test('theme が無ければ現行の値', () => {
  assert.deepEqual(themeVars(undefined), DEFAULT_THEME_VARS);
  assert.equal(DEFAULT_THEME_VARS['--line-rgb'], '120, 140, 200');
});

test('style.css の :root は theme.js の既定値と同じ', () => {
  const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
  const root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')));
  const vars = Object.fromEntries([...root.matchAll(/(--[\w-]+): ([^;]+);/g)].map(m => [m[1], m[2]]));
  assert.deepEqual(vars, { ...DEFAULT_THEME_VARS });
});

test('派生: 文字色と accent2', () => {
  const v = themeVars({ background: '#101010', accent: '#ffd60a' });
  assert.equal(v['--on-accent'], '#081018');
  assert.notEqual(v['--accent-2'], v['--accent']);
  assert.equal(themeVars({ background: '#000000', accent: '#1a3acc' })['--on-accent'], '#ffffff');
  assert.ok(contrastRatio('#ffffff', '#000000') > 20);
});

test('辺の不透明度', () => {
  const a = over => edgeAlphas({ mode: 'normal', opacity: 0.8, appear: 1, ...over });
  assert.equal(EDGE_NORMAL_ALPHA_SCALE_DEFAULT, 0.6);
  assert.deepEqual(a({}), { base: 0.8 * 0.6, emphasis: 0 });
  assert.deepEqual(a({ dim: 0.06 }), { base: 0.8 * 0.6 * 0.06, emphasis: 0 });
  assert.deepEqual(a({ normalScale: 0.3 }), { base: 0.8 * 0.3, emphasis: 0 });
  assert.deepEqual(a({ normalScale: 1 }), { base: 0.8, emphasis: 0 });
  assert.deepEqual(a({ normalScale: 1, dim: 0.06 }), { base: 0.8 * 0.06, emphasis: 0 });
  assert.deepEqual(a({ dim: 1.5 }), { base: 0, emphasis: 1 });
  assert.deepEqual(a({ mode: 'overview', dim: 1.5 }), { base: 0.8, emphasis: 0 });
  assert.deepEqual(a({ mode: 'focus', active: true }), { base: 0, emphasis: 0 });
  assert.deepEqual(a({ mode: 'focus', passed: true }), { base: 0.3, emphasis: 0 });
  assert.deepEqual(a({ mode: 'focus' }), { base: 0.035, emphasis: 0 });
  assert.deepEqual(a({ appear: 0 }), { base: 0, emphasis: 0 });
});

test('focus・overview・選択強調は倍率の影響を受けない', () => {
  for (const normalScale of [0.6, 0.3, 1]) {
    const a = over => edgeAlphas({ mode: 'normal', opacity: 0.8, appear: 1, normalScale, ...over });
    assert.deepEqual(a({ dim: 1.5 }), { base: 0, emphasis: 1 });
    assert.deepEqual(a({ mode: 'overview' }), { base: 0.8, emphasis: 0 });
    assert.deepEqual(a({ mode: 'focus', active: true }), { base: 0, emphasis: 0 });
    assert.deepEqual(a({ mode: 'focus', passed: true }), { base: 0.3, emphasis: 0 });
    assert.deepEqual(a({ mode: 'focus' }), { base: 0.035, emphasis: 0 });
    assert.deepEqual(a({ appear: 0 }), { base: 0, emphasis: 0 });
  }
});

test('地図側の倍率設定: 未指定と不正値は既定値', t => {
  const warn = t.mock.method(console, 'warn', () => {});
  assert.equal(resolveNormalAlphaScale(undefined), 0.6);
  for (const v of [0, 0.4, 1]) assert.equal(resolveNormalAlphaScale(v), v);
  assert.equal(warn.mock.callCount(), 0);
  const invalid = [-0.1, 1.5, '0.5', NaN, Infinity, null];
  for (const v of invalid) assert.equal(resolveNormalAlphaScale(v), 0.6);
  assert.equal(warn.mock.callCount(), invalid.length);
});

test('three r160 のシェーダに目印があり、無ければ例外', () => {
  const out = patchLineShader(fixture.vertexShader, fixture.fragmentShader);
  assert.ok(out.vertexShader.includes('instanceAlpha'));
  assert.ok(out.fragmentShader.includes('alpha * vEdgeAlpha'));
  assert.throws(() => patchLineShader(fixture.vertexShader,
    fixture.fragmentShader.replace('gl_FragColor = vec4( diffuseColor.rgb, alpha );', '')));
});

// app.js は DOM と three.js に依存して読み込めないため、配線はソースで確かめる。
test('app.js は config の倍率を edgeAlphas に渡す', () => {
  const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  assert.match(src, /const EDGE_NORMAL_ALPHA_SCALE = resolveNormalAlphaScale\(CONFIG\.EDGE_NORMAL_ALPHA_SCALE\);/);
  const calls = [...src.matchAll(/edgeAlphas\(\{[\s\S]*?\}\)\);/g)].map(m => m[0]);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /\bnormalScale: EDGE_NORMAL_ALPHA_SCALE,/);
});

test('edgeAlphas は pulse 倍率を base の不透明度へ掛け、1 で頭打ちにする', () => {
  const base = edgeAlphas({ mode: 'normal', opacity: 0.8, appear: 1 });
  const pulsed = edgeAlphas({ mode: 'normal', opacity: 0.8, appear: 1, pulse: 1.6 });
  assert.ok(pulsed.base > base.base);
  assert.equal(pulsed.base, Math.min(0.8 * EDGE_NORMAL_ALPHA_SCALE_DEFAULT * 1.6, 1));
  assert.equal(edgeAlphas({ mode: 'normal', opacity: 0.8, appear: 1, pulse: 3 }).base, 1);
  assert.equal(edgeAlphas({ mode: 'focus', opacity: 0.8, appear: 1, pulse: 1.6 }).base, 0.035);
});
