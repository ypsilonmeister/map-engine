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
