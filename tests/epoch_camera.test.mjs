import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Guide from '../guide.js';
import { epochCameraGoal, shouldMoveCamera, EPOCH_CAMERA } from '../epoch_camera.js';

const vp = { width: 1280, height: 720, fovY: 55 };
const tall = { width: 360, height: 800, fovY: 55 };
const cur = { position: { x: 0, y: 34, z: 128 }, target: { x: 0, y: 0, z: 0 } };
const pt = (x, y, z, r = 2) => ({ x, y, z, r, up: r + 3, labelY: r + 1.5, labelHalfW: 8 });
const set = [pt(300, -80, 40), pt(320, -60, 20), pt(280, -100, 60), pt(310, -90, -30)];

test('関係ノードが画面内に収まり、注視点がその中心へ移る', () => {
  for (const viewport of [vp, tall]) {
    const g = epochCameraGoal({ points: set, viewport, current: cur });
    assert.ok(Guide.fitsInView(set, { position: g.position, target: g.target }, viewport));
    assert.ok(g.target.x > 250 && g.target.y < -50);
  }
});

test('3D は今の視線方向を保つ', () => {
  const g = epochCameraGoal({ points: set, viewport: vp, current: cur });
  const a = [g.position.x - g.target.x, g.position.y - g.target.y, g.position.z - g.target.z];
  const l = Math.hypot(...a);
  assert.ok(Math.abs(a[1] / l - 34 / Math.hypot(0, 34, 128)) < 1e-9);
});

test('2D は正面寄りの視線で、圧縮後の z で収める', () => {
  const side = { position: { x: 200, y: 10, z: 0 }, target: { x: 0, y: 0, z: 0 } };
  const g = epochCameraGoal({ points: set, viewport: vp, current: side, is2d: true, zRatio: 0.12 });
  const o = { x: g.position.x - g.target.x, y: g.position.y - g.target.y, z: g.position.z - g.target.z };
  const f = EPOCH_CAMERA.front2d;
  assert.ok(Math.abs(o.y / o.z - f.y / f.z) < 1e-9 && o.z > 0);
  const squashed = set.map(p => ({ ...p, z: p.z * 0.12 }));
  assert.ok(Guide.fitsInView(squashed, { position: g.position, target: g.target }, vp));
});

test('1 点だけでも寄りすぎない（下限距離）', () => {
  const g = epochCameraGoal({ points: [pt(10, 10, 10, 1)], viewport: vp, current: cur });
  assert.ok(Math.abs(g.distance - EPOCH_CAMERA.minDistance) < 1e-9);
  const d = Math.hypot(g.position.x - g.target.x, g.position.y - g.target.y, g.position.z - g.target.z);
  assert.ok(Math.abs(d - g.distance) < 1e-6);
});

test('引きすぎている位置からも寄る（拡大方向）', () => {
  const far = { position: { x: 0, y: 340, z: 1280 }, target: { x: 0, y: 0, z: 0 } };
  const near = [pt(0, 0, 0), pt(10, 5, 0)];
  const g = epochCameraGoal({ points: near, viewport: vp, current: far });
  assert.ok(g.distance < 100);
});

test('空集合は動かさない／視線が退化していても落ちない', () => {
  assert.equal(epochCameraGoal({ points: [], viewport: vp, current: cur }), null);
  const same = { position: { x: 1, y: 1, z: 1 }, target: { x: 1, y: 1, z: 1 } };
  assert.ok(epochCameraGoal({ points: set, viewport: vp, current: same }).distance > 0);
});

test('reduced・ガイド中・空集合では動かさない', () => {
  assert.equal(shouldMoveCamera({ reduced: true, guideActive: false, relatedSize: 3 }), false);
  assert.equal(shouldMoveCamera({ reduced: false, guideActive: true, relatedSize: 3 }), false);
  assert.equal(shouldMoveCamera({ reduced: false, guideActive: false, relatedSize: 0 }), false);
  assert.equal(shouldMoveCamera({ reduced: false, guideActive: false, relatedSize: 3 }), true);
});
