// 年の順位（ノード単位のパーセンタイル）の正規化（純関数）。年代の明暗（#11）と #8 で共有する。

/** ノード id → 0（最古の年）..1（最新の年）。同じ年は中間順位で同じ値。
 *  年が無いノードは null。年の種類が1つ以下なら、年のあるノードは 0.5。 */
export function yearRankT(nodes) {
  const years = nodes.filter(n => n.year != null).map(n => n.year).sort((a, b) => a - b);
  const first = new Map();
  const mid = new Map();
  years.forEach((y, i) => {
    if (!first.has(y)) first.set(y, i);
    mid.set(y, (first.get(y) + i) / 2);
  });
  const lo = mid.get(years[0]);
  const span = mid.get(years[years.length - 1]) - lo;
  return new Map(nodes.map(n => [
    n.id,
    n.year == null ? null : span > 0 ? (mid.get(n.year) - lo) / span : 0.5,
  ]));
}
