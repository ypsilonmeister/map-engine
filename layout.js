// 色表の順を保ち、未登録の分野はデータの初出順に末尾へ置く。
export function presentGroups(colorKeys, nodes) {
  const remaining = new Set(nodes.map(n => n.group));
  const known = colorKeys.filter(key => remaining.delete(key));
  return [...known, ...remaining];
}

export function spiralPoints(n) {
  return Array.from({ length: n }, (_, i) => {
    const y = 1 - (i / Math.max(n - 1, 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = i * 2.399963; // 黄金角
    return { x: Math.cos(theta) * r, y, z: Math.sin(theta) * r };
  });
}

/**
 * クラスタ中心（統合ビュー試作B2）: キーの一覧を球面に等間隔配置する。
 * scaleToFit のときは、最大クラスタが中心間の最短距離の 0.45 倍に収まるまで
 * 中心を一様に遠ざける（staticLayout と同じ物差し。縮めることはしない）。
 *
 * @param keys クラスタキーの一覧（配置順）
 * @param counts Map<key, 件数>
 * @returns Map<key, {x,y,z}>
 */
/** クラスタモードの中心間隔の物差し（staticLayout の 7 より広げ、島同士を離す） */
export const CLUSTER_SPACING = 12;

export function clusterCenters(keys, counts, { radius = 52, spacing = 7, scaleToFit = false } = {}) {
  const pts = spiralPoints(keys.length);
  const centers = new Map(keys.map((k, i) => [k, {
    x: pts[i].x * radius, y: pts[i].y * radius, z: pts[i].z * radius,
  }]));
  if (!scaleToFit || keys.length < 2) return centers;
  let minDist = Infinity;
  const arr = [...centers.values()];
  for (let i = 0; i < arr.length; i++) {
    for (let j = i + 1; j < arr.length; j++) {
      const d = Math.hypot(arr[i].x - arr[j].x, arr[i].y - arr[j].y, arr[i].z - arr[j].z);
      if (d > 0 && d < minDist) minDist = d;
    }
  }
  let maxCount = 1;
  for (const c of counts.values()) maxCount = Math.max(maxCount, c);
  const needR = spacing * Math.cbrt(maxCount);
  const scale = Number.isFinite(minDist) ? Math.max(1, needR / (0.45 * minDist)) : 1;
  if (scale > 1) {
    for (const c of centers.values()) { c.x *= scale; c.y *= scale; c.z *= scale; }
  }
  return centers;
}
