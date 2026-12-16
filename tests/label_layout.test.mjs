import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  layoutLabels, createLabelStore, stepLabelShow, labelScale, labelTier, forcesSearchHits, TIER,
} from '../label_layout.js';
import { createFrameScheduler, needsAnotherFrame } from '../physics_freeze.js';

const view = { width: 390, height: 722 };
const cand = (id, x, y, over = {}) => ({
  id, x, y, halfW: 30, halfH: 7, hNat: 14, depth: 100, tier: TIER.normal, degree: 1, wasShown: false, ...over,
});
const ids = res => res.shown.map(e => e.id).sort();

test('衝突は優先度の高い方が残り、強制は重なっても残る', () => {
  assert.deepEqual(ids(layoutLabels([cand('a', 100, 100), cand('b', 110, 100, { degree: 5 })], view)), ['b']);
  const forced = [cand('a', 100, 100, { tier: TIER.force }), cand('b', 100, 100, { tier: TIER.force }),
    cand('c', 100, 100, { degree: 9 })];
  assert.deepEqual(ids(layoutLabels(forced, view)), ['a', 'b']);
});

test('ヒステリシスと id の安定順', () => {
  assert.deepEqual(ids(layoutLabels([cand('a', 100, 100), cand('b', 100, 100, { wasShown: true })], view)), ['b']);
  assert.deepEqual(ids(layoutLabels([cand('b', 100, 100), cand('a', 100, 100)], view)), ['a']);
});

test('最小表示高さと通常層だけの足切り', () => {
  assert.equal(labelScale(8.3), 14 / 8.3);
  assert.equal(labelScale(20), 1);
  assert.deepEqual(ids(layoutLabels([cand('a', 100, 100, { hNat: 8.3 })], view)), ['a']);
  assert.deepEqual(ids(layoutLabels([cand('a', 100, 100, { hNat: 4 })], view)), []);
  for (const tier of [TIER.force, TIER.priority, TIER.major]) {
    assert.deepEqual(ids(layoutLabels([cand('a', 100, 100, { hNat: 4, tier })], view)), ['a']);
  }
});

test('画面端への寄せは矩形を内側に保ち、ノードの x を挟む', () => {
  const res = layoutLabels([cand('s', 334, 300, { tier: TIER.force, halfW: 159.5 })], view);
  const { rect, dx } = res.placed.get('s');
  assert.ok(334 + 159.5 > 390, '寄せる前は外に出る');
  assert.ok(rect.left >= 4 && rect.right <= 386 && rect.left < 334 && rect.right > 334);
  assert.ok(dx < 0);
  for (const c of [cand('l', 5, 300), cand('t', 100, 2), cand('b', 100, 720)]) {
    const r = layoutLabels([c], view).placed.get(c.id).rect;
    assert.ok(r.left >= 4 && r.right <= 386 && r.top >= 4 && r.bottom <= 718);
  }
  const wide = layoutLabels([cand('w', 20, 300, { halfW: 300 })], view).placed.get('w').rect;
  assert.equal((wide.left + wide.right) / 2, 195);
  const mid = layoutLabels([cand('m', 200, 300)], view).placed.get('m');
  assert.deepEqual([mid.dx, mid.dy], [0, 0]);
});

test('衝突判定は寄せた後の矩形で行う', () => {
  const edge = cand('e', 380, 300, { degree: 9 }); // 寄せ後は 326..386
  const before = cand('p', 440, 300);
  const after = cand('q', 315, 300);
  assert.deepEqual(ids(layoutLabels([edge, after], view)), ['e']);
  assert.deepEqual(ids(layoutLabels([edge, cand('r', 200, 300)], view)), ['e', 'r']);
  assert.ok(before.x - before.halfW > 400);
});

const grid = (n, over = {}) => Array.from({ length: n }, (_, i) =>
  cand('n' + String(i).padStart(3, '0'), 30 + (i % 5) * 75, 20 + Math.floor(i / 5) * 25, over));
const tall = { width: 390, height: 20000 };

test('表示枠: 強制外は budget を超えず、合計は上限以下', () => {
  assert.equal(layoutLabels(grid(334, { tier: TIER.priority }), tall).shown.length, 100);
  const forced = grid(20, { tier: TIER.force }).map(c => ({ ...c, id: 'f' + c.id, y: c.y + 15000 }));
  const res = layoutLabels([...grid(334), ...forced], tall);
  assert.equal(res.shown.length, 117);
  assert.equal(res.shown.filter(e => e.tier === TIER.force).length, 20);
});

test('同じ入力は同じ出力で、wasShown を戻しても変わらない', () => {
  const input = Array.from({ length: 80 }, (_, i) =>
    cand('n' + i, (i * 37) % 390, (i * 53) % 700, { degree: i % 4, depth: i % 7, tier: 1 + (i % 3) }));
  const first = ids(layoutLabels(input, view));
  assert.deepEqual(ids(layoutLabels(input, view)), first);
  const again = input.map(c => ({ ...c, wasShown: first.includes(c.id) }));
  assert.deepEqual(ids(layoutLabels(again, view)), first);
});

test('フェードは 60Hz の 32 回目で確定する', () => {
  for (const [from, to] of [[0, 1], [1, 0]]) {
    let v = from;
    for (let i = 0; i < 31; i++) v = stepLabelShow(v, to, 1 / 60);
    assert.notEqual(v, to);
    assert.equal(stepLabelShow(v, to, 1 / 60), to);
  }
  assert.equal(stepLabelShow(0, 1, 1 / 60, true), 1);
  assert.equal(stepLabelShow(0.3, 1, 0), 0.3);
});

// 第2弾の描画ループ（予約と dirty が別）を模擬する
function harness({ reduced = false, caps = {}, onlySchedule = false } = {}) {
  const sim = { D: [], frames: 0, renders: 0, appearPending: false, now: 0, queue: null, violations: 0 };
  const limits = { activeMax: caps.activeMax ?? 117, idleMax: caps.idleMax ?? 43 };
  let pendingLabels = false;
  const store = createLabelStore({
    ...limits,
    create: id => ({ id }),
    dispose: () => {},
    bind: () => {
      if (store && (store.active.size > limits.activeMax || store.idle.size > limits.idleMax)) sim.violations++;
    },
  });
  const scheduler = createFrameScheduler({
    requestFrame: cb => { sim.queue = cb; return 1; },
    cancelFrame: () => { sim.queue = null; },
  });
  scheduler.setFrame((dt, take) => {
    sim.frames++;
    let dirty = take();
    if (sim.appearPending) dirty = true;
    const keep = () => needsAnotherFrame({ appearPending: sim.appearPending || (onlySchedule && pendingLabels) });
    if (!dirty) return keep();
    sim.renders++;
    const shown = typeof sim.D === 'function' ? sim.D(store) : sim.D;
    store.reconcile(shown);
    const wanted = new Set(shown.map(e => e.id));
    for (const id of wanted) assert.equal(store.active.get(id)?.target, 1, `${id} は使用中で目標1`);
    for (const [id, r] of store.active) if (!wanted.has(id)) assert.equal(r.target, 0);
    if (reduced) store.finish();
    pendingLabels = store.step(dt, reduced) > 0;
    if (!onlySchedule) sim.appearPending = pendingLabels;
    return keep();
  });
  sim.frame = () => {
    const cb = sim.queue;
    sim.queue = null;
    if (!cb) return false;
    sim.now += 1000 / 60;
    cb(sim.now);
    return true;
  };
  sim.run = (max = 500) => { let n = 0; while (n < max && sim.frame()) n++; return n; };
  return { sim, store, scheduler };
}
const list = (prefix, n, tier = TIER.normal) =>
  Array.from({ length: n }, (_, i) => ({ id: prefix + i, tier }));

test('未達は予約と dirty の両方に効く（予約だけだと進まない）', () => {
  const { sim, store, scheduler } = harness();
  sim.D = list('a', 1);
  scheduler.invalidate();
  sim.frame();
  assert.deepEqual([store.active.get('a0').target, store.active.get('a0').show], [1, 0]);
  sim.frame();
  assert.ok(store.active.get('a0').show > 0);
  sim.run();
  assert.ok(sim.frames >= 32 && sim.frames <= 35);
  assert.equal(sim.renders, sim.frames);
  assert.equal(store.active.get('a0').show, 1);
  assert.equal(scheduler.scheduled, false);

  const bad = harness({ onlySchedule: true });
  bad.sim.D = list('a', 1);
  bad.scheduler.invalidate();
  bad.sim.run(120);
  assert.equal(bad.sim.renders, 1);
  assert.equal(bad.store.active.get('a0').show, 0);
  assert.equal(bad.scheduler.scheduled, true);
});

test('退場中に戻ったラベルはテクスチャを引き継いで戻る', () => {
  // 満枠では、もう1件（z）が同時に退場し、そちらから先に即時で消える
  for (const filler of [0, 115]) {
    for (const wait of [2, 10]) { // 1フレーム目は dt = 0 なので 2 が最短
      const { sim, store, scheduler } = harness();
      const rest = list('r', filler);
      const run = entries => { sim.D = [...entries, ...rest]; scheduler.invalidate(); };
      run([...list('a', 1, TIER.major), ...(filler ? list('z', 1) : [])]);
      sim.run();
      const created = store.stats.created;
      run(list('b', 1));
      for (let i = 0; i < wait; i++) sim.frame();
      const faded = store.active.get('a0').show;
      assert.ok(faded < 1);
      run(list('a', 1, TIER.major));
      sim.frame();
      assert.equal(store.active.get('a0').target, 1);
      assert.ok(store.active.get('a0').show >= faded);
      sim.run();
      assert.equal(store.active.get('a0').show, 1);
      assert.equal(store.stats.created, created + 1); // b の1枚だけ
      assert.equal(scheduler.scheduled, false);
      assert.equal(sim.violations, 0);
    }
  }
});

test('枠1の交代', () => {
  for (const reduced of [false, true]) {
    for (const activeMax of [1, 2]) {
      const { sim, store, scheduler } = harness({ reduced, caps: { activeMax } });
      sim.D = list('a', 1);
      scheduler.invalidate();
      sim.run();
      sim.D = list('b', 1, TIER.priority);
      scheduler.invalidate();
      sim.frame();
      assert.equal(store.active.get('b0').target, 1);
      sim.run();
      assert.equal(store.active.get('b0').show, 1);
      assert.equal(store.active.has('a0'), false);
      assert.equal(scheduler.scheduled, false);
      assert.equal(sim.violations, 0);
    }
  }
});

test('満枠の置換・13件への切替・連続ホバー・焦点切替で上限を超えない', () => {
  const { sim, store, scheduler } = harness();
  const base = list('n', 100);
  const show = entries => { sim.D = entries; scheduler.invalidate(); sim.frame(); sim.run(); };
  show(list('w', 43));
  show(base); // 待機を 43 枚にする
  show([...list('x', 12, TIER.force), ...base]);
  assert.equal(store.idle.size, 43);
  sim.D = [...list('y', 12, TIER.force), ...base];
  scheduler.invalidate();
  sim.frame();
  for (let i = 0; i < 12; i++) assert.equal(store.active.get('y' + i).target, 1);
  assert.ok(store.stats.maxActive <= 117 && store.stats.maxIdle <= 43 && store.stats.maxTotal <= 160);
  sim.run();
  show([...list('z', 13, TIER.priority), ...base]);
  for (let i = 0; i < 200; i++) {
    sim.D = [{ id: 'h' + i, tier: TIER.force }, ...base, ...list('y', 12, TIER.force)];
    scheduler.invalidate();
    sim.frame();
    assert.equal(store.active.get('h' + i).target, 1);
  }
  store.reconcile(list('p', 2, TIER.force));
  store.finish();
  assert.equal(store.active.size, 2);
  assert.ok(store.idle.size <= 43);
  assert.ok(store.stats.maxActive <= 117 && store.stats.maxTotal <= 160);
  assert.equal(sim.violations, 0);
});

test('言語切替は待機を捨てて使用中だけ作り直す', () => {
  const disposed = [];
  let n = 0;
  const store = createLabelStore({ create: id => `${id}:${n++}`, dispose: t => disposed.push(t) });
  store.reconcile(list('a', 2));
  store.finish();
  store.reconcile(list('a', 1));
  store.finish();
  store.rebuild();
  assert.equal(store.idle.size, 0);
  assert.equal(store.active.size, 1);
  assert.equal(disposed.length, 2);
});

test('極端な拡大でも走査セル数は描画領域で抑えられ、画面内の衝突は残る', () => {
  // レビューの再現値：約 431,936 × 39,627 CSS px
  const huge = (id, over) => cand(id, 195, 361, { halfW: 215968, halfH: 19814, tier: TIER.force, ...over });
  const perRect = (Math.ceil(390 / 64) + 2) * (Math.ceil(722 / 64) + 2);
  const res = layoutLabels([
    huge('a'), huge('b', { x: -900, y: 5000 }), cand('hidden', 100, 100, { tier: TIER.major }),
  ], { ...view, near: 0.1, far: 4000 });
  assert.ok(res.cellVisits <= 3 * perRect, `${res.cellVisits}`);
  assert.deepEqual(ids(res), ['a', 'b']);
  for (const [x, y] of [[1, 1], [389, 721]]) {
    const r = layoutLabels([huge('a'), cand('c', x, y, { tier: TIER.major })], view);
    assert.deepEqual(ids(r), ['a']);
  }
});

test('near より手前と far より奥の深度は配置しない', () => {
  const res = layoutLabels([
    cand('near', 100, 100, { depth: 0.05, tier: TIER.force }),
    cand('far', 200, 200, { depth: 5000, tier: TIER.force }),
    cand('ok', 300, 300),
  ], { ...view, near: 0.1, far: 4000 });
  assert.deepEqual(ids(res), ['ok']);
  assert.equal(res.placed.has('near'), false);
});

test('年代を戻した直後は、退場中の検索ヒットが現在の結果を押し出さない', () => {
  const nodes = Array.from({ length: 400 }, (_, i) => ({
    id: 'n' + String(i).padStart(3, '0'), searchHit: true, timeVisible: true,
  }));
  const store = createLabelStore({ create: id => id, dispose: () => {} });
  const frame = () => {
    const forceHits = forcesSearchHits(nodes);
    const { shown } = layoutLabels(nodes.map((n, i) => cand(n.id, 30 + (i % 5) * 75, 20 + Math.floor(i / 5) * 25, {
      tier: labelTier({ ...n, forceHits, spawnLeft: 0 }),
    })), tall);
    store.reconcile(shown);
    store.step(1 / 60);
    return shown;
  };
  for (let i = 0; i < 40; i++) frame();
  // 末尾の3件だけが年代内に残る。退場中のノードも searchHit は真のまま
  nodes.forEach((n, i) => { n.timeVisible = i >= 397; });
  const shown = frame();
  assert.equal(shown.filter(e => e.tier === TIER.force).length, 3);
  for (const n of nodes.slice(397)) assert.equal(store.active.get(n.id)?.target, 1, n.id);
  assert.ok(store.stats.maxActive <= 117);
});
