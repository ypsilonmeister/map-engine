// 適応斥力（Issue #7）のオフライン計算。app.js の物理ループ（2サブステップ・冷却・収束判定）を
// 固定の 60fps で回し、凍結までの配置を返す。tests/ と下の CLI から使う。
//   node tools/perf/adaptive_sim.mjs <地図ディレクトリ>...   （data.json と config.js を読むだけ）
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { coolingHeat, updateCalm } from '../../physics_freeze.js';
import { presentGroups, clusterCenters, CLUSTER_SPACING } from '../../layout.js';
import {
  PHYS, DEFAULT_SEED, hashSeed, createRng, initialPosition,
  createAdaptive, updateAdaptive, stepSimulation,
} from '../../physics_sim.js';

export function groupCentersFor(data, groupKeys, clusterKey = null) {
  const keyOf = n => (clusterKey ? (n[clusterKey] ?? n.group) : n.group);
  const counts = new Map();
  for (const n of data.nodes) counts.set(keyOf(n), (counts.get(keyOf(n)) ?? 0) + 1);
  const keys = clusterKey ? [...counts.keys()] : presentGroups(groupKeys, data.nodes);
  const centers = clusterCenters(keys, counts, {
    scaleToFit: Boolean(clusterKey), spacing: clusterKey ? CLUSTER_SPACING : 7,
  });
  return { centers, keyOf, clusterKey };
}

/** adaptive は false（基準＝変更前の力）か createAdaptive のオプション。 */
export function simulate(data, { centers, keyOf, clusterKey = null }, {
  seed = DEFAULT_SEED, adaptive = {}, maxFrames = 60 * 240, dt = 1 / 60,
} = {}) {
  const pos = new Map(), vel = new Map(), force = new Map();
  for (const n of data.nodes) {
    const c = clusterKey ? centers.get(keyOf(n)) : undefined;
    pos.set(n.id, initialPosition(createRng(hashSeed(seed, n.id)), c));
    vel.set(n.id, { x: 0, y: 0, z: 0 });
    force.set(n.id, { x: 0, y: 0, z: 0 });
  }
  const state = adaptive ? createAdaptive(adaptive) : null;
  const world = {
    nodes: data.nodes, edges: data.edges, pos, vel, force,
    centerOf: n => centers.get(keyOf(n)), multipliers: state?.mult,
  };
  let sinceWake = 0, calm = 0, frames = 0, frozen = false;
  while (!frozen && frames < maxFrames) {
    if (state) updateAdaptive(state, data.nodes, pos, sinceWake);
    const sdt = dt / 2;
    const m1 = stepSimulation(sdt, coolingHeat(sinceWake + sdt), world);
    const m2 = stepSimulation(sdt, coolingHeat(sinceWake + dt), world);
    sinceWake += dt;
    const res = updateCalm(calm, { maxSpeeds: [m1, m2], dt });
    calm = res.calm;
    frozen = res.freeze;
    frames++;
  }
  return { pos, frames, frozen, multipliers: state?.mult ?? null };
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const quantile = (values, q) => {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))];
};

export function closePairs(points, limit = 0.5 * PHYS.restLen) {
  let count = 0;
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) if (dist(points[i], points[j]) < limit) count++;
  }
  return count;
}

export function radius95(points) {
  const c = { x: 0, y: 0, z: 0 };
  for (const p of points) { c.x += p.x / points.length; c.y += p.y / points.length; c.z += p.z / points.length; }
  return quantile(points.map(p => dist(p, c)), 0.95);
}

/**
 * Issue #7 の受け入れ条件の指標。局所密度の下位 50% は、基準配置で最近傍 k 件の平均距離が
 * 大きい側の半分。
 */
export function compare(data, base, next, knn) {
  const ids = data.nodes.map(n => n.id);
  const b = ids.map(id => base.pos.get(id));
  const a = ids.map(id => next.pos.get(id));
  const d = knn(b);
  const sparse = ids.map((_, i) => i).sort((i, j) => d[j] - d[i]).slice(0, Math.floor(ids.length / 2));
  return {
    closeBase: closePairs(b),
    closeNext: closePairs(a),
    sparseMoveMedian: quantile(sparse.map(i => dist(a[i], b[i])), 0.5),
    r95Ratio: radius95(a) / radius95(b),
    frameRatio: next.frames / base.frames,
    framesBase: base.frames,
    framesNext: next.frames,
    frozen: base.frozen && next.frozen,
  };
}

/**
 * 固定シードの合成入力: 密なクラスタ（90ノード、内部の辺を多くして斥力がバネに負ける状態を作る）＋
 * 疎な領域（3分野の鎖）。クラスタ内の辺が少ないと基準配置に近接ペアができず、条件を確かめられない。
 */
export function syntheticData(seed = 7) {
  const rng = createRng(seed);
  const nodes = [], edges = [];
  const seen = new Set();
  const link = (s, t) => {
    const key = s < t ? `${s}|${t}` : `${t}|${s}`;
    if (s === t || seen.has(key)) return;
    seen.add(key);
    edges.push({ s, t });
  };
  const add = (group, i) => { const id = `${group}${i}`; nodes.push({ id, group }); return id; };
  const dense = Array.from({ length: 90 }, (_, i) => add('dense', i));
  const pick = n => dense[Math.floor(rng() * n)];
  for (let i = 1; i < dense.length; i++) link(pick(i), dense[i]);
  while (edges.length < 700) link(pick(90), pick(90));
  for (const g of ['a', 'b', 'c']) {
    const ids = Array.from({ length: 20 }, (_, i) => add(g, i));
    for (let i = 1; i < ids.length; i++) link(ids[i - 1], ids[i]);
    link(ids[0], pick(90));
  }
  return { nodes, edges };
}
export const SYNTHETIC_GROUPS = ['dense', 'a', 'b', 'c'];

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { knnMeanDistances } = await import('../../physics_sim.js');
  const opts = process.env.ADAPT_OPTS ? JSON.parse(process.env.ADAPT_OPTS) : {};
  const seed = process.env.SEED ? Number(process.env.SEED) : DEFAULT_SEED;
  const inputs = [['synthetic', syntheticData(), SYNTHETIC_GROUPS, null]];
  for (const dir of process.argv.slice(2)) {
    const data = JSON.parse(readFileSync(resolve(dir, 'data.json'), 'utf8'));
    const config = await import(pathToFileURL(resolve(dir, 'config.js')).href);
    inputs.push([dir.replace(/\/+$/, '').split('/').pop(), data,
      Object.keys(config.GROUP_COLORS), config.CLUSTER_KEY ?? null]);
  }
  for (const [name, data, groups, clusterKey] of inputs) {
    const c = groupCentersFor(data, groups, clusterKey);
    const t0 = performance.now();
    const base = simulate(data, c, { seed, adaptive: false });
    const t1 = performance.now();
    const next = simulate(data, c, { seed, adaptive: opts });
    const t2 = performance.now();
    const m = compare(data, base, next, knnMeanDistances);
    console.log(name, JSON.stringify({
      nodes: data.nodes.length,
      ...m,
      closeReduction: 1 - m.closeNext / m.closeBase,
      msPerFrameBase: (t1 - t0) / base.frames,
      msPerFrameNext: (t2 - t1) / next.frames,
    }));
  }
}
