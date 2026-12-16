import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { themeVars, contrastRatio, DEFAULT_THEME_VARS } from '../theme.js';
import { edgeAlphas, patchLineShader } from '../edge_style.js';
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
  assert.deepEqual(a({}), { base: 0.8, emphasis: 0 });
  assert.deepEqual(a({ dim: 0.06 }), { base: 0.8 * 0.06, emphasis: 0 });
  assert.deepEqual(a({ dim: 1.5 }), { base: 0, emphasis: 1 });
  assert.deepEqual(a({ mode: 'overview', dim: 1.5 }), { base: 0.8, emphasis: 0 });
  assert.deepEqual(a({ mode: 'focus', active: true }), { base: 0, emphasis: 0 });
  assert.deepEqual(a({ mode: 'focus', passed: true }), { base: 0.3, emphasis: 0 });
  assert.deepEqual(a({ mode: 'focus' }), { base: 0.035, emphasis: 0 });
  assert.deepEqual(a({ appear: 0 }), { base: 0, emphasis: 0 });
});

test('three r160 のシェーダに目印があり、無ければ例外', () => {
  const out = patchLineShader(fixture.vertexShader, fixture.fragmentShader);
  assert.ok(out.vertexShader.includes('instanceAlpha'));
  assert.ok(out.fragmentShader.includes('alpha * vEdgeAlpha'));
  assert.throws(() => patchLineShader(fixture.vertexShader,
    fixture.fragmentShader.replace('gl_FragColor = vec4( diffuseColor.rgb, alpha );', '')));
});
