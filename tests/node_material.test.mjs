import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_MATERIAL, MATERIAL_PRESETS, resolveMaterial } from '../node_material.js';
import { shadeColor } from '../era_shade.js';
import { ciede2000, hexToLab } from './fixtures/ciede2000.mjs';
import { shadedHex } from './fixtures/sphere_shade.mjs';

const PALETTES = JSON.parse(readFileSync(new URL('./fixtures/palettes_2026-12-18.json', import.meta.url)));
const APP = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const standard = MATERIAL_PRESETS[DEFAULT_MATERIAL];
const others = Object.entries(MATERIAL_PRESETS).filter(([name]) => name !== DEFAULT_MATERIAL);
const deltaE = (a, b) => ciede2000(hexToLab(a), hexToLab(b));

test('指定なしは現行値の standard', () => {
  for (const spec of [undefined, null]) {
    assert.deepEqual(resolveMaterial(spec), { name: 'standard', value: standard, reason: null });
  }
  assert.deepEqual(standard, {
    roughness: 0.32, metalness: 0.15, emissive: 1, flatShading: false, glow: 1,
    glowStops: [[0, 0.55], [0.35, 0.16], [1, 0]],
  });
});

test('名前で選べる', () => {
  for (const [name, value] of Object.entries(MATERIAL_PRESETS)) {
    assert.deepEqual(resolveMaterial(name), { name, value, reason: null });
  }
});

test('未知の指定は理由を付けて standard にする', () => {
  for (const spec of ['wood', '', 'toString', '__proto__', 1, {}, ['stone']]) {
    const got = resolveMaterial(spec);
    assert.equal(got.name, 'standard', String(spec));
    assert.equal(got.value, standard);
    assert.match(got.reason, /unknown material preset/);
  }
});

test('どのプリセットも現行と違う見た目を持ち、値は three.js が受ける範囲', () => {
  for (const [name, m] of others) {
    assert.notDeepEqual(m, standard, name);
    assert.ok(m.roughness >= 0 && m.roughness <= 1 && m.metalness >= 0 && m.metalness <= 1, name);
    assert.ok(m.emissive > 0 && m.glow > 0, name);
    const stops = m.glowStops.map(([at]) => at);
    assert.deepEqual(stops, [...stops].sort((a, b) => a - b), name);
    assert.deepEqual([stops[0], stops.at(-1), m.glowStops.at(-1)[1]], [0, 1, 0], name);
  }
});

// Issue #11 の色差の物差し（CIEDE2000）を、陰影を付けた球の平均色に当てる。
// #11 の下限（10 以上 / 0.9 倍以上）より強く、どの組も現行より近づかないことを求める
test('どの2分野の色差も現行の材質より小さくならない', () => {
  const failures = [];
  for (const [map, groups] of Object.entries(PALETTES)) {
    for (const t of [null, 0, 0.5, 1]) { // 素の分野色と、年代の明暗の最古・中央・最新
      const hexes = Object.values(groups)
        .map(hex => (t === null ? hex : shadeColor(hex, t, { background: '#070a14' }).hex));
      const before = hexes.map(h => shadedHex(h, standard));
      for (const [name, m] of others) {
        const after = hexes.map(h => shadedHex(h, m));
        for (let i = 0; i < hexes.length; i++) {
          for (let j = i + 1; j < hexes.length; j++) {
            const was = deltaE(before[i], before[j]);
            const is = deltaE(after[i], after[j]);
            if (is < was) failures.push(`${name} ${map} t=${t} ${i}/${j}: ${was} -> ${is}`);
          }
        }
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('毎フレームの描画は材質の指定を参照しない', () => {
  const frame = APP.slice(APP.indexOf('// 7. ノード描画更新'));
  assert.ok(frame.length < APP.length / 2);
  assert.doesNotMatch(frame, /(?<![.\w])material\b/);
});
