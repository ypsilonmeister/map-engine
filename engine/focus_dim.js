// フォーカス減光（#18）: ノード選択時、選択ノードと直接つながる近傍だけを残し、他を沈める。
// 純関数のみ（DOM / three.js 非依存）。label_opacity.js・epoch_pulse.js と同じく「係数」を返し、
// 呼び出し側が既存の不透明度に掛けて合成する（どちらも相手の値を上書きしない）。

/** 近傍以外のノード（球とラベル）の不透明度。受け入れ条件は 0.2 以下。この1値だけを使う */
export const FOCUS_DIM_OPACITY = 0.15;
/** 減光へ移行するフェード秒数（reduced-motion では使わない）。復帰は常に即時 */
export const FOCUS_FADE_SEC = 0.25;

if (!(FOCUS_DIM_OPACITY >= 0 && FOCUS_DIM_OPACITY <= 0.2)) {
  throw new RangeError(`focus dim opacity must be within 0..0.2: ${FOCUS_DIM_OPACITY}`);
}

/**
 * 減光を有効にするかを決める唯一の場所。
 * 系譜の道（#10）が表示中は系譜が優先されるため無効。#10 の実装時は lineageActive を渡すだけでよい。
 */
export function focusEnabled({ selectedId, guideActive = false, lineageActive = false }) {
  return selectedId !== null && selectedId !== undefined && !guideActive && !lineageActive;
}

/** 残すノード集合: 選択ノード + 辺で直接つながる1段。無効なら null */
export function focusKeepSet(selectedId, edges, enabled) {
  if (!enabled) return null;
  const keep = new Set([selectedId]);
  for (const e of edges) {
    if (e.s === selectedId) keep.add(e.t);
    if (e.t === selectedId) keep.add(e.s);
  }
  return keep;
}

/**
 * 減光の度合い（0..1）を1フレーム進める。
 * 無効 → 即 0（復帰のアニメーションなし）。有効 → fade 秒で 1 へ。reduced なら即 1。
 */
export function stepFocusLevel(level, dt, { enabled, reduced, fadeSec = FOCUS_FADE_SEC }) {
  if (!enabled) return 0;
  if (reduced || !(fadeSec > 0)) return 1;
  return dt > 0 ? Math.min(1, level + dt / fadeSec) : level;
}

export function focusNeedsFrame(level, enabled) {
  return enabled && level < 1;
}

/** ノード1個に掛ける係数。近傍・無効（keep が null）・level 0 は 1。それ以外は 1 → FOCUS_DIM_OPACITY */
export function focusFactor(keep, id, level) {
  if (keep === null || level <= 0 || keep.has(id)) return 1;
  return level >= 1 ? FOCUS_DIM_OPACITY : FOCUS_DIM_OPACITY + (1 - FOCUS_DIM_OPACITY) * (1 - level);
}
