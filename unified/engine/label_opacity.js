// ノードの3Dラベルの不透明度を決める純関数。three.js と DOM に依存しない（Node で単体テストするため）。
export const LABEL = {
  full: 0.95,       // 主要ノードと強調中の不透明度
  near: 0.70,       // 低次数ノード: nearDist より近いとき
  far: 0.28,        // 低次数ノード: farDist より遠いとき
  nearDist: 60,
  farDist: 170,
  deg1Factor: 0.85, // 次数1以下は次数2よりさらに薄く
  dimFloor: 0.35,   // 検索・選択で減光しても名前はここまでしか薄くしない
  spawnHold: 2.5,   // 出現直後に強調する秒数
  spawnFade: 0.8,   // そのうち末尾で平常値へ戻す秒数
};

/** これ未満のラベルは表示候補にしない（減光前の値で判定する） */
export const LABEL_MIN_OPACITY = 0.05;

const clamp01 = x => Math.min(Math.max(x, 0), 1);

export function isMajor(deg, group) {
  return deg >= 3 || group === 'ハブ';
}

// 強調の度合い（0..1）。ホバー・選択・検索ヒットは 1、出現直後は残り spawnFade 秒で 0 へ下がる
export function labelEmphasis({ hovered, selected, searchHit, spawnLeft }) {
  if (hovered || selected || searchHit) return 1;
  return clamp01(spawnLeft / LABEL.spawnFade);
}

export function labelOpacity({ major, deg, dist, dim, appear, emphasis }) {
  let base = LABEL.full;
  if (!major) {
    const t = clamp01((dist - LABEL.nearDist) / (LABEL.farDist - LABEL.nearDist));
    const smooth = t * t * (3 - 2 * t);
    base = (LABEL.near + (LABEL.far - LABEL.near) * smooth) * (deg <= 1 ? LABEL.deg1Factor : 1);
  }
  base *= Math.max(dim, LABEL.dimFloor);
  // appear は最後に掛ける（未出現のノードは強調中でも名前を出さない）
  return appear * (base + (LABEL.full - base) * emphasis);
}
