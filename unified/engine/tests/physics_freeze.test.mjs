import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FREEZE,
  coolingHeat,
  updateCalm,
  needsAnotherFrame,
  createFrameScheduler,
  staticLayout,
  bakedPositions,
  reducedPlacement,
  writeSegment,
  createPerf,
} from '../physics_freeze.js';

// ---- 収束判定 ----

test('updateCalm: 閾値ちょうどは静止とみなして物理時間を1回だけ加算する', () => {
  const r = updateCalm(0, { maxSpeeds: [FREEZE.speedThreshold, FREEZE.speedThreshold], dt: 0.05 });
  assert.equal(r.calm, 0.05);
  assert.equal(r.freeze, false);
});

test('updateCalm: 片方のサブステップだけ閾値を超えてもリセットする', () => {
  assert.deepEqual(updateCalm(0.5, { maxSpeeds: [0.1, 0.5001], dt: 0.016 }), { calm: 0, freeze: false });
  assert.deepEqual(updateCalm(0.5, { maxSpeeds: [0.6, 0.1], dt: 0.016 }), { calm: 0, freeze: false });
});

test('updateCalm: 0.75 秒連続で凍結する（フレーム数ではなく物理時間）', () => {
  let calm = 0;
  let frames = 0;
  let freeze = false;
  while (!freeze) {
    ({ calm, freeze } = updateCalm(calm, { maxSpeeds: [0.2, 0.2], dt: 0.05 }));
    frames++;
    assert.ok(frames < 100);
  }
  assert.equal(frames, 15); // 15 × 0.05 = 0.75
  assert.ok(calm >= FREEZE.holdSec);
});

test('updateCalm: 途中で閾値を超えたら連続時間はゼロからやり直す', () => {
  let s = { calm: 0 };
  for (let i = 0; i < 10; i++) s = updateCalm(s.calm, { maxSpeeds: [0.1, 0.1], dt: 0.05 });
  assert.ok(s.calm > 0.49);
  s = updateCalm(s.calm, { maxSpeeds: [3, 0.1], dt: 0.05 });
  assert.equal(s.calm, 0);
});

test('updateCalm: 対象ゼロ（最大速度 0）は静止として扱う', () => {
  const r = updateCalm(0.74, { maxSpeeds: [0, 0], dt: 0.02 });
  assert.equal(r.freeze, true);
});

test('updateCalm: ドラッグ中・対象集合の変化（interrupted）はリセットし凍結しない', () => {
  assert.deepEqual(updateCalm(0.7, { maxSpeeds: [0, 0], dt: 0.05, interrupted: true }), { calm: 0, freeze: false });
});

test('updateCalm: 休止復帰の dt=0 は連続時間を変えない', () => {
  assert.deepEqual(updateCalm(0.3, { maxSpeeds: [0.1, 0.1], dt: 0 }), { calm: 0.3, freeze: false });
});

test('updateCalm: NaN 速度は静止とみなさない', () => {
  assert.equal(updateCalm(0.5, { maxSpeeds: [NaN, 0], dt: 0.05 }).calm, 0);
});

test('needsAnotherFrame: どれか1つでも続いていれば継続、全部止まれば休止', () => {
  assert.equal(needsAnotherFrame({}), false);
  for (const k of ['physicsRunning', 'cameraAnimating', 'autoRotating', 'appearPending', 'introAnimating', 'guideClockRunning', 'epochPulsing', 'bloomAnimating', 'edgeFlowing', 'focusFading', 'lineageAnimating']) {
    assert.equal(needsAnotherFrame({ [k]: true }), true, k);
  }
});

// ---- フレーム予約 ----

function fakeRaf() {
  const queue = new Map();
  let next = 1;
  let now = 0;
  return {
    requestFrame(cb) { const h = next++; queue.set(h, cb); return h; },
    cancelFrame(h) { queue.delete(h); },
    get size() { return queue.size; },
    flush(ms = 16) {
      now += ms;
      const cbs = [...queue.values()];
      queue.clear();
      for (const cb of cbs) cb(now);
    },
  };
}

test('scheduler: 複数の描画要求は1件の予約にまとまる', () => {
  const raf = fakeRaf();
  const sch = createFrameScheduler(raf);
  let frames = 0;
  sch.setFrame((dt, take) => { frames++; take(); return false; });
  sch.invalidate(); sch.invalidate(); sch.invalidate();
  assert.equal(raf.size, 1);
  raf.flush();
  assert.equal(frames, 1);
  assert.equal(sch.scheduled, false); // 最後のフレームを描いた後は予約が残らない
  assert.equal(raf.size, 0);
});

test('scheduler: 継続中は1件ずつ予約し、止まったら次の初回 dt は 0', () => {
  const raf = fakeRaf();
  const sch = createFrameScheduler(raf);
  const dts = [];
  let remaining = 3;
  sch.setFrame((dt, take) => { take(); dts.push(dt); return --remaining > 0; });
  sch.invalidate();
  raf.flush(16); raf.flush(16); raf.flush(16);
  assert.deepEqual(dts.map(d => Math.round(d * 1000)), [0, 16, 16]);
  assert.equal(sch.scheduled, false);
  raf.flush(5000); // 休止中は何も走らない
  assert.equal(dts.length, 3);
  remaining = 1;
  sch.invalidate();
  raf.flush(16);
  assert.equal(dts[3], 0); // 休止後の再開初回は差分ゼロ
});

test('scheduler: 描画前の要求は当該フレームにまとまり、描画後の要求は次フレームを予約する', () => {
  const raf = fakeRaf();
  const sch = createFrameScheduler(raf);
  let mode = 'before';
  let frames = 0;
  sch.setFrame((dt, take) => {
    frames++;
    if (mode === 'before') sch.invalidate();
    const dirty = take();
    assert.equal(dirty, true);
    if (mode === 'after') sch.invalidate();
    mode = 'none';
    return false;
  });
  sch.invalidate();
  raf.flush();
  assert.equal(sch.scheduled, false);
  mode = 'after';
  sch.invalidate();
  raf.flush();
  assert.equal(sch.scheduled, true);
  assert.equal(frames, 2);
});

test('scheduler: タブ非表示で予約を解除し、復帰時は時計をリセットして再描画する', () => {
  const raf = fakeRaf();
  let hidden = false;
  const sch = createFrameScheduler({ ...raf, requestFrame: raf.requestFrame, cancelFrame: raf.cancelFrame, isHidden: () => hidden });
  const dts = [];
  sch.setFrame((dt, take) => { take(); dts.push(dt); return true; });
  sch.invalidate();
  raf.flush(16); raf.flush(16);
  hidden = true;
  sch.suspend();
  assert.equal(sch.scheduled, false);
  sch.invalidate(); // 非表示中の要求は予約しない
  assert.equal(sch.scheduled, false);
  hidden = false;
  sch.resume();
  raf.flush(10000);
  assert.equal(dts.at(-1), 0);
});

// ---- 静止配置 ----

function nearestSpacing(points) {
  let min = Infinity;
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const a = points[i], b = points[j];
      min = Math.min(min, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
    }
  }
  return min;
}
function meanNearest(points) {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    let m = Infinity;
    for (let j = 0; j < points.length; j++) {
      if (i === j) continue;
      const a = points[i], b = points[j];
      m = Math.min(m, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
    }
    sum += m;
  }
  return sum / points.length;
}

test('staticLayout: 単独ノードは分野中心、中心のない分野は原点の周り', () => {
  const centers = new Map([['A', { x: 52, y: 0, z: 0 }], ['B', { x: -52, y: 0, z: 0 }]]);
  const nodes = [{ id: 'a1', group: 'A' }, { id: 'x1', group: 'none' }, { id: 'x2', group: 'none' }];
  const out = staticLayout(nodes, centers);
  assert.deepEqual(out.get('a1'), { x: 52, y: 0, z: 0 });
  for (const id of ['x1', 'x2']) {
    const p = out.get(id);
    assert.ok(Math.hypot(p.x, p.y, p.z) < 52 * 0.45);
  }
  assert.equal(out.size, 3);
});

test('staticLayout: ノード数の多い分野でも間隔が狭くならない（密度一定）', () => {
  const centers = new Map([['S', { x: 0, y: 0, z: 0 }], ['L', { x: 500, y: 0, z: 0 }]]);
  const mk = (g, n) => Array.from({ length: n }, (_, i) => ({ id: `${g}${i}`, group: g }));
  const out = staticLayout([...mk('S', 10), ...mk('L', 140)], centers);
  const small = [...out].filter(([id]) => id.startsWith('S')).map(([, p]) => p);
  const large = [...out].filter(([id]) => id.startsWith('L')).map(([, p]) => p);
  const ms = meanNearest(small), ml = meanNearest(large);
  // 球面に並べて R∝∛n とした場合は約 35% 狭くなる。体積充填では同程度に保つ
  assert.ok(ml > ms * 0.8, `small=${ms.toFixed(2)} large=${ml.toFixed(2)}`);
  assert.ok(nearestSpacing(large) > 1.5, `min spacing ${nearestSpacing(large)}`);
});

function centroid(points) {
  const c = { x: 0, y: 0, z: 0 };
  for (const p of points) { c.x += p.x; c.y += p.y; c.z += p.z; }
  return { x: c.x / points.length, y: c.y / points.length, z: c.z / points.length };
}

test('staticLayout: 大きな分野でも分野どうしが重ならない（中心を遠ざける）', () => {
  const centers = new Map([
    ['A', { x: 0, y: 52, z: 0 }],
    ['B', { x: 45, y: -26, z: 0 }],
    ['C', { x: -45, y: -26, z: 0 }],
  ]);
  const nodes = [];
  for (const [g, n] of [['A', 208], ['B', 158], ['C', 53]]) for (let i = 0; i < n; i++) nodes.push({ id: `${g}${i}`, group: g });
  const out = staticLayout(nodes, centers);
  const byGroup = g => nodes.filter(n => n.group === g).map(n => out.get(n.id));
  const cs = ['A', 'B', 'C'].map(g => ({ g, c: centroid(byGroup(g)) }));
  let minCentroidDist = Infinity;
  for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
    const a = cs[i].c, b = cs[j].c;
    minCentroidDist = Math.min(minCentroidDist, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
  }
  for (const { g, c } of cs) {
    for (const p of byGroup(g)) {
      assert.ok(Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z) < minCentroidDist / 2, g);
    }
  }
  // 小さな地図では中心を動かさない（縮めもしない）
  const small = staticLayout([{ id: 'a', group: 'A' }, { id: 'b', group: 'B' }], centers);
  assert.deepEqual(small.get('a'), { x: 0, y: 52, z: 0 });
});

test('staticLayout: 方向が半径の順序と偏らない（内側と外側で重心が中心付近）', () => {
  const centers = new Map([['A', { x: 0, y: 0, z: 0 }]]);
  const nodes = Array.from({ length: 120 }, (_, i) => ({ id: `n${i}`, group: 'A' }));
  const pts = [...staticLayout(nodes, centers).values()];
  for (const half of [pts.slice(0, 60), pts.slice(60)]) {
    const cy = half.reduce((s, p) => s + p.y, 0) / half.length;
    const cx = half.reduce((s, p) => s + p.x, 0) / half.length;
    assert.ok(Math.abs(cy) < 3 && Math.abs(cx) < 3, `centroid ${cx.toFixed(2)},${cy.toFixed(2)}`);
  }
});

test('staticLayout: 決定的（同じ入力で同じ座標）', () => {
  const centers = new Map([['A', { x: 1, y: 2, z: 3 }]]);
  const nodes = Array.from({ length: 30 }, (_, i) => ({ id: `n${i}`, group: 'A' }));
  assert.deepEqual(staticLayout(nodes, centers), staticLayout(nodes, centers));
});

// ---- 辺バッファ ----

test('writeSegment: 位置と距離を直接書き、変化した配列だけを報告する', () => {
  const posArr = new Float32Array(6);
  const dist = new Float32Array(2);
  const a = { x: 0, y: 0, z: 0 }, b = { x: 3, y: 4, z: 0 };
  assert.deepEqual(writeSegment(posArr, dist, a, b), { posChanged: true, distChanged: true });
  assert.deepEqual([...posArr], [0, 0, 0, 3, 4, 0]);
  assert.deepEqual([...dist], [0, 5]);
  // 同じ座標では何も変えない（needsUpdate を立てない）
  assert.deepEqual(writeSegment(posArr, dist, a, b), { posChanged: false, distChanged: false });
  // 平行移動は位置だけ変わり距離は変わらない
  assert.deepEqual(writeSegment(posArr, dist, { x: 1, y: 0, z: 0 }, { x: 4, y: 4, z: 0 }), { posChanged: true, distChanged: false });
  // 実線（距離属性なし）
  assert.deepEqual(writeSegment(posArr, null, a, b), { posChanged: true, distChanged: false });
});

test('writeSegment: Float32 で同値になる微小差は変化とみなさない', () => {
  const posArr = new Float32Array([0.1, 0, 0, 1, 1, 1]);
  const r = writeSegment(posArr, null, { x: 0.1, y: 0, z: 0 }, { x: 1, y: 1, z: 1 });
  assert.equal(r.posChanged, false);
});

// ---- 計測カウンタ ----

test('createPerf: 無効時は no-op、有効時は累積して差分を取れる', () => {
  const off = createPerf(false);
  off.count('x'); off.mark('y'); off.speed(1);
  assert.equal(off.snapshot(), null);

  let t = 0;
  const on = createPerf(true, () => t);
  on.count('render'); on.count('render'); on.count('stepPhysics', 2);
  t = 100; on.mark('freeze'); on.speed(0.3);
  const s = on.snapshot({ scheduled: false });
  assert.deepEqual(s.counters, { render: 2, stepPhysics: 2 });
  assert.deepEqual(s.marks, { freeze: [100] });
  assert.equal(s.scheduled, false);
  on.count('render');
  assert.equal(s.counters.render, 2); // スナップショットはコピー
});

// ---- 冷却 ----

test('coolingHeat: 開始までは 1、その後は単調に 0 へ近づく', () => {
  assert.equal(coolingHeat(0), 1);
  assert.equal(coolingHeat(FREEZE.coolStartSec), 1);
  const a = coolingHeat(FREEZE.coolStartSec + 1);
  const b = coolingHeat(FREEZE.coolStartSec + 5);
  assert.ok(a < 1 && b < a && b > 0);
  assert.ok(Math.abs(coolingHeat(FREEZE.coolStartSec + FREEZE.coolTauSec) - Math.exp(-1)) < 1e-12);
});

// ---- 動きを減らす設定への切替時の置き直し ----

function placementFixture() {
  // 分野 A に 6 件、B に 2 件。A0〜A4 と B0 は収束済みで散らばっている。
  const nodes = [
    ...Array.from({ length: 6 }, (_, i) => ({ id: `A${i}`, group: 'A' })),
    { id: 'B0', group: 'B' }, { id: 'B1', group: 'B' },
  ];
  const edges = [{ s: 'A5', t: 'A0' }, { s: 'A5', t: 'A1' }, { s: 'A0', t: 'A1' }];
  const positions = new Map([
    ['A0', { x: 40, y: 0, z: 0 }], ['A1', { x: 60, y: 0, z: 0 }], ['A2', { x: 50, y: 20, z: 0 }],
    ['A3', { x: 50, y: -20, z: 0 }], ['A4', { x: 50, y: 0, z: 20 }], ['A5', { x: 0.5, y: 0.2, z: -0.3 }],
    ['B0', { x: -50, y: 0, z: 0 }], ['B1', { x: 0.1, y: -0.4, z: 0.2 }],
  ]);
  const staticPos = new Map(nodes.map((n, i) => [n.id, { x: 100 + i, y: 0, z: 0 }]));
  return { nodes, edges, positions, staticPos };
}

test('reducedPlacement: 未収束がなければ何もしない', () => {
  const f = placementFixture();
  const r = reducedPlacement({ ...f, settled: new Set(f.nodes.map(n => n.id)), isVisible: () => true });
  assert.equal(r.mode, 'none');
  assert.equal(r.moves.size, 0);
});

test('reducedPlacement: 表示中の半分以上が未収束なら全体を静止配置にする（年代を大きく進めた直後）', () => {
  const f = placementFixture();
  const r = reducedPlacement({ ...f, settled: new Set(['A0', 'A1', 'A2']), isVisible: () => true });
  assert.equal(r.mode, 'full');
  assert.equal(r.moves.size, f.nodes.length);
  assert.deepEqual(r.moves.get('A5'), f.staticPos.get('A5'));
});

test('reducedPlacement: 起動直後（収束済みなし）は全体を静止配置にする', () => {
  const f = placementFixture();
  assert.equal(reducedPlacement({ ...f, settled: new Set(), isVisible: () => true }).mode, 'full');
});

test('reducedPlacement: 少数の出現直後ノードだけを、収束済みの隣接ノード／分野の近くに置く', () => {
  const f = placementFixture();
  const settled = new Set(['A0', 'A1', 'A2', 'A3', 'A4', 'B0']);
  const r = reducedPlacement({ ...f, settled, isVisible: () => true, offset: 6 });
  assert.equal(r.mode, 'partial');
  assert.deepEqual([...r.moves.keys()].sort(), ['A5', 'B1']);
  // A5 は隣接する A0・A1 の重心 (50,0,0) から offset だけ離れた位置
  const a5 = r.moves.get('A5');
  assert.ok(Math.abs(Math.hypot(a5.x - 50, a5.y, a5.z) - 6) < 1e-9);
  // B1 は隣接がないので分野 B の収束済みノード B0 の近く
  const b1 = r.moves.get('B1');
  assert.ok(Math.abs(Math.hypot(b1.x + 50, b1.y, b1.z) - 6) < 1e-9);
  // 収束済みノードは動かさない
  for (const id of settled) assert.ok(!r.moves.has(id));
  // 原点付近（出現直後の座標）から離れている
  for (const p of r.moves.values()) assert.ok(Math.hypot(p.x, p.y, p.z) > 30);
});

test('reducedPlacement: 非表示の未収束ノードも置き直し、手がかりがなければ静止配置の座標を使う', () => {
  const f = placementFixture();
  const nodes = [...f.nodes, { id: 'C0', group: 'C' }];
  const staticPos = new Map([...f.staticPos, ['C0', { x: 0, y: 90, z: 0 }]]);
  const positions = new Map([...f.positions, ['C0', { x: 0, y: 0, z: 0 }]]);
  const settled = new Set(['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'B0', 'B1']);
  const r = reducedPlacement({ nodes, edges: f.edges, positions, staticPos, settled, isVisible: id => id !== 'C0' });
  assert.equal(r.mode, 'partial');
  assert.deepEqual(r.moves.get('C0'), { x: 0, y: 90, z: 0 });
});

test('reducedPlacement: 表示中の少数だけが収束済みでも、非表示を含めて半数以上が未収束なら全体を静止配置にする', () => {
  // 様式マップの再現：最初の収束前に年代を最小へ戻し、表示中の3件だけで凍結した状態
  const nodes = Array.from({ length: 423 }, (_, i) => ({ id: `n${i}`, group: i < 162 ? '絵画' : '建築' }));
  const positions = new Map(nodes.map(n => [n.id, { x: 0.1, y: 0.2, z: 0.3 }]));
  const staticPos = new Map(nodes.map((n, i) => [n.id, { x: i, y: 0, z: 0 }]));
  const settled = new Set(['n0', 'n1', 'n2']);
  const r = reducedPlacement({ nodes, edges: [], positions, settled, isVisible: id => settled.has(id), staticPos });
  assert.equal(r.mode, 'full');
});

function minPairwise(points) {
  let min = Infinity;
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const a = points[i], b = points[j];
      min = Math.min(min, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
    }
  }
  return min;
}

test('reducedPlacement: 同じ基点を使う多数の未収束ノードは重ならないよう件数に応じて散らす', () => {
  // 収束済み: 分野 A 100件と分野 B 1件。未収束: 分野 B 40件（隣接なし・非表示）→ partial で B0 を基点にする
  const nodes = [
    ...Array.from({ length: 100 }, (_, i) => ({ id: `A${i}`, group: 'A' })),
    ...Array.from({ length: 41 }, (_, i) => ({ id: `B${i}`, group: 'B' })),
  ];
  const positions = new Map(nodes.map((n, i) => [n.id, n.group === 'A' ? { x: 50 + (i % 10) * 8, y: Math.floor(i / 10) * 8, z: 0 } : { x: 0, y: 0, z: 0 }]));
  positions.set('B0', { x: -60, y: 0, z: 0 });
  const staticPos = new Map(nodes.map(n => [n.id, { x: 0, y: 0, z: 0 }]));
  const settled = new Set([...nodes.filter(n => n.group === 'A').map(n => n.id), 'B0']);
  const r = reducedPlacement({ nodes, edges: [], positions, settled, isVisible: id => settled.has(id), staticPos, offset: 6 });
  assert.equal(r.mode, 'partial');
  assert.equal(r.moves.size, 40);
  const placed = [...r.moves.values()];
  assert.ok(minPairwise([...placed, { x: -60, y: 0, z: 0 }]) > 4, `min ${minPairwise(placed)}`);
  // 全体は基点の近くに収まる（半径 offset·∛k + 余裕）
  for (const p of placed) assert.ok(Math.hypot(p.x + 60, p.y, p.z) <= 6 * Math.cbrt(40) + 1e-9);
  // 収束済みは動かさない
  for (const id of settled) assert.ok(!r.moves.has(id));
});

test('bakedPositions: 全ノードに有限の座標があれば Map を返す', () => {
  const m = bakedPositions([{ id: 'A', x: 1, y: -2, z: 3.5 }, { id: 'B', x: 0, y: 0, z: 0 }]);
  assert.equal(m.size, 2);
  assert.deepEqual(m.get('A'), { x: 1, y: -2, z: 3.5 });
});

test('bakedPositions: 1件でも座標が欠ければ null', () => {
  assert.equal(bakedPositions([{ id: 'A', x: 1, y: 2, z: 3 }, { id: 'B', x: 1, y: 2 }]), null);
});

test('bakedPositions: 非数値・非有限の座標があれば null', () => {
  assert.equal(bakedPositions([{ id: 'A', x: NaN, y: 0, z: 0 }]), null);
  assert.equal(bakedPositions([{ id: 'A', x: Infinity, y: 0, z: 0 }]), null);
  assert.equal(bakedPositions([{ id: 'A', x: '1', y: 0, z: 0 }]), null);
});

test('bakedPositions: 空・非配列は null', () => {
  assert.equal(bakedPositions([]), null);
  assert.equal(bakedPositions(null), null);
  assert.equal(bakedPositions(undefined), null);
});

test('staticLayout: keyOf を渡すとそのキーで中心を引く', () => {
  const centers = new Map([['a', { x: 100, y: 0, z: 0 }], ['b', { x: -100, y: 0, z: 0 }]]);
  const nodes = [
    { id: 'N1', group: 'G', map: 'a' },
    { id: 'N2', group: 'G', map: 'b' },
    { id: 'N3', group: 'G', map: 'zzz' },
  ];
  const out = staticLayout(nodes, centers, { keyOf: n => (centers.has(n.map) ? n.map : null) });
  assert.ok(out.get('N1').x > 50);
  assert.ok(out.get('N2').x < -50);
  assert.ok(Math.abs(out.get('N3').x) < 50); // 中心のないキーは原点の周り
});
