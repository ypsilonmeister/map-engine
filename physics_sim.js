// 物理の力計算・積分と、局所密度に応じた適応斥力、シード付き乱数（Issue #7）。
// DOM / three.js 非依存。位置・速度は {x,y,z} を持つ任意のオブジェクト（THREE.Vector3 を含む）。
// app.js と tests/ が同じコードを通る。
import { FREEZE } from './physics_freeze.js';

export const PHYS = {
  repulsion: 1500,
  cutoff: 80,
  springK: 2.4,
  restLen: 15,
  groupPull: 0.35,
  centerPull: 0.05,
  damping: 0.55,
  maxSpeed: 70,
};

// 適応斥力。
// k（局所密度 = 最近傍 k 件の平均距離）は 6 に決めて凍結する。3次元の 6 は ±x・±y・±z の
// 各方向に1件ずつある勘定の「ひと回りの隣」で、1〜3 件だと辺で結ばれた相手だけで値が決まって揺れやすく、
// 12 件（最密充填の隣接数）以上だと小さな分野のかたまりで隣の分野まで数えて局所でなくなる。
// 結果を見て k を選び直さない（Issue #7 の凍結事項）。
export const ADAPT = {
  k: 6,
  minMultiplier: 0.7,
  maxMultiplier: 1.6,
  exponent: 2,      // 倍率 = (中央値の平均距離 / 自分の平均距離) ^ exponent をクランプ
  smoothing: 0.3,   // 指数移動平均の新しい値の重み
  intervalSec: 0.25, // 倍率を更新する間隔（物理時間）
  // 適応するのは、物理を起こしてからこの物理時間まで（以後は倍率を固定する）。
  // 収束凍結は冷却開始（FREEZE.coolStartSec = 12 秒）より後で 20 秒前後なので、その前半にあたる。
  untilSec: 10,
};

export const DEFAULT_SEED = 20261216;

/** 文字列を混ぜた 32bit のシード（FNV-1a）。ノードの並び順や件数に依存しない乱数列を作る。 */
export function hashSeed(seed, key) {
  let h = 0x811c9dc5 ^ (seed >>> 0);
  const s = String(key);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32。[0, 1) を返す関数。 */
export function createRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 一様な向きの単位ベクトル。 */
export function randomUnit(rng) {
  const theta = rng() * Math.PI * 2;
  const y = rng() * 2 - 1;
  const r = Math.sqrt(1 - y * y);
  return { x: r * Math.cos(theta), y, z: r * Math.sin(theta) };
}

/** 中心の周り半径 3 以内の初期位置。 */
export function initialPosition(rng, center = { x: 0, y: 0, z: 0 }) {
  const u = randomUnit(rng);
  const r = rng() * 3;
  return { x: center.x + u.x * r, y: center.y + u.y * r, z: center.z + u.z * r };
}

/** 各点の最近傍 k 件（自分を除く。点が少なければ全件）の平均距離。他の点がなければ NaN。 */
export function knnMeanDistances(points, k = ADAPT.k) {
  const n = points.length;
  const m = Math.min(k, n - 1);
  const out = new Array(n).fill(NaN);
  if (m < 1) return out;
  // nearest[i] は距離の2乗の昇順
  const nearest = Array.from({ length: n }, () => new Array(m).fill(Infinity));
  const push = (list, d2) => {
    if (d2 >= list[m - 1]) return;
    let i = m - 1;
    while (i > 0 && list[i - 1] > d2) { list[i] = list[i - 1]; i--; }
    list[i] = d2;
  };
  for (let i = 0; i < n; i++) {
    const a = points[i];
    for (let j = i + 1; j < n; j++) {
      const b = points[j];
      const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      push(nearest[i], d2);
      push(nearest[j], d2);
    }
  }
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (const d2 of nearest[i]) sum += Math.sqrt(d2);
    out[i] = sum / m;
  }
  return out;
}

/** 平均距離から倍率（クランプ前の平滑化はしない）。密（距離が短い）ほど大きい。 */
export function targetMultiplier(dist, reference, opts = ADAPT) {
  if (!Number.isFinite(dist) || !(reference > 0)) return 1;
  const raw = (reference / Math.max(dist, 1e-3)) ** opts.exponent;
  return Math.min(opts.maxMultiplier, Math.max(opts.minMultiplier, raw));
}

/** ノードごとの斥力倍率の状態。 */
export function createAdaptive(opts = {}) {
  return { opts: { ...ADAPT, ...opts }, mult: new Map(), nextAt: 0, lastSince: 0 };
}

/**
 * 適応期間内で更新間隔に達していれば、対象ノードの倍率を移動平均で更新する。
 * sinceWake が巻き戻った（物理を起こし直した）ら、現在の倍率から適応を再開する。
 * 適応期間を過ぎたら何もしない（倍率は固定）。
 *
 * @param nodes 物理の対象ノード [{ id }]
 * @param pos Map<id, {x,y,z}>
 */
export function updateAdaptive(state, nodes, pos, sinceWake) {
  const { opts } = state;
  if (sinceWake < state.lastSince) state.nextAt = 0;
  state.lastSince = sinceWake;
  if (sinceWake >= opts.untilSec || sinceWake < state.nextAt) return false;
  state.nextAt = sinceWake + opts.intervalSec;
  const dist = knnMeanDistances(nodes.map(n => pos.get(n.id)), opts.k);
  const sorted = dist.filter(Number.isFinite).sort((a, b) => a - b);
  if (sorted.length === 0) return false;
  const reference = sorted[Math.floor(sorted.length / 2)];
  nodes.forEach((n, i) => {
    const prev = state.mult.get(n.id) ?? 1;
    const target = targetMultiplier(dist[i], reference, opts);
    state.mult.set(n.id, prev + (target - prev) * opts.smoothing);
  });
  return true;
}

/**
 * 1サブステップ積分し、対象ノードの速度制限後の最大速度を返す（対象ゼロなら 0）。
 * heat は冷却係数（1 = 通常）。力に掛け、下がった分だけ減衰を強める。
 * multipliers があれば、ノード対の斥力に両端の倍率の平均を掛ける（作用・反作用は保つ）。
 *
 * @param s { nodes（対象のみ）, edges（両端が対象のみ）, pos, vel, force: Map<id,{x,y,z}>,
 *            centerOf(node), multipliers?: Map<id,number>, dragId?, movedIds?: Set }
 */
export function stepSimulation(dt, heat, {
  nodes, edges, pos, vel, force, centerOf, multipliers = null, dragId = null, movedIds = null,
}) {
  for (const n of nodes) {
    const f = force.get(n.id);
    f.x = 0; f.y = 0; f.z = 0;
  }
  const mult = multipliers ? nodes.map(n => multipliers.get(n.id) ?? 1) : null;
  const cutoff2 = PHYS.cutoff * PHYS.cutoff;
  for (let i = 0; i < nodes.length; i++) {
    const pa = pos.get(nodes[i].id);
    const fa = force.get(nodes[i].id);
    for (let j = i + 1; j < nodes.length; j++) {
      const pb = pos.get(nodes[j].id);
      const dx = pa.x - pb.x, dy = pa.y - pb.y, dz = pa.z - pb.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > cutoff2 || d2 < 1e-6) continue;
      let s = (PHYS.repulsion / Math.max(d2, 9)) / Math.sqrt(d2);
      if (mult) s *= (mult[i] + mult[j]) / 2;
      const fb = force.get(nodes[j].id);
      fa.x += dx * s; fa.y += dy * s; fa.z += dz * s;
      fb.x -= dx * s; fb.y -= dy * s; fb.z -= dz * s;
    }
  }
  for (const e of edges) {
    const pa = pos.get(e.s), pb = pos.get(e.t);
    const dx = pb.x - pa.x, dy = pb.y - pa.y, dz = pb.z - pa.z;
    const d = Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz), 0.01);
    const f = PHYS.springK * (d - PHYS.restLen) / d;
    const fa = force.get(e.s), fb = force.get(e.t);
    fa.x += dx * f; fa.y += dy * f; fa.z += dz * f;
    fb.x -= dx * f; fb.y -= dy * f; fb.z -= dz * f;
  }
  const dampF = Math.exp(-(PHYS.damping + (1 - heat) * FREEZE.coolExtraDamping) * dt);
  const fScale = dt * heat;
  let maxSp = 0;
  for (const n of nodes) {
    const p = pos.get(n.id), v = vel.get(n.id), f = force.get(n.id);
    const c = centerOf(n);
    if (c) {
      f.x += (c.x - p.x) * PHYS.groupPull;
      f.y += (c.y - p.y) * PHYS.groupPull;
      f.z += (c.z - p.z) * PHYS.groupPull;
    }
    f.x -= p.x * PHYS.centerPull; f.y -= p.y * PHYS.centerPull; f.z -= p.z * PHYS.centerPull;
    if (n.id === dragId) { v.x = 0; v.y = 0; v.z = 0; continue; }
    v.x = (v.x + f.x * fScale) * dampF;
    v.y = (v.y + f.y * fScale) * dampF;
    v.z = (v.z + f.z * fScale) * dampF;
    let sp = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
    if (sp > PHYS.maxSpeed) {
      const r = PHYS.maxSpeed / sp;
      v.x *= r; v.y *= r; v.z *= r;
      sp = PHYS.maxSpeed;
    }
    if (sp > maxSp) maxSp = sp;
    if (sp > 0 && dt > 0) {
      p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt;
      movedIds?.add(n.id);
    }
  }
  return maxSp;
}
