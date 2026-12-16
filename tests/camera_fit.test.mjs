import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Guide from '../guide.js';

const tall = { width: 390, height: 844, fovY: 55 };
const wide = { width: 1280, height: 720, fovY: 55 };
const phone = { width: 390, height: 722, fovY: 55 };
const DIR = { x: 0, y: 34, z: 128 };

const rnd = (() => { let s = 1; return () => (s = (1664525 * s + 1013904223) % 4294967296) / 4294967296; })();
const cloud = (n, size, extra = {}) => Array.from({ length: n }, () => ({
  x: (rnd() - 0.5) * 2 * size, y: (rnd() - 0.5) * size, z: (rnd() - 0.5) * size, r: 1.5, up: 4.5, ...extra,
}));

// fitsInView とは独立に、球の端と上方余白を投影して確かめる
function inside(points, cam, viewport) {
  const dir = { x: cam.position.x - cam.target.x, y: cam.position.y - cam.target.y, z: cam.position.z - cam.target.z };
  const l = Math.hypot(dir.x, dir.y, dir.z);
  const fl = Math.hypot(dir.x, dir.z);
  const right = { x: dir.z / fl, y: 0, z: -dir.x / fl };
  const v = { x: dir.x / l, y: dir.y / l, z: dir.z / l };
  const up = { x: v.y * right.z - v.z * right.y, y: v.z * right.x - v.x * right.z, z: v.x * right.y - v.y * right.x };
  const move = (p, a, k) => ({ x: p.x + a.x * k, y: p.y + a.y * k, z: p.z + a.z * k });
  return points.every(p => [
    move(p, right, p.r), move(p, right, -p.r), move(p, up, p.up ?? p.r), move(p, up, -p.r),
  ].every(q => {
    const s = Guide.projectToScreen(q, cam, viewport);
    return s.depth > 0 && s.x >= -1e-6 && s.x <= viewport.width + 1e-6
      && s.y >= -1e-6 && s.y <= viewport.height + 1e-6;
  }));
}

test('縦長・横長で全点が収まる', () => {
  const points = cloud(200, 80);
  for (const viewport of [tall, wide]) {
    const cam = Guide.computeFitCamera({ points, viewport });
    assert.ok(inside(points, cam, viewport));
    assert.ok(Guide.fitsInView(points, cam, viewport, 1.08));
  }
  assert.ok(Guide.computeFitCamera({ points, viewport: tall }).distance
    > Guide.computeFitCamera({ points, viewport: wide }).distance);
  assert.deepEqual(Guide.computeFitCamera({ points: [], viewport: tall }),
    Guide.computeOverviewCamera({ positions: [], viewport: tall }));
});

test('orbit はどの方位でも収まる', () => {
  const points = cloud(100, 60);
  const cam = Guide.computeFitCamera({ points, viewport: tall, orbit: true });
  const o = { x: cam.position.x - cam.target.x, y: cam.position.y - cam.target.y, z: cam.position.z - cam.target.z };
  for (let i = 0; i < 100; i++) {
    const a = rnd() * Math.PI * 2;
    const position = {
      x: cam.target.x + o.x * Math.cos(a) + o.z * Math.sin(a),
      y: cam.target.y + o.y,
      z: cam.target.z + o.z * Math.cos(a) - o.x * Math.sin(a),
    };
    assert.ok(inside(points, { position, target: cam.target }, tall));
  }
});

test('中心がずれると収まらないと判定する', () => {
  const points = [{ x: -60, y: 0, z: 0, r: 2 }, { x: 60, y: 0, z: 0, r: 2 }];
  const cam = Guide.computeFitCamera({ points, viewport: wide, margin: 1 });
  const moved = {
    position: { ...cam.position, x: cam.position.x + 6 }, target: { ...cam.target, x: cam.target.x + 6 },
  };
  assert.equal(Guide.fitsInView(points, moved, wide), false);
});

function exact(points, viewport, margin) {
  const target = { x: 0, y: 0, z: 0 };
  const d = Guide.requiredDistance(points, target, DIR, viewport, margin);
  const l = Math.hypot(DIR.x, DIR.y, DIR.z);
  const at = k => ({ position: { x: 0, y: DIR.y / l * d * k, z: DIR.z / l * d * k }, target });
  assert.ok(Guide.fitsInView(points, at(1), viewport, margin));
  assert.equal(Guide.fitsInView(points, at(0.99), viewport, margin), false);
  return d;
}

test('requiredDistance は必要十分', () => {
  const points = cloud(50, 50);
  for (const margin of [1, 1.08]) exact(points, tall, margin);
});

test('ラベル下限（合成の1点）', () => {
  for (const [px, expected] of [[408, 56.6], [184, 25]]) {
    const p = { x: 0, y: 0, z: 0, r: 1, up: 4, labelY: 2.5, labelHalfW: px / 28 };
    const cam = Guide.computeFitCamera({ points: [p], viewport: phone });
    assert.ok(Math.abs(cam.distance - expected) < 1, `${cam.distance}`);
    for (const side of [-1, 1]) {
      const s = Guide.projectToScreen({ x: side * p.labelHalfW, y: 2.5, z: 0 }, cam, phone);
      assert.ok(s.x >= 0 && s.x <= 390);
    }
    for (const margin of [1, 1.08]) exact([p], phone, margin);
    assert.ok(Guide.fitsInView([p], cam, phone));
  }
  const bare = Guide.computeFitCamera({ points: [{ x: 0, y: 0, z: 0, r: 1, up: 4 }], viewport: phone });
  assert.ok(Math.abs(bare.distance - 8.3) < 0.05);
  assert.ok(Guide.projectToScreen({ x: 408 / 28, y: 2.5, z: 0 }, bare, phone).x > 390);
});

test('打ち切りの境界で計算と判定が一致する', () => {
  const p = { x: 27.7966, y: 0, z: 24.6, r: 0.1, up: 0.1, labelY: 0, labelHalfW: 380 / 28 };
  const target = { x: 0, y: 0, z: 0 };
  const dir = { x: 0, y: 0, z: 1 };
  const dCap = (40 / 14) * 722 / (2 * 14 * Math.tan(55 * Math.PI / 360));
  for (const margin of [1, 1.08]) {
    const d = Guide.requiredDistance([p], target, dir, phone, margin);
    assert.ok(Math.abs(d - (p.z + dCap)) < 1e-6 && Math.abs(d - 166.125) < 0.01);
    const cam = k => ({ position: { x: 0, y: 0, z: p.z + dCap * k }, target });
    assert.ok(Guide.fitsInView([p], cam(1), phone, margin));
    assert.ok(Guide.fitsInView([p], cam(1 + 1e-6), phone, margin));
    assert.equal(Guide.fitsInView([p], cam(1 - 1e-6), phone, margin), false);
    const saved = { ...cam(1), mode: 'overview', width: 390, height: 722 };
    assert.equal(Guide.restoreCamera(saved, [p], phone).position, saved.position);
  }
  const right = Guide.projectToScreen({ x: p.x + p.labelHalfW, y: 0, z: p.z },
    { position: { x: 0, y: 0, z: p.z + dCap }, target }, phone).x;
  assert.ok(right > 390 && Math.abs(right - 397.7) < 0.5, `${right}`);
});

test('点の多い全景はラベル幅で変わらない', () => {
  const points = cloud(300, 150);
  const labeled = points.map(p => ({ ...p, labelY: 3, labelHalfW: 8 }));
  assert.equal(Guide.computeFitCamera({ points: labeled, viewport: phone }).distance,
    Guide.computeFitCamera({ points, viewport: phone }).distance);
});

test('追従は広げるだけで、超える点群でも収まる', () => {
  let points = cloud(60, 30);
  const first = Guide.computeFitCamera({ points, viewport: tall, orbit: true });
  const cam = { position: first.position, target: first.target };
  points.push({ x: 120, y: 0, z: 0, r: 2 }, { x: 0, y: -90, z: 40, r: 2 });
  let last = 0;
  for (let f = 0; f < 900; f++) {
    points = points.map(p => ({ ...p, x: p.x * 1.002, y: p.y * 1.002, z: p.z * 1.002 }));
    const a = -0.055 * Math.PI / 180;
    const o = { x: cam.position.x - cam.target.x, y: cam.position.y - cam.target.y, z: cam.position.z - cam.target.z };
    cam.position = {
      x: cam.target.x + o.x * Math.cos(a) + o.z * Math.sin(a),
      y: cam.position.y,
      z: cam.target.z + o.z * Math.cos(a) - o.x * Math.sin(a),
    };
    cam.position = Guide.ensureProvisionalFit(cam, points, tall) ?? cam.position;
    assert.ok(Guide.fitsInView(points, cam, tall));
    const d = Math.hypot(cam.position.x - cam.target.x, cam.position.y - cam.target.y, cam.position.z - cam.target.z);
    assert.ok(d >= last - 1e-9);
    last = d;
  }
  assert.equal(Guide.ensureProvisionalFit(cam, cloud(10, 5), tall), null);
});

test('補間の終点の差し替えは向きを保ち、restore は距離だけ補う', () => {
  const points = cloud(80, 100);
  const anim = { type: 'overview', fitDir: DIR, endPos: { x: 0, y: 1, z: 2 }, endTarget: { x: 0, y: 0, z: 0 } };
  Guide.retargetFitAnim(anim, points, tall);
  assert.ok(Guide.fitsInView(points, { position: anim.endPos, target: anim.endTarget }, tall));
  const restore = { type: 'restore', fitDir: DIR, endPos: { x: 0, y: 0, z: 30 }, endTarget: { x: 0, y: 0, z: 0 } };
  Guide.retargetFitAnim(restore, points, tall);
  assert.deepEqual([restore.endPos.x, restore.endPos.y, restore.endTarget.x], [0, 0, 0]);
  assert.ok(restore.endPos.z > 30);
});

test('カメラ状態の遷移', () => {
  for (const mode of ['auto-provisional', 'auto-settled', 'overview', 'guide-overview', 'guide-focus']) {
    for (const event of ['controls-start', 'node-drag-confirm', 'select-move']) {
      assert.deepEqual(Guide.nextCameraMode(mode, event), { mode: 'manual', dropAnim: true });
    }
  }
  assert.equal(Guide.nextCameraMode('manual', 'overview').mode, 'overview');
  assert.equal(Guide.nextCameraMode('auto-provisional', 'freeze-fit').mode, 'auto-settled');
  assert.equal(Guide.nextCameraMode('overview', 'freeze-fit').mode, 'overview');
  assert.equal(Guide.nextCameraMode('manual', 'freeze-fit').mode, 'manual');
});

test('ガイド終了時の復元', () => {
  const landscape = { width: 844, height: 268, fovY: 55 };
  const points = cloud(100, 80);
  const fit = Guide.computeFitCamera({ points, viewport: landscape });
  const saved = { position: fit.position, target: fit.target, mode: 'overview', width: 844, height: 268 };
  const rotated = Guide.restoreCamera(saved, points, phone);
  assert.equal(Guide.fitsInView(points, saved, phone), false);
  assert.equal(rotated.correction, 'refit');
  assert.ok(Guide.fitsInView(points, rotated, phone));
  assert.equal(Guide.restoreCamera(saved, points, landscape).position, saved.position);
  const grown = [...points, { x: 300, y: 0, z: 0, r: 2 }];
  const extended = Guide.restoreCamera(saved, grown, landscape);
  assert.equal(extended.correction, 'extend');
  assert.equal(extended.target, saved.target);
  assert.ok(Guide.fitsInView(grown, extended, landscape));
  assert.equal(Guide.restoreCamera({ ...saved, mode: 'manual' }, grown, phone).position, saved.position);
});

test('遮蔽はカメラの向きで切り替わる', () => {
  const view = { width: 400, height: 400, fovY: 55 };
  const target = { x: 0, y: 0, z: 0 };
  const occluded = x => {
    const cam = { position: { x, y: 0, z: 25 }, target };
    const a = Guide.projectToScreen(target, cam, view);
    const b = Guide.projectToScreen({ x: 0, y: 0, z: 10 }, cam, view);
    return Guide.isOccludingNode({ x: b.x, y: b.y, r: 2, depth: b.depth },
      { nodes: [{ x: a.x, y: a.y, r: 10, depth: a.depth }] });
  };
  assert.deepEqual([occluded(0), occluded(8), occluded(0)], [true, false, true]);
});
