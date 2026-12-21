import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ERA_SHADE, hexToOklch, oklchToHex, inGamut, shadeRange, shadeColor, eraNodeColors,
} from '../era_shade.js';
import { contrastRatio } from '../theme.js';
import { ciede2000, hexToLab } from './fixtures/ciede2000.mjs';

const PALETTES = JSON.parse(readFileSync(new URL('./fixtures/palettes_2026-12-18.json', import.meta.url)));
const BACKGROUNDS = ['#070a14', '#14100c'];
const STEPS = Array.from({ length: 101 }, (_, i) => i / 100);
const deltaE = (a, b) => ciede2000(hexToLab(a), hexToLab(b));

// 全パレット × 全背景 × 全分野
const CASES = BACKGROUNDS.flatMap(background => Object.entries(PALETTES).flatMap(
  ([map, groups]) => Object.entries(groups).map(([group, hex]) => ({
    name: `${map} ${group} ${hex} on ${background}`, hex, background,
  })),
));

test('CIEDE2000 の実装が Sharma らの参照ペアに一致する', () => {
  const pairs = [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
    [[50, 2.8361, -74.02], [50, 0, -82.7485], 3.4412],
    [[50, -1.3802, -84.2814], [50, 0, -82.7485], 1.0],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.49, -0.001], [50, -2.49, 0.0009], 7.1792],
    [[50, 2.49, -0.001], [50, -2.49, 0.0011], 7.2195],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[50, 2.5, 0], [61, -5, 29], 22.8977],
    [[50, 2.5, 0], [56, -27, -3], 31.903],
    [[50, 2.5, 0], [58, 24, 15], 19.4535],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
    [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  ];
  for (const [a, b, want] of pairs) {
    assert.ok(Math.abs(ciede2000(a, b) - want) < 1e-4, `${a} / ${b}: ${ciede2000(a, b)} != ${want}`);
  }
});

test('OKLCH の往復で色が変わらない', () => {
  for (const { hex } of CASES) assert.equal(oklchToHex(hexToOklch(hex)), hex);
});

// 色相の許容は8bit丸めの分を見込まず、丸め前の C・h が元のままであることで判定する
test('色相と彩度は変えず、明度だけを動かす', () => {
  for (const { name, hex, background } of CASES) {
    const { C, h } = hexToOklch(hex);
    for (const t of [0, 0.5, 1]) {
      const got = shadeColor(hex, t, { background });
      assert.equal(got.hex, oklchToHex({ L: got.L, C, h }), name);
      assert.ok(Math.abs(hexToOklch(got.hex).C - C) <= 0.002, name);
    }
  }
});

test('同じ年代の2分野の色差は 10 以上（元が 10 未満なら元の 0.9 倍以上）', () => {
  const failures = [];
  for (const background of BACKGROUNDS) {
    for (const [map, groups] of Object.entries(PALETTES)) {
      const entries = Object.entries(groups);
      for (const t of [0, 0.5, 1]) {
        const shaded = entries.map(([, hex]) => shadeColor(hex, t, { background }).hex);
        for (let i = 0; i < entries.length; i++) {
          for (let j = i + 1; j < entries.length; j++) {
            const before = deltaE(entries[i][1], entries[j][1]);
            const after = deltaE(shaded[i], shaded[j]);
            if (after < (before >= 10 ? 10 : before * 0.9)) {
              failures.push(`${map} ${background} t=${t} ${entries[i][0]}/${entries[j][0]}: ${before} -> ${after}`);
            }
          }
        }
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('最古の色は背景とのコントラスト比 3:1 以上', () => {
  for (const { name, hex, background } of CASES) {
    const oldest = shadeColor(hex, 0, { background }).hex;
    const floor = Math.min(3, contrastRatio(hex, background));
    assert.ok(contrastRatio(oldest, background) >= floor, name);
  }
});

test('元の色が 3:1 未満の分野は暗くしない', () => {
  const r = shadeRange('#303040', { background: '#070a14' });
  assert.equal(r.Lmin, r.L0);
});

test('年の無いノードは分野色のまま', () => {
  for (const { hex, background } of CASES) assert.equal(shadeColor(hex, null, { background }).hex, hex);
  const groups = { a: 0xa63d40, b: 0xffe45e };
  const nodes = [
    { id: 'old', group: 'a', year: -500 }, { id: 'new', group: 'a', year: 2000 },
    { id: 'null', group: 'a', year: null }, { id: 'undef', group: 'b' }, { id: 'x', group: '?', year: 1 },
  ];
  const got = eraNodeColors(nodes, groups, { background: '#070a14' });
  assert.equal(got.get('null'), groups.a);
  assert.equal(got.get('undef'), groups.b);
  assert.equal(got.get('x'), 0xffffff);
  assert.ok(got.get('old') !== got.get('new'));
});

test('明度は年の順位について狭義に増加し、両端が Lmin・Lmax になる', () => {
  for (const { name, hex, background } of CASES) {
    const { Lmin, Lmax } = shadeRange(hex, { background });
    for (const ts of [[0, 0.25, 0.5, 0.75, 1], STEPS]) {
      const Ls = ts.map(t => shadeColor(hex, t, { background }).L);
      Ls.slice(1).forEach((L, i) => assert.ok(L > Ls[i], `${name} t=${ts[i + 1]}`));
      assert.equal(Ls[0], Lmin);
      assert.ok(Math.abs(Ls.at(-1) - Lmax) < 1e-12);
    }
  }
});

test('どの分野にも 0.03 以上の明度の幅があり、両端に同色の区間が無い', () => {
  for (const { name, hex, background } of CASES) {
    const { Lmin, Lmax } = shadeRange(hex, { background });
    assert.ok(Lmax - Lmin >= 0.03, `${name}: ${Lmax - Lmin}`);
    assert.ok(Lmax - Lmin <= ERA_SHADE.dark + ERA_SHADE.light + 1e-9, name);
    const at = t => shadeColor(hex, t, { background }).hex;
    assert.notEqual(at(0), at(0.25), name);
    assert.notEqual(at(0.75), at(1), name);
  }
});

test('全域が sRGB の色域内', () => {
  for (const { name, hex, background } of CASES) {
    const { C, h } = hexToOklch(hex);
    for (const t of STEPS) {
      const got = shadeColor(hex, t, { background });
      assert.ok(inGamut({ L: got.L, C, h }) && got.hex !== null, `${name} t=${t}`);
    }
  }
});

test('明るくできない色は、最新が元の色になる', () => {
  const r = shadeRange('#ffe45e', { background: '#070a14' });
  assert.equal(r.Lmax, r.L0);
  assert.equal(shadeColor('#ffe45e', 1, { background: '#070a14' }).hex, '#ffe45e');
});
