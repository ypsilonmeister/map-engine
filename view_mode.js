// 2D/3D 表示切替の純関数。奥行き（z）を圧縮して平面に寄せる「2D表示」の
// 圧縮率と、その遷移（アニメーション）の進行を管理する。
// 座標そのものの書き換え（pos.z への factor の適用）は app.js 側の役目。

export const Z_SCALE_2D = 0.12; // 2D表示での z の圧縮率（0にはしない: 薄く残す）
export const Z_ANIM_SEC = 0.6;  // 切替遷移の秒数

export const VIEW_MODE_STRINGS = {
  ja: { to2d: '2D表示', to3d: '3D表示' },
  en: { to2d: '2D view', to3d: '3D view' },
};

export function createViewMode() {
  return { mode: '3d', zScale: 1, anim: null };
}

export function targetZScale(mode) {
  return mode === '2d' ? Z_SCALE_2D : 1;
}

export function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

// 切替を始める。遷移の途中でも、現在値から逆方向へ張り直す
export function toggleViewMode(state) {
  const mode = state.mode === '2d' ? '3d' : '2d';
  return {
    mode,
    zScale: state.zScale,
    anim: { from: state.zScale, to: targetZScale(mode), elapsed: 0 },
  };
}

// dt 秒進める。factor は「前フレームの zScale との比」で、pos.z へそのまま掛ける。
// reduced（動きを減らす設定）では一気に完了させる
export function stepViewMode(state, dt, reduced = false) {
  if (!state.anim) return { state, factor: 1, done: true };
  const elapsed = reduced ? Z_ANIM_SEC : state.anim.elapsed + Math.max(dt, 0);
  const t = Math.min(elapsed / Z_ANIM_SEC, 1);
  const zScale = state.anim.from + (state.anim.to - state.anim.from) * easeInOutCubic(t);
  const factor = zScale / state.zScale;
  const done = t >= 1;
  return {
    state: { mode: state.mode, zScale, anim: done ? null : { ...state.anim, elapsed } },
    factor,
    done,
  };
}
