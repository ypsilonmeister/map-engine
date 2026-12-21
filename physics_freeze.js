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
    || s.guideClockRunning
    || s.epochPulsing
    || s.bloomAnimating
    || s.focusFading
    || s.edgeFlowing
    || s.lineageAnimating,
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
export function staticLayout(nodes, centers, { spacing = 7, keyOf = null } = {}) {
  const key = keyOf ?? (n => (centers.has(n.group) ? n.group : null));
  const counts = new Map();
  for (const n of nodes) {
    const k = key(n);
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
    const k = key(n);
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
 * 動きを減らす設定に切り替えた時点で、まだ広がっていないノードの置き場所を決める（O(N + E)）。
 * settled は、物理の対象として凍結を経たノードの集合（出現で原点付近に戻したノードは外す）。
 * - 表示中ノードの半分以上、または全ノード（非表示を含む）の半分以上が未収束なら、全ノードを静止配置に
 *   置き換える（mode 'full'）。起動直後、年代を大きく進めた直後、収束前に年代を戻して少数だけで凍結した後など。
 * - そうでなければ未収束ノードだけを、収束済みの隣接ノードの重心（なければ同じ分野の収束済みノードの重心、
 *   それもなければ静止配置の座標）を基点に置く（mode 'partial'）。同じ基点を使うノードが k 件あれば、
 *   j 番目（0 始まり）を半径 offset·∛(j+1) の球殻に R2 列の向きで置き、半径 offset·∛k の球に一様に散らす
 *   （同じ半径の球面に集めると、件数が多いと重なるため。隣接間隔はおおよそ offset 程度に保たれる）。
 * - 未収束ノードがなければ何もしない（mode 'none'）。
 * 非表示の未収束ノードも置き直す（動きを減らす設定では出現時に spawn しないため、そのまま再表示される）。
 *
 * @returns {{ mode: 'none'|'full'|'partial', moves: Map<id, {x,y,z}> }}
 */
export function reducedPlacement({
  nodes, edges, positions, settled, isVisible, staticPos, offset = 6,
}) {
  const unsettled = nodes.filter(n => !settled.has(n.id));
  if (unsettled.length === 0) return { mode: 'none', moves: new Map() };
  let visible = 0;
  let visibleUnsettled = 0;
  for (const n of nodes) {
    if (!isVisible(n.id)) continue;
    visible++;
    if (!settled.has(n.id)) visibleUnsettled++;
  }
  if (visible === 0 || visibleUnsettled * 2 >= visible || unsettled.length * 2 >= nodes.length) {
    return { mode: 'full', moves: new Map(staticPos) };
  }

  const nbrs = new Map();
  for (const e of edges) {
    if (!nbrs.has(e.s)) nbrs.set(e.s, []);
    if (!nbrs.has(e.t)) nbrs.set(e.t, []);
    nbrs.get(e.s).push(e.t);
    nbrs.get(e.t).push(e.s);
  }
  const groupSum = new Map();
  for (const n of nodes) {
    if (!settled.has(n.id)) continue;
    const p = positions.get(n.id);
    const g = groupSum.get(n.group) ?? { x: 0, y: 0, z: 0, k: 0 };
    g.x += p.x; g.y += p.y; g.z += p.z; g.k++;
    groupSum.set(n.group, g);
  }
  const moves = new Map();
  const anchorCount = new Map(); // 基点ごとに何件置いたか
  unsettled.forEach(n => {
    let base = null;
    let sx = 0, sy = 0, sz = 0, k = 0;
    for (const m of nbrs.get(n.id) ?? []) {
      if (!settled.has(m)) continue;
      const p = positions.get(m);
      sx += p.x; sy += p.y; sz += p.z; k++;
    }
    if (k > 0) {
      base = { x: sx / k, y: sy / k, z: sz / k };
    } else {
      const g = groupSum.get(n.group);
      if (g) base = { x: g.x / g.k, y: g.y / g.k, z: g.z / g.k };
    }
    if (!base) {
      moves.set(n.id, { ...staticPos.get(n.id) });
      return;
    }
    const key = `${base.x.toFixed(4)},${base.y.toFixed(4)},${base.z.toFixed(4)}`;
    const j = anchorCount.get(key) ?? 0;
    anchorCount.set(key, j + 1);
    const r = offset * Math.cbrt(j + 1);
    const u = (0.5 + (j + 1) * R2_A1) % 1;
    const v = (0.5 + (j + 1) * R2_A2) % 1;
    const y = 1 - 2 * u;
    const rxy = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = 2 * Math.PI * v;
    moves.set(n.id, {
      x: base.x + r * rxy * Math.cos(phi),
      y: base.y + r * y,
      z: base.z + r * rxy * Math.sin(phi),
    });
  });
  return { mode: 'partial', moves };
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

/**
 * 焼き込み座標（統合ビュー試作B1）: 全ノードが有限の x/y/z を持つときだけ、
 * その座標を初期配置として返す。1件でも欠ける・非数値があれば null を返し、
 * 呼び出し側は従来の初期配置（静止配置／原点付近）へフォールバックする。
 * 座標はビルド側で物理を収束まで回して焼き込んだもの（data.json の任意項目）。
 *
 * @param nodes [{ id, x?, y?, z? }]
 * @returns Map<id, {x,y,z}> | null
 */
export function bakedPositions(nodes) {
  if (!Array.isArray(nodes) || nodes.length === 0) return null;
  const out = new Map();
  for (const n of nodes) {
    if (!n || !Number.isFinite(n.x) || !Number.isFinite(n.y) || !Number.isFinite(n.z)) return null;
    out.set(n.id, { x: n.x, y: n.y, z: n.z });
  }
  return out;
}
