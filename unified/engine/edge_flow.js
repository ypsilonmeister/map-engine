// 光点フロー: 選択ノードに接する辺の上を、始点 s から終点 t へ光の粒を流す（純関数・three 非依存）

export const EDGE_FLOW = Object.freeze({
  speed: 14,        // ワールド単位/秒
  spacing: 10,      // 粒の間隔の目安（ワールド単位）
  minCycleSec: 0.8,
  maxCycleSec: 4.0,
  maxPerEdge: 4,
  maxEdges: 24,
  sizePx: 6,
});

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/**
 * 光点を流す辺の記録（{ edge: { s, t }, timeVisible, ... }）を返す。
 * 上限を越えたら相手ノードの次数の降順、同じなら元の順で切る。
 */
export function flowEdges(records, {
  selectedId, degree, reduced = false, guideActive = false, epochActive = false, lineageActive = false,
}) {
  if (selectedId === null || reduced || guideActive || epochActive || lineageActive) return [];
  const picked = records.filter(r => r.timeVisible && (r.edge.s === selectedId || r.edge.t === selectedId));
  if (picked.length <= EDGE_FLOW.maxEdges) return picked;
  const otherDegree = r => degree.get(r.edge.s === selectedId ? r.edge.t : r.edge.s) ?? 0;
  // sort は安定なので、同じ次数は元の順（辺の添字の昇順）のまま
  return picked.sort((a, b) => otherDegree(b) - otherDegree(a)).slice(0, EDGE_FLOW.maxEdges);
}

/** 長さ length の辺の、選択から tau 秒後の粒（u は s から t への位置 0..1、a は不透明度の係数） */
export function flowParticles(length, tau) {
  const cycle = clamp(length / EDGE_FLOW.speed, EDGE_FLOW.minCycleSec, EDGE_FLOW.maxCycleSec);
  const n = clamp(Math.round(length / EDGE_FLOW.spacing), 1, EDGE_FLOW.maxPerEdge);
  return Array.from({ length: n }, (_, k) => {
    const u = (tau / cycle + k / n) % 1;
    return { u, a: Math.sin(Math.PI * u) };
  });
}

/**
 * 粒を positions(xyz)・colors(rgba) の先頭から詰め、書いた数を返す。
 * items は { s, t, from, to, color: { r, g, b }, appear }。owners には粒の添字 → { s, t } を並べる。
 */
export function writeFlow(items, tau, positions, colors, owners = []) {
  const capacity = positions.length / 3;
  let count = 0;
  for (const { s, t, from, to, color, appear } of items) {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const owner = { s, t };
    for (const { u, a } of flowParticles(Math.hypot(dx, dy, dz), tau)) {
      if (count >= capacity) break;
      positions[count * 3] = from.x + dx * u;
      positions[count * 3 + 1] = from.y + dy * u;
      positions[count * 3 + 2] = from.z + dz * u;
      colors[count * 4] = color.r;
      colors[count * 4 + 1] = color.g;
      colors[count * 4 + 2] = color.b;
      colors[count * 4 + 3] = appear * a;
      owners[count] = owner;
      count++;
    }
  }
  owners.length = count;
  return count;
}

/** 選択開始からの経過秒。選択が変わったら 0 に戻す */
export function advanceFlow(state, selectedId, realDt) {
  return state.selectedId === selectedId
    ? { selectedId, tau: state.tau + realDt }
    : { selectedId, tau: 0 };
}

export function flowNeedsFrame(active, reduced) {
  return Boolean(active && !reduced);
}
