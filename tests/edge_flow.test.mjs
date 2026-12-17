import test from 'node:test';
import assert from 'node:assert/strict';
import { EDGE_FLOW, flowEdges, flowParticles, writeFlow, advanceFlow, flowNeedsFrame } from '../edge_flow.js';

const P = { A: { x: 0, y: 0, z: 0 }, B: { x: 10, y: 0, z: 0 }, C: { x: 10, y: 10, z: 0 }, D: { x: 0, y: 10, z: 0 } };
const rec = (s, t, timeVisible = true) => ({ edge: { s, t }, timeVisible });
const graph = () => [rec('A', 'B'), rec('C', 'B'), rec('B', 'D'), rec('A', 'D')];
const degree = new Map([['A', 2], ['B', 3], ['C', 1], ['D', 2]]);
const opts = (over = {}) => ({ selectedId: 'B', degree, ...over });
const names = recs => recs.map(r => `${r.edge.s}>${r.edge.t}`);
const items = (recs, appear = 1) => recs.map(r => ({
  ...r.edge, from: P[r.edge.s], to: P[r.edge.t], color: { r: 1, g: 1, b: 1 }, appear,
}));

function run(recs, tau) {
  const positions = new Float32Array(96 * 3), colors = new Float32Array(96 * 4), owners = [];
  const count = writeFlow(items(recs), tau, positions, colors, owners);
  return { count, owners, positions, colors };
}
// 各辺の各粒について、継ぎ目を跨がない標本の移動と s→t の内積の符号を返す
function directions(recs) {
  const out = [];
  for (let tau = 0; tau < 3; tau += 0.1) {
    const a = run(recs, tau), b = run(recs, tau + 0.05);
    for (let i = 0; i < a.count; i++) {
      const { s, t } = a.owners[i];
      const e = ['x', 'y', 'z'].map(k => P[t][k] - P[s][k]);
      const move = [0, 1, 2].map(k => b.positions[i * 3 + k] - a.positions[i * 3 + k]);
      const dot = move.reduce((sum, v, k) => sum + v * e[k], 0);
      const len = e.reduce((sum, v) => sum + v * v, 0);
      if (dot < -len / 2) continue; // 周回の継ぎ目
      out.push({ edge: `${s}>${t}`, dot });
    }
  }
  return out;
}

test('F1: 光点は選択ノードの側に関係なく s から t へ動く', () => {
  const recs = flowEdges(graph(), opts());
  assert.deepEqual(names(recs), ['A>B', 'C>B', 'B>D']);
  const d = directions(recs);
  for (const edge of names(recs)) assert.ok(d.some(x => x.edge === edge), edge);
  assert.ok(d.every(x => x.dot > 0));
});

test('F2: s/t を入れ替えると移動方向が反転する', () => {
  const move = (s, t) => run([rec(s, t)], 0.15).positions[1] - run([rec(s, t)], 0.1).positions[1];
  assert.ok(move('C', 'B') < 0);
  assert.ok(move('B', 'C') > 0);
});

test('F3: reduced-motion では流れない', () => {
  const recs = flowEdges(graph(), opts({ reduced: true }));
  assert.deepEqual(recs, []);
  assert.equal(run(recs, 1).count, 0);
  assert.equal(flowNeedsFrame(true, true), false);
  assert.equal(flowNeedsFrame(true, false), true);
  assert.equal(flowNeedsFrame(false, false), false);
});

test('F4: 出さない状態と表示外の辺', () => {
  for (const over of [{ selectedId: null }, { guideActive: true }, { epochActive: true }, { lineageActive: true }]) {
    assert.deepEqual(flowEdges(graph(), opts(over)), [], JSON.stringify(over));
  }
  assert.deepEqual(names(flowEdges([rec('A', 'B', false), rec('C', 'B')], opts())), ['C>B']);
});

test('F5: 上限 24 辺は相手の次数の降順・添字の昇順で切り、粒は 96 以下', () => {
  const recs = Array.from({ length: 30 }, (_, i) => rec('H', `n${i}`));
  const deg = new Map(recs.map((r, i) => [r.edge.t, i % 3]));
  const pick = () => flowEdges(recs, { selectedId: 'H', degree: deg }).map(r => r.edge.t);
  const got = pick();
  assert.equal(got.length, EDGE_FLOW.maxEdges);
  assert.deepEqual(got.slice(0, 11), ['n2', 'n5', 'n8', 'n11', 'n14', 'n17', 'n20', 'n23', 'n26', 'n29', 'n1']);
  assert.deepEqual(pick(), got);
  const long = Array.from({ length: 30 }, (_, i) => ({
    s: 'H', t: `n${i}`, from: P.A, to: { x: 1000, y: 0, z: 0 }, color: { r: 1, g: 1, b: 1 }, appear: 1,
  }));
  assert.equal(writeFlow(long, 0, new Float32Array(96 * 3), new Float32Array(96 * 4)), 96);
  assert.equal(flowParticles(0.1, 0).length, 1);
  assert.equal(flowParticles(1000, 0).length, EDGE_FLOW.maxPerEdge);
});

test('F6: 継ぎ目で透明になり、appear=0 の辺は見えない', () => {
  assert.equal(flowParticles(1, 0)[0].a, 0);
  const mid = flowParticles(EDGE_FLOW.speed, 0.5)[0];
  assert.equal(mid.u, 0.5);
  assert.equal(mid.a, 1);
  assert.ok(flowParticles(1, 0.8 - 1e-6)[0].a < 1e-5);
  const colors = new Float32Array(96 * 4);
  const n = writeFlow(items([rec('A', 'B')], 0), 0.4, new Float32Array(96 * 3), colors);
  for (let i = 0; i < n; i++) assert.equal(colors[i * 4 + 3], 0);
});

test('F7: 周期は 0.8〜4.0 秒に丸める', () => {
  assert.equal(flowParticles(0.001, 0.4)[0].u, 0.5);
  assert.equal(flowParticles(100000, 2)[0].u, 0.5);
});

test('advanceFlow: 選択が変わると 0 から始まる', () => {
  let st = advanceFlow({ selectedId: null, tau: 0 }, 'B', 0.1);
  assert.equal(st.tau, 0);
  st = advanceFlow(st, 'B', 0.1);
  assert.equal(st.tau, 0.1);
  assert.equal(advanceFlow(st, 'C', 0.1).tau, 0);
});
