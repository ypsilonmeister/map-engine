// スマホの詳細ボトムシート: 段階の移り方と、選択球をシートの上に保つ view offset の計算。
// 純関数のみ（DOM / three.js 非依存）。座標はすべてキャンバス（#stage）基準の CSS px。

/** ハンドルの aria-label の既定文言（地図側の上書きが無いとき用） */
export const SHEET_STRINGS = Object.freeze({
  ja: Object.freeze({ sheetExpand: '詳細を広げる', sheetCollapse: '詳細を縮める' }),
  en: Object.freeze({ sheetExpand: 'Expand details', sheetCollapse: 'Shrink details' }),
});

/**
 * 目標の縦オフセット。正の値は描画を上へ動かす。
 * nodeY はオフセット 0 のときの球の中心。currentOy で描いて可視領域に収まるなら currentOy を保つ。
 */
export function computeSheetOffsetY({ nodeY, nodeR, viewTop, sheetTop, currentOy = 0, margin = 12 }) {
  if (![nodeY, nodeR, viewTop, sheetTop].every(Number.isFinite)) return currentOy;
  const y = nodeY - currentOy;
  if (y - nodeR >= viewTop + margin && y + nodeR <= sheetTop - margin) return currentOy;
  return nodeY - (viewTop + sheetTop) / 2;
}

/** 目標へ指数で近づける。0.5px 未満になれば一致させる */
export function followOffset(current, target, dt, { tau = 0.08, reduced = false } = {}) {
  if (reduced) return target;
  const next = target + (current - target) * Math.exp(-Math.max(dt, 0) / tau);
  return Math.abs(target - next) < 0.5 ? target : next;
}

/** シートの最終位置の上端。transform（開閉の遷移）に依存しない */
export function sheetTopInCanvas({ viewportH, sheetBottom, sheetHeight, stageTop }) {
  return viewportH - sheetBottom - sheetHeight - stageTop;
}

/** 全文段の最大高さ。viewTop の下に band の帯を残し、通常段より低くはしない */
export function fullSheetMaxHeight({ viewportH, sheetBottom, stageTop, viewTop, band = 112, normalMax }) {
  return Math.max(viewportH - sheetBottom - (stageTop + viewTop + band), normalMax);
}

const STAGE_MOVES = {
  peek: { tap: 'normal', swipeUp: 'normal', swipeDown: 'closed' },
  normal: { tap: 'full', swipeUp: 'full', swipeDown: 'peek' },
  full: { tap: 'normal', swipeUp: 'full', swipeDown: 'normal' },
};

/** action: 'tap' | 'swipeUp' | 'swipeDown' | 'close' */
export function nextSheetStage(stage, action) {
  if (action === 'close') return 'closed';
  return STAGE_MOVES[stage]?.[action] ?? stage;
}
