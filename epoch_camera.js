// エポック到着時にカメラを寄せる位置の計算。純関数のみ（DOM / three.js 非依存）。
// 寄せる対象の集合は epoch_pulse.js の relatedNodes（reducePulse が固定した related）をそのまま使う。
// 移動そのもの（イージング・中止）は、ガイドと同じ app.js の camAnim の仕組みに載せる。
import { computeFitCamera, projectToScreen } from './guide.js';

export const EPOCH_CAMERA = Object.freeze({
  minDistance: 24, // 関係ノードが少ない・近いときに寄りすぎない下限（ワールド単位）
  // 全景（全ノードを収める距離）に対する下限の割合。関係集合が小さいときは
  // ラベル寸法に引っ張られて寄りすぎる（実地: 単独ノードで画面いっぱい）ため、
  // 全景の半分弱よりは寄らない
  minOverviewRatio: 0.45,
  front2d: Object.freeze({ x: 0, y: 0.3, z: 1 }), // view_mode.js の 2D 切替と同じ正面寄りの視線方向
});

const len = v => Math.hypot(v.x, v.y, v.z);

/**
 * points: fitPoints() 形式（{x,y,z,r,up,labelY,labelHalfW}）の関係ノード。
 * current: { position, target }。3D では今の視線方向を保ち、2D では正面寄りの規則に従う。
 * zRatio: 2D 遷移の途中の座標を、遷移後の z 圧縮率に合わせる比（目標 zScale / 現在 zScale）。
 * overviewDistance: 全景を収める距離（0 なら下限は minDistance のみ）。
 * 戻り値: { position, target, distance }。points が空なら null（動かさない）
 */
export function epochCameraGoal({ points, viewport, current, is2d = false, zRatio = 1, overviewDistance = 0 }) {
  if (!points || points.length === 0) return null;
  const pts = zRatio === 1 ? points : points.map(p => ({ ...p, z: p.z * zRatio }));
  const offset = {
    x: current.position.x - current.target.x,
    y: current.position.y - current.target.y,
    z: current.position.z - current.target.z,
  };
  const direction = is2d || !(len(offset) > 1e-6) ? EPOCH_CAMERA.front2d : offset;
  const fit = computeFitCamera({ points: pts, viewport, direction });
  const floor = Math.max(EPOCH_CAMERA.minDistance, overviewDistance * EPOCH_CAMERA.minOverviewRatio);
  if (fit.distance >= floor) return fit;
  const k = floor / Math.max(fit.distance, 1e-6);
  const t = fit.target;
  return {
    target: t,
    distance: floor,
    position: {
      x: t.x + (fit.position.x - t.x) * k,
      y: t.y + (fit.position.y - t.y) * k,
      z: t.z + (fit.position.z - t.z) * k,
    },
  };
}

/** カメラを動かすか。reduced・ガイド中・集合が空のときは動かさない */
export function shouldMoveCamera({ reduced, guideActive, relatedSize }) {
  return !reduced && !guideActive && relatedSize > 0;
}

/** 主役ノードの中心が描画領域の外か（カメラの後ろも外）。cam: { position, target } */
export function isCenterOffscreen(center, cam, viewport) {
  const s = projectToScreen(center, cam, viewport);
  return !(s.depth > 0) || s.x < 0 || s.x > viewport.width || s.y < 0 || s.y > viewport.height;
}

/**
 * 到着後の寄せ直しをするか。連続追随はしない。
 * カード表示中・手動操作なし・移動中でないとき、主役の中心が画面外に出た時点だけ true。
 * touched: そのエポックでユーザーが地図を操作した（ドラッグ／ホイール／ピンチ／ノードのドラッグ等）。
 */
export function shouldRefitEpoch({ cardOpen, hasPulse, touched, reduced, guideActive, animating, offscreen }) {
  return !!(cardOpen && hasPulse && !touched && !reduced && !guideActive && !animating && offscreen);
}

/**
 * エポックのカードを閉じたときに、進行中のカメラ移動を止めるか。
 * エポック由来の移動（到着・寄せ直し）だけを止める。他の移動（ガイド・全景など）は触らない。
 * 次のカードがある場合は新しい移動が上書きするが、最後のカードでは止めるものが無いと滑り続ける。
 */
export function shouldCancelAnimOnEpochClose(animType) {
  return animType === 'epoch';
}
