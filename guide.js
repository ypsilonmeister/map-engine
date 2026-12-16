// ガイド再生の状態遷移・自動送り時間・カメラ計算・遮蔽判定・タグ配置。純関数のみ（DOM / three.js 非依存）。

export const GUIDE_CAMERA_DURATION = 0.75;
export const GUIDE_MIN_STEP_SEC = 8;
export const GUIDE_CHARS_PER_SEC = 7;

export function createGuideState({ reduced = false } = {}) {
  return {
    active: false,
    storyId: null,
    step: 0,
    paused: false,
    pausedBeforeOverview: false,
    overview: false,
    elapsed: 0,
    reduced: Boolean(reduced),
  };
}

export function getStory(stories, storyId) {
  return stories.find(s => s.id === storyId) ?? null;
}

export function storyStepCount(story) {
  return Math.max(0, story.nodeIds.length - 1);
}

export function stepDuration(story, step) {
  const focus = story.focus[step] ?? [];
  let chars = 0;
  for (const idx of focus) {
    const s = story.text[idx];
    if (typeof s === 'string') chars += s.length;
  }
  const rate = story.charsPerSec ?? GUIDE_CHARS_PER_SEC;
  return Math.max(GUIDE_MIN_STEP_SEC, chars / rate);
}

export function start(state, stories, storyId) {
  const story = storyId ? getStory(stories, storyId) : stories[0];
  if (!story) return state;
  return {
    ...state,
    active: true,
    storyId: story.id,
    step: 0,
    paused: state.reduced,
    pausedBeforeOverview: false,
    overview: false,
    elapsed: 0,
  };
}

export function select(state, stories, storyId) {
  return start(state, stories, storyId);
}

export function next(state, stories) {
  if (!state.active) return state;
  const story = getStory(stories, state.storyId);
  if (!story) return state;
  const maxStep = storyStepCount(story) - 1;
  if (state.step >= maxStep) return state;
  const paused = state.overview ? state.pausedBeforeOverview : state.paused;
  return {
    ...state,
    step: state.step + 1,
    overview: false,
    paused,
    elapsed: 0,
  };
}

export function prev(state, stories) {
  if (!state.active) return state;
  if (state.step <= 0) return state;
  const paused = state.overview ? state.pausedBeforeOverview : state.paused;
  return {
    ...state,
    step: state.step - 1,
    overview: false,
    paused,
    elapsed: 0,
  };
}

export function togglePause(state) {
  if (!state.active) return state;
  if (state.overview) {
    return {
      ...state,
      overview: false,
      paused: state.reduced ? true : false,
    };
  }
  return {
    ...state,
    paused: !state.paused,
  };
}

export function pause(state) {
  if (!state.active || state.paused) return state;
  return { ...state, paused: true };
}

export function showOverview(state) {
  if (!state.active) return state;
  if (state.overview) return state;
  return {
    ...state,
    pausedBeforeOverview: state.paused,
    paused: true,
    overview: true,
  };
}

export function exit(state) {
  return {
    ...state,
    active: false,
    storyId: null,
    step: 0,
    paused: false,
    pausedBeforeOverview: false,
    overview: false,
    elapsed: 0,
  };
}

export function setReduced(state, reduced) {
  const r = Boolean(reduced);
  if (r === state.reduced) return state;
  if (r) {
    return {
      ...state,
      reduced: true,
      paused: state.active ? true : state.paused,
      pausedBeforeOverview: state.active ? true : state.pausedBeforeOverview,
    };
  }
  return {
    ...state,
    reduced: false,
  };
}

export function tick(state, stories, dt) {
  if (!state.active || state.paused || state.overview || !(dt > 0)) return state;
  const story = getStory(stories, state.storyId);
  if (!story) return state;
  const maxStep = storyStepCount(story) - 1;
  if (state.step >= maxStep) return state;
  const elapsed = state.elapsed + dt;
  const dur = stepDuration(story, state.step);
  if (elapsed >= dur) {
    return {
      ...state,
      step: state.step + 1,
      elapsed: 0,
    };
  }
  return { ...state, elapsed };
}

export function easeInOutCubic(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

// ---- ベクトル補助 ----
function sub(a, b) { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
function add(a, b) { return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }; }
function scale(a, s) { return { x: a.x * s, y: a.y * s, z: a.z * s }; }
function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}
function len(a) { return Math.hypot(a.x, a.y, a.z); }
function normalize(a, fallback = { x: 0, y: 0, z: 1 }) {
  const l = len(a);
  return l > 1e-8 ? { x: a.x / l, y: a.y / l, z: a.z / l } : { ...fallback };
}

/**
 * 焦点表示のカメラ位置・注視点・viewOffset を計算する。
 * 有効領域 [left, W - right] × [top, H - bottom] 内に、両ノードの球とラベルが入る距離を返す。
 */
export function computeFocusCamera({
  posA,
  posB,
  extentA = { r: 2, labelHalfW: 8, labelY: 3.5, labelHalfH: 1.5 },
  extentB = { r: 2, labelHalfW: 8, labelY: 3.5, labelHalfH: 1.5 },
  currentCamPos = { x: 0, y: 34, z: 128 },
  viewport,
  margin = 1.25,
  minDistance = 18,
}) {
  const W = Math.max(viewport.width, 1);
  const H = Math.max(viewport.height, 1);
  const fovY = viewport.fovY ?? 55;
  const inset = {
    top: Math.max(0, viewport.inset?.top ?? 0),
    right: Math.max(0, viewport.inset?.right ?? 0),
    bottom: Math.max(0, viewport.inset?.bottom ?? 0),
    left: Math.max(0, viewport.inset?.left ?? 0),
  };

  const w = Math.max(W - inset.left - inset.right, 1);
  const h = Math.max(H - inset.top - inset.bottom, 1);
  const tanHalfFov = Math.tan((fovY * Math.PI) / 360);
  const tanY = tanHalfFov * (h / H);
  const tanX = tanHalfFov * (w / H);

  const mid = scale(add(posA, posB), 0.5);
  const edge = sub(posB, posA);
  const edgeLen = len(edge);
  const eHat = edgeLen > 1e-6 ? scale(edge, 1 / edgeLen) : { x: 1, y: 0, z: 0 };

  const worldUp = { x: 0, y: 1, z: 0 };

  // 今の視線から辺方向の成分を除き、辺が奥行きにつぶれない方向を選ぶ
  const rawView = sub(currentCamPos, mid);
  const proj = dot(rawView, eHat);
  const perp = sub(rawView, scale(eHat, proj));
  let viewDir;
  if (len(perp) > 1e-4) {
    viewDir = normalize(perp);
  } else {
    // 視線が辺と平行なときのフォールバック（辺に直交する水平寄りの向き）
    const ref = Math.abs(eHat.y) < 0.9 ? worldUp : { x: 1, y: 0, z: 0 };
    viewDir = normalize(cross(eHat, ref), { x: 0, y: 0, z: 1 });
  }

  // camera.up = (0, 1, 0) との退化（真上・真下見下ろし）を避ける
  if (Math.abs(viewDir.y) > 0.95) {
    const horiz = cross(eHat, worldUp);
    if (len(horiz) > 1e-4) {
      const hDir = normalize(horiz);
      viewDir = normalize(add(scale(viewDir, 0.3), scale(hDir, 0.95)));
    } else {
      viewDir = { x: 0, y: 0, z: 1 };
    }
  }

  const fwd = scale(viewDir, -1);
  const rightAxis = normalize(cross(fwd, worldUp), { x: 1, y: 0, z: 0 });
  const upAxis = normalize(cross(rightAxis, fwd), worldUp);
  const upDotWorldUp = Math.max(0, dot(upAxis, worldUp));

  const nodes = [
    { pos: posA, ext: extentA },
    { pos: posB, ext: extentB },
  ];

  let maxHalfX = 0;
  let maxHalfY = 0;
  let maxR = 0;

  for (const { pos, ext } of nodes) {
    const r = ext.r ?? 2;
    const labelHalfW = ext.labelHalfW ?? 8;
    const labelY = ext.labelY ?? (r + 1.5);
    const labelHalfH = ext.labelHalfH ?? 1.5;
    maxR = Math.max(maxR, r);

    const rel = sub(pos, mid);
    const rx = dot(rel, rightAxis);
    const ry = dot(rel, upAxis);

    const hx = Math.abs(rx) + Math.max(r, labelHalfW);
    const labelTop = labelY * upDotWorldUp + labelHalfH;
    const hyUp = Math.max(0, ry + Math.max(r, labelTop));
    const hyDown = Math.max(0, -ry + r);

    maxHalfX = Math.max(maxHalfX, hx);
    maxHalfY = Math.max(maxHalfY, hyUp, hyDown);
  }

  const distX = (maxHalfX * margin) / tanX;
  const distY = (maxHalfY * margin) / tanY;
  const distance = Math.max(distX, distY, minDistance) + maxR;

  const position = add(mid, scale(viewDir, distance));
  const viewOffset = {
    fullWidth: W,
    fullHeight: H,
    x: (inset.right - inset.left) / 2,
    y: (inset.bottom - inset.top) / 2,
    width: W,
    height: H,
  };

  return {
    position,
    target: mid,
    viewOffset,
    distance,
    basis: { right: rightAxis, up: upAxis, viewDir },
  };
}

/**
 * 初期カメラおよび「全体へ戻る」のカメラ位置・注視点を計算する。
 * 縦長・横長のどちらでも外接球が収まる距離を返す。
 */
export function computeOverviewCamera({
  positions = [],
  viewport,
  minRadius = 62,
  padding = 1.12,
  direction = { x: 0, y: 34, z: 128 },
}) {
  const W = Math.max(viewport.width, 1);
  const H = Math.max(viewport.height, 1);
  const fovY = viewport.fovY ?? 55;

  let cx = 0, cy = 0, cz = 0;
  if (positions.length > 0) {
    for (const p of positions) {
      cx += p.x; cy += p.y; cz += p.z;
    }
    cx /= positions.length;
    cy /= positions.length;
    cz /= positions.length;
  }
  const center = { x: cx, y: cy, z: cz };

  let radius = minRadius;
  for (const p of positions) {
    const d = Math.hypot(p.x - cx, p.y - cy, p.z - cz) + 6;
    if (d > radius) radius = d;
  }

  const tanY = Math.tan((fovY * Math.PI) / 360);
  const tanX = tanY * (W / H);
  const dist = Math.max(radius / tanY, radius / tanX) * padding;
  const dir = normalize(direction, { x: 0, y: 0.2567, z: 0.9665 });

  return {
    position: add(center, scale(dir, dist)),
    target: center,
    distance: dist,
    radius,
  };
}

function distPointToRect(px, py, rect) {
  const cx = Math.min(Math.max(px, rect.left), rect.right);
  const cy = Math.min(Math.max(py, rect.top), rect.bottom);
  return Math.hypot(px - cx, py - cy);
}

/**
 * 非主役ノードが主役の球・ラベル・辺の手前に重なっているかを判定する。
 * depth はカメラ前方距離（正、小さいほど手前）。
 */
export function isOccludingNode(candidate, focus) {
  if (!candidate || !focus) return false;
  if (!(candidate.depth > 0)) return false;

  const { x, y, r, depth } = candidate;
  const depthTol = focus.depthTolerance ?? 0.25;

  // 主役2ノードの球とラベル
  for (const node of focus.nodes ?? []) {
    if (depth >= node.depth - depthTol) continue;
    if (Math.hypot(x - node.x, y - node.y) < r + node.r) return true;
    if (node.labelRect && distPointToRect(x, y, node.labelRect) < r) return true;
  }

  // 主役の辺（線分）
  if (focus.edge) {
    const { ax, ay, depthA, bx, by, depthB, halfWidth = 4 } = focus.edge;
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 > 1e-6 ? Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / l2, 0), 1) : 0;
    const edgeDepth = depthA + (depthB - depthA) * t;
    if (depth < edgeDepth - depthTol) {
      const px = ax + dx * t;
      const py = ay + dy * t;
      if (Math.hypot(x - px, y - py) < r + halfWidth) return true;
    }
  }

  return false;
}

function rectOverlapArea(a, b) {
  const ox = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const oy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return ox * oy;
}

/**
 * 主役の辺の種別タグ (#edgeTag) の配置位置（中心座標）を計算する。
 * 基本は辺の中点に置き、ノード名ラベルと重なる場合は法線方向へずらし、有効領域の内側に収める。
 */
export function computeEdgeTagPos({
  ax, ay, bx, by,
  labelRects = [],
  tagWidth = 100,
  tagHeight = 28,
  bounds,
  pad = 8,
}) {
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  const dx = bx - ax;
  const dy = by - ay;
  const l = Math.hypot(dx, dy);
  const nx = l > 1e-3 ? -dy / l : 0;
  const ny = l > 1e-3 ? dx / l : -1;

  const halfW = tagWidth / 2;
  const halfH = tagHeight / 2;
  const minX = (bounds?.left ?? 0) + halfW + pad;
  const maxX = Math.max(minX, (bounds?.right ?? 1000) - halfW - pad);
  const minY = (bounds?.top ?? 0) + halfH + pad;
  const maxY = Math.max(minY, (bounds?.bottom ?? 1000) - halfH - pad);

  const step = Math.max(tagHeight + 6, 30);
  const offsets = [0, step, -step, step * 2, -step * 2, step * 3, -step * 3];

  let best = null;
  let bestScore = Infinity;

  for (const off of offsets) {
    const cx = Math.min(Math.max(mx + nx * off, minX), maxX);
    const cy = Math.min(Math.max(my + ny * off, minY), maxY);
    const rect = {
      left: cx - halfW,
      right: cx + halfW,
      top: cy - halfH,
      bottom: cy + halfH,
    };
    let overlap = 0;
    for (const lr of labelRects) overlap += rectOverlapArea(rect, lr);
    if (overlap === 0) return { x: cx, y: cy };
    if (overlap < bestScore) {
      bestScore = overlap;
      best = { x: cx, y: cy };
    }
  }

  return best ?? { x: Math.min(Math.max(mx, minX), maxX), y: Math.min(Math.max(my, minY), maxY) };
}

// ---- 全景の fit（実座標を投影して距離を決める） ----
// points: [{ x, y, z, r, up, labelY, labelHalfW }]
//   r は球の半径、up は中心から上に確保する量、labelY/labelHalfW はラベル中心の高さと等倍の半幅。
// viewport: { width, height, fovY }

export const FIT_MARGIN = 1.08;
export const LABEL_DEPTH_EPS = 1e-9;
const FIT_LABEL_H = 40 / 14;
const FIT_LABEL_MIN_PX = 14;
const ORBIT_STEPS = 32;
const DEFAULT_DIRECTION = { x: 0, y: 34, z: 128 };

function fitBasis(direction) {
  const viewDir = normalize(direction, normalize(DEFAULT_DIRECTION));
  const fwd = scale(viewDir, -1);
  const right = normalize(cross(fwd, { x: 0, y: 1, z: 0 }), { x: 1, y: 0, z: 0 });
  return { viewDir, fwd, right, up: normalize(cross(right, fwd), { x: 0, y: 1, z: 0 }) };
}

function fitTangents({ width, height, fovY = 55 }, margin) {
  const tanY = Math.tan((fovY * Math.PI) / 360);
  const H = Math.max(height, 1);
  const tanX = tanY * (Math.max(width, 1) / H);
  return {
    tanX: tanX / margin,
    tanY: tanY / margin,
    // 等倍ラベルの高さがちょうど最小表示高さになる深度
    dCap: (FIT_LABEL_H * H) / (2 * FIT_LABEL_MIN_PX * tanY),
  };
}

/** 等倍ラベルが左右に収まるために必要な、ラベル中心の深度（dCap で打ち切る） */
export function labelDepthNeed(offsetX, halfW, tanXm, dCap) {
  return Math.min((Math.abs(offsetX) + halfW) / tanXm, dCap);
}

// 注視点と視線を固定して、全点を収める距離
function distanceFor(points, target, basis, tan) {
  let d = 0;
  for (const p of points) {
    const rel = sub(p, target);
    const x = dot(rel, basis.right), y = dot(rel, basis.up), z = dot(rel, basis.viewDir);
    const r = p.r ?? 0;
    d = Math.max(d,
      z + (Math.abs(x) + r) / tan.tanX,
      z + Math.max(y + (p.up ?? r), r - y) / tan.tanY);
    if (p.labelHalfW) {
      const q = { x: rel.x, y: rel.y + (p.labelY ?? 0), z: rel.z };
      d = Math.max(d, dot(q, basis.viewDir)
        + labelDepthNeed(dot(q, basis.right), p.labelHalfW, tan.tanX, tan.dCap));
    }
  }
  return d;
}

export function requiredDistance(points, target, direction, viewport, margin = FIT_MARGIN) {
  return distanceFor(points, target, fitBasis(direction), fitTangents(viewport, margin));
}

/** orbit は自動回転用：どの方位角でも収まる距離にする */
export function computeFitCamera({
  points, viewport, direction = DEFAULT_DIRECTION, margin = FIT_MARGIN, orbit = false,
}) {
  if (!points || points.length === 0) return computeOverviewCamera({ positions: [], viewport, direction });
  const basis = fitBasis(direction);
  const tan = fitTangents(viewport, margin);
  const range = axis => {
    let lo = Infinity, hi = -Infinity;
    for (const p of points) {
      const v = axis ? dot(p, axis) : 0;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    return (lo + hi) / 2;
  };
  let target;
  let distance = 0;
  if (orbit) {
    target = {
      x: range({ x: 1, y: 0, z: 0 }),
      y: range({ x: 0, y: 1, z: 0 }),
      z: range({ x: 0, y: 0, z: 1 }),
    };
    const v = basis.viewDir;
    for (let i = 0; i < ORBIT_STEPS; i++) {
      const a = (i / ORBIT_STEPS) * Math.PI * 2;
      const dir = { x: v.x * Math.cos(a) + v.z * Math.sin(a), y: v.y, z: v.z * Math.cos(a) - v.x * Math.sin(a) };
      distance = Math.max(distance, distanceFor(points, target, fitBasis(dir), tan));
    }
  } else {
    target = add(add(scale(basis.right, range(basis.right)), scale(basis.up, range(basis.up))),
      scale(basis.viewDir, range(basis.viewDir)));
    distance = distanceFor(points, target, basis, tan);
  }
  return { position: add(target, scale(basis.viewDir, distance)), target, distance };
}

export function projectToScreen(p, cam, viewport) {
  const basis = fitBasis(sub(cam.position, cam.target));
  const tan = fitTangents(viewport, 1);
  const rel = sub(p, cam.position);
  const depth = dot(rel, basis.fwd);
  return {
    x: (dot(rel, basis.right) / (depth * tan.tanX) * 0.5 + 0.5) * viewport.width,
    y: (-dot(rel, basis.up) / (depth * tan.tanY) * 0.5 + 0.5) * viewport.height,
    depth,
  };
}

/** 全点（半径込み）が描画領域の中央 1/margin に入るか。ラベルは深度で判定する。 */
export function fitsInView(points, cam, viewport, margin = 1) {
  const offset = sub(cam.position, cam.target);
  // distanceFor と同じ式：現在の距離が必要距離以上なら収まっている
  return len(offset) >= distanceFor(points, cam.target, fitBasis(offset), fitTangents(viewport, margin))
    * (1 - LABEL_DEPTH_EPS);
}

/** 距離だけを広げる。不足が無ければ null */
export function ensureProvisionalFit(cam, points, viewport) {
  const offset = sub(cam.position, cam.target);
  const need = requiredDistance(points, cam.target, offset, viewport);
  if (!(need > len(offset) * (1 + LABEL_DEPTH_EPS))) return null;
  return add(cam.target, scale(normalize(offset), need));
}

function assign(dst, src) { dst.x = src.x; dst.y = src.y; dst.z = src.z; }

/**
 * 全景への補間の終点を実座標で差し替える（視線方向 anim.fitDir は保つ）。
 * restore は保存した構図を崩さず、不足する距離だけを補う。
 */
export function retargetFitAnim(anim, points, viewport) {
  if (anim.type === 'restore') {
    const next = ensureProvisionalFit({ position: anim.endPos, target: anim.endTarget }, points, viewport);
    if (next) assign(anim.endPos, next);
    return;
  }
  const fit = computeFitCamera({ points, viewport, direction: anim.fitDir });
  assign(anim.endPos, fit.position);
  assign(anim.endTarget, fit.target);
}

export const FULL_VIEW_MODES = new Set(['auto-provisional', 'auto-settled', 'overview', 'guide-overview']);

export function nextCameraMode(mode, event) {
  switch (event) {
    case 'controls-start':
    case 'node-drag-confirm':
    case 'select-move':
      return { mode: 'manual', dropAnim: true };
    case 'overview':
    case 'guide-overview':
    case 'guide-focus':
      return { mode: event, dropAnim: false };
    case 'freeze-fit':
      return { mode: mode === 'auto-provisional' ? 'auto-settled' : mode, dropAnim: false };
    case 'reduced-start':
      return { mode: 'auto-settled', dropAnim: false };
    default:
      return { mode, dropAnim: false };
  }
}

/**
 * ガイド終了時の復元先。saved: { position, target, mode, width, height }
 * 手動の視点はそのまま。全景は、画面寸法が変わっていれば fit し直し、切れるなら距離を補う。
 */
export function restoreCamera(saved, points, viewport) {
  const keep = { position: saved.position, target: saved.target, correction: 'none' };
  if (!FULL_VIEW_MODES.has(saved.mode)) return keep;
  const offset = sub(saved.position, saved.target);
  if (saved.width !== viewport.width || saved.height !== viewport.height) {
    const fit = computeFitCamera({ points, viewport, direction: offset });
    return { position: fit.position, target: fit.target, correction: 'refit' };
  }
  if (fitsInView(points, saved, viewport, 1)) return keep;
  const position = ensureProvisionalFit(saved, points, viewport);
  return position ? { position, target: saved.target, correction: 'extend' } : keep;
}
