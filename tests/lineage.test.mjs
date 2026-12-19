import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import {
  LINEAGE_MAX_DEPTH, LINEAGE_STEP_SEC, LINEAGE_FADE_SEC, LINEAGE_DIM_OPACITY,
  resolveLineageTypes, hasLineageEdge, lineagePaths, lineageDuration, lineageLevel,
  lineageNodeFactor, lineageEdgeAlphas, advanceLineage, lineageNeedsFrame,
  createLineageView, rebuildLineageView,
} from '../lineage.js';
import { FOCUS_DIM_OPACITY } from '../focus_dim.js';
import { edgeAlphas } from '../edge_style.js';
import { createFrameScheduler, needsAnotherFrame } from '../physics_freeze.js';
import {
  layoutLabels, createLabelStore, createReleaseMemory, createLineageLabelMemory, TIER,
} from '../label_layout.js';

const E = (s, t, type = 'L') => ({ s, t, type });
const TYPES = new Set(['L']);
const graph = [
  E('A', 'B'), E('A', 'C'), E('B', 'D'), E('C', 'D'), E('D', 'E'), E('E', 'F'), E('F', 'D'),
  E('P', 'A'), E('Q', 'P'), E('A', 'Z', 'X'), E('R', 'B'),
];
const key = e => `${e.s}→${e.t}`;

test('1/2 分岐・合流・循環・上流の抽出（向きの転換と対象外の種類は入らない）', () => {
  const r = lineagePaths('A', graph, TYPES);
  assert.deepEqual(Object.fromEntries(r.nodes), { A: 0, B: 1, C: 1, D: 2, E: 3, F: 4, P: 1, Q: 2 });
  assert.deepEqual([...r.edges].map(key).sort(),
    ['A→B', 'A→C', 'B→D', 'C→D', 'D→E', 'E→F', 'P→A', 'Q→P'].sort());
  assert.equal(r.maxDepth, 4);
});

test('3 自己ループ・2点の循環でも止まり、各ノードは1回', () => {
  const r = lineagePaths('A', [...graph, E('A', 'A')], TYPES);
  assert.equal(r.nodes.size, 8);
  const r2 = lineagePaths('A', [E('A', 'B'), E('B', 'A')], TYPES);
  assert.deepEqual(Object.fromEntries(r2.nodes), { A: 0, B: 1 });
  assert.equal(r2.edges.size, 2); // A→B は下流、B→A は上流の最短経路
});

test('4 深さの上限は方向ごと', () => {
  const chain = Array.from({ length: 10 }, (_, i) => E(`N${i}`, `N${i + 1}`));
  assert.equal(lineagePaths('N5', chain, TYPES).nodes.size, 11);
  const r0 = lineagePaths('N0', chain, TYPES);
  assert.ok(r0.nodes.has('N6') && !r0.nodes.has('N7'));
});

function star() {
  const edges = [];
  const deg = new Map();
  for (let i = 0; i < 50; i++) {
    const a = `a${String(i).padStart(2, '0')}`;
    edges.push(E('S', a));
    for (const j of [0]) edges.push(E(a, `b${String(i).padStart(2, '0')}`));
  }
  for (const e of edges) { deg.set(e.s, (deg.get(e.s) ?? 0) + 1); deg.set(e.t, (deg.get(e.t) ?? 0) + 1); }
  // b の次数に差をつける: b00..b09 に追加の辺（対象外の種類）で次数を上げる
  for (let i = 0; i < 10; i++) deg.set(`b${String(i).padStart(2, '0')}`, 5);
  return { edges, degree: id => deg.get(id) ?? 0 };
}

test('5/6 最大80個: 近い段→次数→id、つながったまま', () => {
  const { edges, degree } = star();
  const r = lineagePaths('S', edges, TYPES, { degree });
  assert.equal(r.nodes.size, 80);
  assert.equal(r.truncated, true);
  const lv2 = [...r.nodes].filter(([, d]) => d === 2).map(([id]) => id).sort();
  assert.equal(lv2.length, 29);
  assert.deepEqual(lv2.slice(0, 10), Array.from({ length: 10 }, (_, i) => `b${String(i).padStart(2, '0')}`));
  assert.equal(lv2[10], 'b10');
  for (const [id, d] of r.nodes) {
    if (d === 0) continue;
    assert.ok([...r.edges].some(e => e.t === id && r.nodes.get(e.s) === d - 1), id);
  }
});

test('7 種類の設定', () => {
  const styles = { L: {}, M: {} };
  assert.equal(resolveLineageTypes(undefined, styles).types, null);
  for (const bad of [[], 'L', [1], null]) {
    const r = resolveLineageTypes(bad, styles);
    assert.equal(r.types, null);
    assert.ok(r.warnings.length);
  }
  const r = resolveLineageTypes(['L', 'nope'], styles);
  assert.deepEqual([...r.types], ['L']);
  assert.equal(r.warnings.length, 1);
  assert.equal(hasLineageEdge('A', graph, TYPES), true);
  assert.equal(hasLineageEdge('Z', graph, TYPES), false);
  assert.equal(hasLineageEdge('A', graph, null), false);
});

test('8/9/10 アニメーションの長さ・順序・reduced', () => {
  assert.ok(lineageDuration(LINEAGE_MAX_DEPTH) <= 2.5);
  for (let d = 0; d <= 6; d++) {
    assert.equal(lineageLevel(d, lineageDuration(6), false), 1);
    assert.equal(lineageLevel(d, d * LINEAGE_STEP_SEC, false), 0);
    assert.equal(lineageLevel(d, 0, true), 1);
  }
  let prev = 0;
  for (let t = 0; t <= 3; t += 0.05) {
    const l = lineageLevel(2, t, false);
    assert.ok(l >= prev);
    prev = l;
    assert.ok(lineageLevel(1, t, false) >= lineageLevel(2, t, false));
  }
  const r = lineagePaths('A', graph, TYPES);
  assert.equal(lineageNeedsFrame(createLineageView(r, true)), false);
  assert.equal(lineageNeedsFrame(createLineageView(r, false)), true);
});

test('11/12 係数と解除', () => {
  const r = lineagePaths('A', graph, TYPES);
  const v = createLineageView(r, false);
  assert.equal(LINEAGE_DIM_OPACITY, FOCUS_DIM_OPACITY);
  assert.equal(lineageNodeFactor(v, 'Z'), FOCUS_DIM_OPACITY);
  assert.equal(lineageNodeFactor(v, 'D'), FOCUS_DIM_OPACITY);
  const done = { ...v, elapsed: v.duration };
  assert.equal(lineageNodeFactor(done, 'D'), 1);
  assert.equal(lineageNodeFactor(null, 'Z'), 1);
  assert.equal(lineageEdgeAlphas(null, graph[0], {}, {}), null);
  assert.equal(lineageEdgeAlphas(v, graph[9], {}, {}), null);
});

test('rebuild は経過秒を保つ', () => {
  const r = lineagePaths('A', graph, TYPES);
  const v = { ...createLineageView(r, false), elapsed: 1 };
  assert.equal(rebuildLineageView(v, r).elapsed, 1);
  assert.equal(rebuildLineageView(v, lineagePaths('P', [E('P', 'A')], TYPES)).elapsed, lineageDuration(1));
});

const chain6 = Array.from({ length: 6 }, (_, i) => E(`N${i}`, `N${i + 1}`));
const base = { mode: 'normal', opacity: 0.8, appear: 1 };

function alphasAt(view, e) {
  const final = edgeAlphas({ ...base, dim: 1.5 });
  const dimmed = edgeAlphas({ ...base, dim: 0.06 });
  return lineageEdgeAlphas(view, e, final, dimmed);
}

test('14 辺の明るさは applyTime なしで経過秒に追従する', () => {
  const r = lineagePaths('N0', chain6, TYPES);
  let view = createLineageView(r, false);
  const e3 = chain6[2]; // 段 3
  assert.equal(r.edgeDepth.get(e3), 3);
  const a0 = alphasAt(view, e3);
  assert.ok(Math.abs(a0.base - 0.0288) < 1e-9);
  assert.equal(a0.emphasis, 0);
  const mid = advanceLineage({ ...view, elapsed: 3 * LINEAGE_STEP_SEC + LINEAGE_FADE_SEC / 2 }, 0, false).view;
  const am = alphasAt(mid, e3);
  assert.ok(am.emphasis > 0 && am.emphasis < 1);
  assert.ok(Math.abs(am.emphasis - 0.5) < 1e-9);
  assert.ok(Math.abs(am.base - 0.0144) < 1e-9);
  view = { ...view, elapsed: view.duration };
  const af = alphasAt(view, e3);
  assert.equal(af.emphasis, 1);
  assert.equal(af.base, 0);
  // 太線に振り分けられる dim で求めている
  assert.ok(edgeAlphas({ ...base, dim: 1.5 }).emphasis > 0);
});

function fakeRaf() {
  const queue = new Map();
  let next = 1; let now = 0;
  return {
    requestFrame(cb) { const h = next++; queue.set(h, cb); return h; },
    cancelFrame(h) { queue.delete(h); },
    get size() { return queue.size; },
    flush(ms = 1000 / 60) {
      now += ms;
      const cbs = [...queue.values()];
      queue.clear();
      for (const cb of cbs) cb(now);
    },
  };
}

function runScheduler(reduced) {
  const raf = fakeRaf();
  const sch = createFrameScheduler(raf);
  const r = lineagePaths('N0', chain6, TYPES);
  let view = createLineageView(r, reduced);
  const drawn = [];
  sch.setFrame((dt, take) => {
    const adv = advanceLineage(view, dt, reduced);
    view = adv.view;
    let dirty = take();
    if (adv.draw) dirty = true;
    if (dirty) drawn.push(view.elapsed);
    return needsAnotherFrame({ lineageAnimating: lineageNeedsFrame(view) });
  });
  sch.invalidate();
  let n = 0;
  while (raf.size && n++ < 1000) raf.flush();
  return { drawn, view, sch };
}

test('15 静止した地図でも描き切って予約を止める', () => {
  const { drawn, view, sch } = runScheduler(false);
  assert.equal(drawn.at(-1), lineageDuration(6));
  assert.equal(view.elapsed, view.duration);
  for (let d = 0; d <= 6; d++) assert.equal(lineageLevel(d, drawn.at(-1), false), 1);
  assert.equal(sch.scheduled, false);
  assert.ok(drawn.length > 100);
});

test('15b 長いフレームがあっても締切の最初のフレームで全段が 1（6段）', () => {
  const raf = fakeRaf();
  const sch = createFrameScheduler(raf);
  let view = createLineageView(lineagePaths('N0', chain6, TYPES), false);
  let wall = 0; let t0 = null; let doneAt = null;
  sch.setFrame((dt, take) => {
    take();
    if (t0 === null) t0 = wall;
    view = advanceLineage(view, dt, false).view; // app.js は rawDt（上限なし）を渡す
    if (doneAt === null && view.elapsed === view.duration) doneAt = (wall - t0) / 1000;
    return needsAnotherFrame({ lineageAnimating: lineageNeedsFrame(view) });
  });
  sch.invalidate();
  let n = 0;
  while (raf.size && n++ < 1000) {
    const ms = n === 3 ? 650 : 1000 / 60; // 途中で 650ms のフレーム落ち
    wall += ms;
    raf.flush(ms);
  }
  const d = lineageDuration(6);
  assert.ok(doneAt >= d && doneAt < d + 0.66, `doneAt=${doneAt}`);
  for (let k = 0; k <= 6; k++) assert.equal(lineageLevel(k, view.elapsed, false), 1);
});

test('16 reduced-motion は1フレームで完了', () => {
  const { drawn, sch } = runScheduler(true);
  assert.equal(drawn.length, 1);
  assert.equal(sch.scheduled, false);
});

// ---- ラベル（18/19） ----
const cand = (id, x, y, over = {}) => ({
  id, x, y, halfW: 30, halfH: 7, hNat: 14, depth: 100, tier: TIER.normal, degree: 1, wasShown: false, ...over,
});
const screen = { width: 400, height: 300 };

function newStore() {
  return createLabelStore({ create: () => ({}), dispose: () => {} });
}
function place(store, tiers, wasShownFn) {
  const cands = [
    cand('A', 50, 50, { tier: TIER.force, degree: 2 }),
    cand('B', 200, 150, { tier: tiers.B, degree: 2 }),
    cand('C', 200, 150, { tier: tiers.C, degree: 1 }),
    cand('D', 350, 250, { tier: tiers.D, degree: 1 }),
  ].map(c => ({ ...c, wasShown: wasShownFn(c.id) }));
  const res = layoutLabels(cands, screen);
  store.reconcile(res.shown);
  return res;
}
const activeIds = store => [...store.active].filter(([, r]) => r.target === 1).map(([id]) => id).sort();
const NEIGH = { B: TIER.priority, C: TIER.priority, D: TIER.normal };
const LIN = { B: TIER.normal, C: TIER.priority, D: TIER.normal };
const wasShownOf = store => id => store.active.get(id)?.target === 1;

function scenario({ useLineageMemory }) {
  const store = newStore();
  const mem = createReleaseMemory();
  const lmem = createLineageLabelMemory();
  // 通常の A 選択
  for (let i = 0; i < 3; i++) {
    const m = mem.frame(store, true);
    place(store, NEIGH, m.wasShown);
    store.step(1 / 60);
  }
  const normal = activeIds(store);
  store.finish();
  // 系譜に入る
  lmem.enter(store, 'A');
  for (let i = 0; i < 5; i++) {
    const m = mem.frame(store, true);
    place(store, LIN, m.wasShown);
    store.step(1 / 60);
  }
  const lineage = activeIds(store);
  // 解除（選択は残る）
  const pre = lmem.release('A');
  place(store, NEIGH, useLineageMemory ? id => pre.has(id) : wasShownOf(store));
  store.finish();
  const after = activeIds(store);
  const pendingAfter = store.step(1 / 60);
  for (let i = 0; i < 90; i++) {
    mem.frame(store, true);
    place(store, NEIGH, wasShownOf(store));
    store.step(1 / 60);
  }
  return { normal, lineage, after, pendingAfter, later: activeIds(store) };
}

test('18 Esc 後は系譜前の近傍ラベルが戻り、フェードが残らない', () => {
  const ok = scenario({ useLineageMemory: true });
  assert.deepEqual(ok.normal, ['A', 'B', 'D']);
  assert.deepEqual(ok.lineage, ['A', 'C', 'D']);
  assert.deepEqual(ok.after, ['A', 'B', 'D']);
  assert.equal(ok.pendingAfter, 0);
  assert.deepEqual(ok.later, ['A', 'B', 'D']);
  const bad = scenario({ useLineageMemory: false });
  assert.deepEqual(bad.after, ['A', 'C', 'D']);
});

test('19 系譜前の集合の記憶', () => {
  const store = newStore();
  store.reconcile([{ id: 'A', tier: 0 }, { id: 'B', tier: 1 }]);
  store.reconcile([{ id: 'A', tier: 0 }]); // B は target 0
  const m = createLineageLabelMemory();
  m.enter(store, 'A');
  assert.deepEqual([...m.release('A')], ['A']);
  assert.equal(m.release('A').size, 0);
  m.enter(store, 'A'); m.retarget('B');
  assert.equal(m.release('B').size, 0);
  m.enter(store, 'A'); m.clear();
  assert.equal(m.release('A').size, 0);
});

// app.js は DOM と three.js に依存して読み込めないため、配線はソースで確かめる。
test('app.js は上限なしの経過秒を advanceLineage に渡す（realDt は 0.25 秒で頭打ち）', () => {
  const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  assert.match(src, /advanceLineage\(lineageView, rawDt, reducedMotion\)/);
});
