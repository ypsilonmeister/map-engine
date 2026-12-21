import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Guide from '../guide.js';
import { epochCameraGoal, shouldMoveCamera, isCenterOffscreen, shouldRefitEpoch, shouldCancelAnimOnEpochClose, EPOCH_CAMERA } from '../epoch_camera.js';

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

test('全景が大きいときは、単独ノードでも全景比の下限までしか寄らない', () => {
  const one = [pt(10, 10, 10, 1)];
  const g = epochCameraGoal({ points: one, viewport: vp, current: cur, overviewDistance: 300 });
  assert.ok(Math.abs(g.distance - 300 * EPOCH_CAMERA.minOverviewRatio) < 1e-9);
  // 全景が小さいときは従来の下限が効く
  const g2 = epochCameraGoal({ points: one, viewport: vp, current: cur, overviewDistance: 40 });
  assert.ok(Math.abs(g2.distance - EPOCH_CAMERA.minDistance) < 1e-9);
  // 集合自体が大きいときは下限に触らない
  const g3 = epochCameraGoal({ points: set, viewport: vp, current: cur, overviewDistance: 100 });
  const g4 = epochCameraGoal({ points: set, viewport: vp, current: cur });
  assert.ok(Math.abs(g3.distance - g4.distance) < 1e-9);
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

// ---- 到着後の寄せ直し（#52 レビュー指摘 1） ----
const camOf = g => ({ position: g.position, target: g.target });
const base = { cardOpen: true, hasPulse: true, touched: false, reduced: false, guideActive: false, animating: false };

test('isCenterOffscreen: 画面内は false、上下左右・背面は true', () => {
  const g = epochCameraGoal({ points: set, viewport: tall, current: cur });
  assert.equal(isCenterOffscreen(set[0], camOf(g), tall), false);
  assert.equal(isCenterOffscreen({ x: 300, y: -5000, z: 40 }, camOf(g), tall), true);
  assert.equal(isCenterOffscreen({ x: 99999, y: -80, z: 40 }, camOf(g), tall), true);
  const behind = { x: g.position.x * 2 - g.target.x, y: g.position.y * 2 - g.target.y, z: g.position.z * 2 - g.target.z };
  assert.equal(isCenterOffscreen(behind, camOf(g), tall), true);
});

test('shouldRefitEpoch: 画面外のときだけ、条件が揃えば true', () => {
  assert.equal(shouldRefitEpoch({ ...base, offscreen: true }), true);
  assert.equal(shouldRefitEpoch({ ...base, offscreen: false }), false); // 画面内の間は止まったまま
  for (const k of ['touched', 'reduced', 'guideActive', 'animating']) {
    assert.equal(shouldRefitEpoch({ ...base, [k]: true, offscreen: true }), false, k);
  }
  assert.equal(shouldRefitEpoch({ ...base, cardOpen: false, offscreen: true }), false); // 閉じたら止まる
  assert.equal(shouldRefitEpoch({ ...base, hasPulse: false, offscreen: true }), false);
});

test('再生経路の回帰: 到着で収める→物理で主役が流れる→画面外で寄せ直し→再び収まる', () => {
  const main = { ...pt(300, -80, 40) };
  const related = [main, pt(320, -60, 20), pt(280, -100, 60), pt(310, -90, -30)];
  const arrive = epochCameraGoal({ points: related, viewport: tall, current: cur });
  let camera = camOf(arrive);
  const decide = (center, touched = false) => shouldRefitEpoch({
    ...base, touched, offscreen: isCenterOffscreen(center, camera, tall),
  });
  assert.equal(decide(main), false); // 到着直後は画面内、動かさない
  // 物理で主役が画面の外まで流れる（レビュー実測: 画面下へ外れた）
  const drifted = { ...main, y: main.y - 400 };
  assert.equal(decide(drifted), true);
  assert.equal(decide(drifted, true), false); // 手動操作済みなら寄せ直さない
  // 到着時に固定した集合（点の数は同じ）の現在位置で目標を取り直す
  const moved = related.map(p => (p === main ? drifted : p));
  const refit = epochCameraGoal({ points: moved, viewport: tall, current: camera });
  assert.ok(Guide.fitsInView(moved, camOf(refit), tall));
  camera = camOf(refit);
  assert.equal(isCenterOffscreen(drifted, camera, tall), false);
  assert.equal(decide(drifted), false); // 収まったので止まる（連続追随しない）
});

test('カードを閉じたらエポック由来の移動だけが止まる（寄せ直し途中で閉じても滑らない）', () => {
  assert.equal(shouldCancelAnimOnEpochClose('epoch'), true);
  // 他の由来の移動は、カードを閉じても触らない
  assert.equal(shouldCancelAnimOnEpochClose('focus'), false);
  assert.equal(shouldCancelAnimOnEpochClose('overview'), false);
  assert.equal(shouldCancelAnimOnEpochClose('restore'), false);
  assert.equal(shouldCancelAnimOnEpochClose('hist'), false);
  assert.equal(shouldCancelAnimOnEpochClose(null), false);
});
