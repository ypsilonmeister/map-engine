// エポック到着時にカメラを寄せる位置の計算。純関数のみ（DOM / three.js 非依存）。
// 寄せる対象の集合は epoch_pulse.js の relatedNodes（reducePulse が固定した related）をそのまま使う。
// 移動そのもの（イージング・中止）は、ガイドと同じ app.js の camAnim の仕組みに載せる。
import { computeFitCamera } from './guide.js';

export const EPOCH_CAMERA = Object.freeze({
  minDistance: 24, // 関係ノードが少ない・近いときに寄りすぎない下限（ワールド単位）
  front2d: Object.freeze({ x: 0, y: 0.3, z: 1 }), // view_mode.js の 2D 切替と同じ正面寄りの視線方向
});

const len = v => Math.hypot(v.x, v.y, v.z);

/**
 * points: fitPoints() 形式（{x,y,z,r,up,labelY,labelHalfW}）の関係ノード。
 * current: { position, target }。3D では今の視線方向を保ち、2D では正面寄りの規則に従う。
 * zRatio: 2D 遷移の途中の座標を、遷移後の z 圧縮率に合わせる比（目標 zScale / 現在 zScale）。
 * 戻り値: { position, target, distance }。points が空なら null（動かさない）
 */
export function epochCameraGoal({ points, viewport, current, is2d = false, zRatio = 1 }) {
  if (!points || points.length === 0) return null;
  const pts = zRatio === 1 ? points : points.map(p => ({ ...p, z: p.z * zRatio }));
  const offset = {
    x: current.position.x - current.target.x,
    y: current.position.y - current.target.y,
    z: current.position.z - current.target.z,
  };
  const direction = is2d || !(len(offset) > 1e-6) ? EPOCH_CAMERA.front2d : offset;
  const fit = computeFitCamera({ points: pts, viewport, direction });
  if (fit.distance >= EPOCH_CAMERA.minDistance) return fit;
  const k = EPOCH_CAMERA.minDistance / Math.max(fit.distance, 1e-6);
  const t = fit.target;
  return {
    target: t,
    distance: EPOCH_CAMERA.minDistance,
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
