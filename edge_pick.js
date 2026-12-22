// 線の証拠票（#24）の当たり判定と札の中身（純関数。three.js・DOM 非依存）。

export const EDGE_PICK = Object.freeze({
  // 線の中心からの許容距離（CSS px）。指はマウスより太くする
  tolerancePx: Object.freeze({ mouse: 6, pen: 8, touch: 12 }),
  // 球の見かけの縁から外側に、線を選ばない帯を置く（球を狙って少し外した操作が線にならないように）
  nodeGuardPx: Object.freeze({ mouse: 4, pen: 6, touch: 10 }),
  // 通常表示の不透明度に対してこの割合より薄く描いている線（減光・非表示）は選ばない
  minAlphaRatio: 0.25,
  selectedDim: 1.5,  // 選んだ線は太線で描く（edgeAlphas の dim > 1）
  othersDim: 0.35,   // 他の線は少し沈める。minAlphaRatio より大きくして、そのまま選び直せるようにする
});

const byPointer = (table, pointerType) => table[pointerType] ?? table.mouse;
export const tolerancePx = pointerType => byPointer(EDGE_PICK.tolerancePx, pointerType);
export const nodeGuardPx = pointerType => byPointer(EDGE_PICK.nodeGuardPx, pointerType);

/** カメラ座標系の線分を near 平面（z = -near）の手前側で切る。全体がカメラの後ろなら null。 */
export function clipSegmentNear(a, b, near) {
  const limit = -near;
  if (a.z > limit && b.z > limit) return null;
  const cut = (from, to) => {
    const u = (limit - from.z) / (to.z - from.z);
    return { x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u, z: limit };
  };
  return [a.z > limit ? cut(a, b) : a, b.z > limit ? cut(b, a) : b];
}

export function distanceToSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const u = len2 > 0 ? Math.min(Math.max(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0), 1) : 0;
  return Math.hypot(p.x - a.x - dx * u, p.y - a.y - dy * u);
}

/** 球（画面上の中心と半径）の当たり帯の中かどうか。中なら線は選ばない。 */
export function nodeBlocks(point, circles, guard) {
  return circles.some(c => Math.hypot(point.x - c.x, point.y - c.y) <= c.r + guard);
}

/** segments: [{ a, b, item }]（画面座標）。許容距離内で最も近い item。同距離なら先の要素。 */
export function pickEdge(segments, point, tolerance) {
  let best = null, bestDist = tolerance;
  for (const s of segments) {
    const d = distanceToSegment(point, s.a, s.b);
    if (d < bestDist || (best === null && d === bestDist)) { best = s.item; bestDist = d; }
  }
  return best;
}

/** 描画中の不透明度から、選択の対象かを決める。normalAlpha はその種別の通常表示の不透明度。 */
export function edgePickable(alpha, normalAlpha) {
  return alpha > 0 && alpha >= normalAlpha * EDGE_PICK.minAlphaRatio;
}

/**
 * 札の根拠欄。basis は表示言語の文、jaBasis はデータの原文。
 * missing: null（本文あり） | 'none'（根拠文がない） | 'untranslated'（原文はあるが表示言語の文がない）
 */
export function basisView(basis, jaBasis) {
  const text = String(basis ?? '').trim();
  if (text) return { text, missing: null };
  return { text: '', missing: String(jaBasis ?? '').trim() ? 'untranslated' : 'none' };
}
