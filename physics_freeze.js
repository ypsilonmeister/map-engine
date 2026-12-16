// 物理の収束凍結・オンデマンド描画・静止配置・辺バッファ更新・計測カウンタ。
// 純関数と小さな状態機械のみ（DOM / three.js 非依存）。app.js から使い、tests/ で検証する。

// 収束判定の初期値（実測で調整する）。速度はワールド単位/秒、時間は物理時間（秒）。
export const FREEZE = {
  speedThreshold: 0.5,
  holdSec: 0.75,
  // 冷却：最後に物理を起こしてから coolStartSec（物理時間）は通常どおり動かし、
  // その後は力を exp(-(t - coolStartSec)/coolTauSec) で弱め、減衰を最大 coolExtraDamping だけ足す。
  // 力と減衰をそのままにすると、周辺の鎖の大きな揺れと全体の再配置が続いて 60 秒以上止まらない
  // （3地図のオフライン計算で 60〜150 秒、閾値付近で止まらない例もあった）ため。
  coolStartSec: 12,
  coolTauSec: 4,
  coolExtraDamping: 1,
};

/**
 * 冷却係数（1 → 0）。sinceWake は最後に物理を起こしてからの物理時間（秒）。
 * 力に掛け、(1 - heat) × coolExtraDamping を減衰に足す。起こすたびに 1 に戻る。
 */
export function coolingHeat(sinceWake, {
  start = FREEZE.coolStartSec,
  tau = FREEZE.coolTauSec,
} = {}) {
  if (!(sinceWake > start)) return 1;
  return Math.exp(-(sinceWake - start) / tau);
}

/**
 * 1フレーム分の収束判定。サブステップごとの最大速度がすべて閾値以下なら、
 * そのフレームの物理時間 dt を一度だけ加算し、連続時間が holdSec に達したら凍結する。
 * 閾値超過・外部からの中断（ドラッグ中・対象集合の変化など）は連続時間をゼロに戻す。
 * dt が 0（休止からの復帰直後）のフレームは連続時間を変えない。
 */
export function updateCalm(calm, {
  maxSpeeds = [],
  dt = 0,
  interrupted = false,
  threshold = FREEZE.speedThreshold,
  hold = FREEZE.holdSec,
} = {}) {
  if (interrupted) return { calm: 0, freeze: false };
  for (const s of maxSpeeds) {
    if (!(s <= threshold)) return { calm: 0, freeze: false };
  }
  if (!(dt > 0)) return { calm, freeze: false };
  const next = calm + dt;
  return { calm: next, freeze: next >= hold };
}

/** 次のフレームを予約し続ける必要があるか（描画は伴わない時計だけの継続も含む）。 */
export function needsAnotherFrame(s) {
  return Boolean(
    s.physicsRunning
    || s.cameraAnimating
    || s.autoRotating
    || s.appearPending
    || s.introAnimating
    || s.guideClockRunning,
  );
}

/**
 * requestAnimationFrame の予約を常に高々1件に保つスケジューラ。
 * - invalidate(): 再描画が必要なことを記録し、予約がなければ1件入れる。
 * - フレーム中の invalidate は、onFrame が takeInvalidation() を呼ぶ前なら当該フレームにまとまる。
 *   呼んだ後（描画後）に届いた要求は残り、次のフレームを予約する。
 * - onFrame(dt, takeInvalidation) が true を返す間は次のフレームを予約する。
 *   予約が途切れたら前回時刻を破棄し、再開初回の dt は 0 とする。
 * - suspend()/resume(): タブ非表示で予約を解除し、復帰時は時計をリセットして再描画する。
 */
export function createFrameScheduler({ requestFrame, cancelFrame, isHidden = () => false }) {
  let handle = 0;
  let pending = false;
  let inFrame = false;
  let lastTime = null;
  let onFrame = () => false;

  function schedule() {
    if (handle || inFrame || isHidden()) return;
    handle = requestFrame(run);
  }
  function takeInvalidation() {
    const p = pending;
    pending = false;
    return p;
  }
  function run(now) {
    handle = 0;
    inFrame = true;
    const dt = lastTime === null ? 0 : Math.max(0, (now - lastTime) / 1000);
    lastTime = now;
    let keepGoing = false;
    try {
      keepGoing = Boolean(onFrame(dt, takeInvalidation));
    } finally {
      inFrame = false;
    }
    if (keepGoing || pending) schedule();
    if (!handle) lastTime = null;
  }

  return {
    setFrame(fn) { onFrame = fn; },
    invalidate() { pending = true; schedule(); },
    wake() { schedule(); },
    suspend() {
      if (handle) cancelFrame(handle);
      handle = 0;
      lastTime = null;
    },
    resume() {
      lastTime = null;
      pending = true;
      schedule();
    },
    get scheduled() { return handle !== 0; },
    get pending() { return pending; },
  };
}

// R2 低食い違い列（プラスチック数）。方位と高さを半径の順序と無相関にするために使う。
const PLASTIC = 1.324717957244746;
const R2_A1 = 1 / PLASTIC;
const R2_A2 = 1 / (PLASTIC * PLASTIC);

/**
 * 動きを減らす設定用の分野別静止配置（O(N)）。
 * 各分野のノードをデータ順の連番 i（0 始まり、個数 n）で、分野中心の周りの球の体積に一様に詰める。
 *   半径 r_i = R · ∛((i + 0.5) / n)、R = spacing · ∛n
 * で密度を一定にする（球面に並べて R ∝ ∛n とすると、ノード数が多い分野ほど間隔が狭くなるため）。
 * spacing はおおよその隣接間隔の 1/1.6（既定 7 で約 11。物理のバネ自然長 15 に近い密度）。
 * 方向は R2 列で決め、半径の大小と方向が偏らないようにする。単独ノードは中心に置く。
 * 中心を持たない分野のノードは原点の周りに同じ規則で置く。
 * 分野どうしが重ならないよう、最大の分野の R が中心間（中心なしのノードがあれば原点も含む）の
 * 最短距離の 0.45 倍に収まるまで、中心を原点から一様に遠ざける（縮めて詰めることはしない）。
 *
 * @param nodes [{ id, group }]
 * @param centers Map<group, {x,y,z}>
 * @returns Map<id, {x,y,z}>
 */
export function staticLayout(nodes, centers, { spacing = 7 } = {}) {
  const keyOf = n => (centers.has(n.group) ? n.group : null);
  const counts = new Map();
  for (const n of nodes) {
    const k = keyOf(n);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const pts = [...centers.keys()].filter(g => counts.has(g)).map(g => centers.get(g));
  if (counts.has(null)) pts.push({ x: 0, y: 0, z: 0 });
  let minDist = Infinity;
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y, pts[i].z - pts[j].z);
      if (d > 0 && d < minDist) minDist = d;
    }
  }
  let maxCount = 1;
  for (const c of counts.values()) maxCount = Math.max(maxCount, c);
  const needR = spacing * Math.cbrt(maxCount);
  const scale = Number.isFinite(minDist) ? Math.max(1, needR / (0.45 * minDist)) : 1;

  const seen = new Map();
  const out = new Map();
  for (const n of nodes) {
    const k = keyOf(n);
    const c0 = k === null ? { x: 0, y: 0, z: 0 } : centers.get(k);
    const c = { x: c0.x * scale, y: c0.y * scale, z: c0.z * scale };
    const count = counts.get(k);
    const i = seen.get(k) ?? 0;
    seen.set(k, i + 1);
    if (count === 1) {
      out.set(n.id, c);
      continue;
    }
    const R = spacing * Math.cbrt(count);
    const r = R * Math.cbrt((i + 0.5) / count);
    const u = (0.5 + (i + 1) * R2_A1) % 1;
    const v = (0.5 + (i + 1) * R2_A2) % 1;
    const y = 1 - 2 * u;
    const rxy = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = 2 * Math.PI * v;
    out.set(n.id, {
      x: c.x + r * rxy * Math.cos(phi),
      y: c.y + r * y,
      z: c.z + r * rxy * Math.sin(phi),
    });
  }
  return out;
}

/**
 * 2頂点の線分（THREE.Line の position と lineDistance 属性の配列）を直接書き換える。
 * Float32 精度で値が変わった配列だけを changed として返す（needsUpdate の判断に使う）。
 * dist は null 可（実線は距離属性を持たない）。
 */
export function writeSegment(posArr, distArr, a, b) {
  const vals = [a.x, a.y, a.z, b.x, b.y, b.z];
  let posChanged = false;
  for (let i = 0; i < 6; i++) {
    const f = Math.fround(vals[i]);
    if (posArr[i] !== f) {
      posArr[i] = f;
      posChanged = true;
    }
  }
  let distChanged = false;
  if (distArr) {
    const len = Math.fround(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
    if (distArr[0] !== 0) { distArr[0] = 0; distChanged = true; }
    if (distArr[1] !== len) { distArr[1] = len; distChanged = true; }
  }
  return { posChanged, distChanged };
}

/**
 * 計測用カウンタ（?perf=1 のときのみ有効）。無効時はすべて no-op。
 * snapshot() は累積値のコピーを返す。2回の差分で静止中の処理回数を確認する。
 */
export function createPerf(enabled, now = () => 0, { speedHistory = 600 } = {}) {
  const counters = Object.create(null);
  const speeds = [];
  const marks = Object.create(null);
  if (!enabled) {
    const noop = () => {};
    return { enabled: false, count: noop, speed: noop, mark: noop, snapshot: () => null };
  }
  return {
    enabled: true,
    count(name, n = 1) { counters[name] = (counters[name] ?? 0) + n; },
    speed(v) {
      speeds.push([Math.round(now()), v]);
      if (speeds.length > speedHistory) speeds.shift();
    },
    mark(name) {
      const t = Math.round(now());
      if (!(name in marks)) marks[name] = [];
      marks[name].push(t);
    },
    snapshot(extra = {}) {
      return {
        t: Math.round(now()),
        counters: { ...counters },
        marks: Object.fromEntries(Object.entries(marks).map(([k, v]) => [k, [...v]])),
        speeds: speeds.slice(-60),
        ...extra,
      };
    },
  };
}
