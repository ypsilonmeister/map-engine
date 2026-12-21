// 系譜の道（#10）: 選択ノードの系譜（config が列挙した種類の辺だけをたどった上流・下流）を段ごとに光らせる。
// 純関数のみ（DOM / three.js 非依存）。係数を返し、呼び出し側が既存の不透明度に掛けて合成する。
import { FOCUS_DIM_OPACITY } from './focus_dim.js';

export const LINEAGE_MAX_DEPTH = 6;
export const LINEAGE_MAX_NODES = 80;
export const LINEAGE_STEP_SEC = 0.32; // 1 段ずつ遅らせる間隔
export const LINEAGE_FADE_SEC = 0.5;  // 1 段の明るさが上がりきるまで
export const LINEAGE_DIM_OPACITY = FOCUS_DIM_OPACITY;
export const LINEAGE_MAX_SEC = 2.5;
/** 系譜外の辺（と、番が来る前の系譜の辺）の dim。選択中の非接続辺と同じ値 */
export const LINEAGE_EDGE_DIM = 0.06;
/** 系譜の辺の太線の dim（選択中の接続辺と同じ値） */
export const LINEAGE_EDGE_EMPHASIS_DIM = 1.5;

export function lineageDuration(maxDepth) {
  return maxDepth * LINEAGE_STEP_SEC + LINEAGE_FADE_SEC;
}

if (!(lineageDuration(LINEAGE_MAX_DEPTH) <= LINEAGE_MAX_SEC)) {
  throw new RangeError(`lineage duration must be <= ${LINEAGE_MAX_SEC}s: ${lineageDuration(LINEAGE_MAX_DEPTH)}`);
}

/** config の LINEAGE_TYPES を検証する。宣言なし → types: null（機能は無効） */
export function resolveLineageTypes(configured, edgeStyles) {
  const warnings = [];
  if (configured === undefined) return { types: null, warnings };
  if (!Array.isArray(configured) || configured.length === 0 || !configured.every(x => typeof x === 'string')) {
    warnings.push('Invalid LINEAGE_TYPES (expected a non-empty array of strings), lineage disabled');
    return { types: null, warnings };
  }
  const types = new Set();
  for (const name of configured) {
    if (Object.prototype.hasOwnProperty.call(edgeStyles ?? {}, name)) types.add(name);
    else warnings.push(`LINEAGE_TYPES: unknown edge type ignored: ${name}`);
  }
  if (types.size === 0) {
    warnings.push('LINEAGE_TYPES has no valid edge type, lineage disabled');
    return { types: null, warnings };
  }
  return { types, warnings };
}

/** ボタンを出すかの判定（データ全体で、系譜の種類の辺が1本以上あるか） */
export function hasLineageEdge(id, edges, types) {
  if (!types) return false;
  for (const e of edges) {
    if (types.has(e.type) && (e.s === id || e.t === id)) return true;
  }
  return false;
}

function bfs(start, adj, maxDepth) {
  const depth = new Map([[start, 0]]);
  let frontier = [start];
  for (let d = 1; d <= maxDepth && frontier.length; d++) {
    const next = [];
    for (const id of frontier) {
      for (const nb of adj.get(id) ?? []) {
        if (depth.has(nb)) continue;
        depth.set(nb, d);
        next.push(nb);
      }
    }
    frontier = next;
  }
  return depth;
}

/**
 * 系譜の抽出。edges は呼び出し側が「今描いている辺」だけを渡す。
 * 向きは s（源）→ t（帰結）。上流と下流は別々の BFS で、向きの転換はしない。
 */
export function lineagePaths(selectedId, edges, types, {
  maxDepth = LINEAGE_MAX_DEPTH, maxNodes = LINEAGE_MAX_NODES, degree = () => 0,
} = {}) {
  const empty = { nodes: new Map(), edges: new Set(), edgeDepth: new Map(), maxDepth: 0, truncated: false };
  if (!types || selectedId === null || selectedId === undefined) return empty;
  const lin = edges.filter(e => types.has(e.type));
  const down = new Map();
  const up = new Map();
  for (const e of lin) {
    if (!down.has(e.s)) down.set(e.s, []);
    down.get(e.s).push(e.t);
    if (!up.has(e.t)) up.set(e.t, []);
    up.get(e.t).push(e.s);
  }
  const downDepth = bfs(selectedId, down, maxDepth);
  const upDepth = bfs(selectedId, up, maxDepth);

  const depthOf = new Map();
  for (const m of [downDepth, upDepth]) {
    for (const [id, d] of m) depthOf.set(id, Math.min(d, depthOf.get(id) ?? Infinity));
  }
  let ids = [...depthOf.keys()];
  let truncated = false;
  if (ids.length > maxNodes) {
    truncated = true;
    ids.sort((a, b) => depthOf.get(a) - depthOf.get(b)
      || degree(b) - degree(a)
      || (a < b ? -1 : a > b ? 1 : 0));
    ids = ids.slice(0, maxNodes);
  }
  const keep = new Set(ids);
  const outEdges = new Set();
  const edgeDepth = new Map();
  let maxSeen = 0;
  for (const e of lin) {
    if (!keep.has(e.s) || !keep.has(e.t)) continue;
    const ds = downDepth.get(e.s);
    const dt = downDepth.get(e.t);
    const ut = upDepth.get(e.t);
    const us = upDepth.get(e.s);
    let d = null;
    if (ds !== undefined && dt !== undefined && dt === ds + 1) d = dt;
    if (us !== undefined && ut !== undefined && us === ut + 1) d = d === null ? us : Math.min(d, us);
    if (d === null) continue;
    outEdges.add(e);
    edgeDepth.set(e, d);
    if (d > maxSeen) maxSeen = d;
  }
  const nodes = new Map();
  for (const id of ids) nodes.set(id, depthOf.get(id));
  return { nodes, edges: outEdges, edgeDepth, maxDepth: maxSeen, truncated };
}

/** 段 depth の明るさ 0..1。開始時刻 depth*STEP から FADE 秒で 1 へ。reduced なら 1 */
export function lineageLevel(depth, elapsed, reduced = false) {
  if (reduced) return 1;
  const t = (elapsed - depth * LINEAGE_STEP_SEC) / LINEAGE_FADE_SEC;
  return t <= 0 ? 0 : t >= 1 ? 1 : t;
}

/** view = { result, elapsed, duration, reduced }。reduced は開始時に elapsed = duration にして表す */
export function createLineageView(result, reduced = false) {
  const duration = lineageDuration(result.maxDepth);
  return { result, elapsed: reduced ? duration : 0, duration, reduced };
}

/** 切り替えなどで集合だけ作り直す。経過秒は保つ（光り直さない）。duration は新しい集合の最大段で決める */
export function rebuildLineageView(view, result) {
  const duration = lineageDuration(result.maxDepth);
  return { result, elapsed: Math.min(view.elapsed, duration), duration, reduced: view.reduced };
}

export function lineageNodeFactor(view, id) {
  if (!view) return 1;
  const depth = view.result.nodes.get(id);
  if (depth === undefined) return LINEAGE_DIM_OPACITY;
  const level = lineageLevel(depth, view.elapsed, view.reduced);
  return LINEAGE_DIM_OPACITY + (1 - LINEAGE_DIM_OPACITY) * level;
}

/**
 * 系譜の辺: final = 太線の最終値（dim 1.5 の edgeAlphas）、dimmed = 番が来る前の細線（dim 0.06 の edgeAlphas）。
 * 系譜外・view が null なら null（呼び出し側は従来の値を使う）
 */
export function lineageEdgeAlphas(view, edge, final, dimmed) {
  if (!view) return null;
  const depth = view.result.edgeDepth.get(edge);
  if (depth === undefined) return null;
  const level = lineageLevel(depth, view.elapsed, view.reduced);
  return { base: dimmed.base * (1 - level), emphasis: final.emphasis * level };
}

export function lineageNeedsFrame(view) {
  return view !== null && view !== undefined && view.elapsed < view.duration;
}

/**
 * 経過秒を進める。draw: このフレームを描くか（進める前 < duration）。keep: 次のフレームが要るか（進めた後 < duration）
 */
export function advanceLineage(view, dt, reduced = false) {
  if (!view) return { view: null, draw: false, keep: false };
  const before = view.elapsed;
  const step = reduced || !(dt > 0) ? 0 : dt;
  const elapsed = reduced ? view.duration : Math.min(before + step, view.duration);
  const next = elapsed === before ? view : { ...view, elapsed };
  return { view: next, draw: before < view.duration, keep: elapsed < view.duration };
}

/** ボタンの既定文言（地図側 config.js の文言が無くても動く） */
export const LINEAGE_STRINGS = Object.freeze({
  ja: Object.freeze({ lineageBtn: '系譜をたどる' }),
  en: Object.freeze({ lineageBtn: 'Trace lineage' }),
});
