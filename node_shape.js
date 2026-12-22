// ノード種別ごとの形状（Issue #27）。エンジンは形の描き方だけを持ち、どの種別をどの形にするかは
// 地図側 config.js の TYPE_SHAPES と NODE_TYPE_OF が決める（three.js には依存しない）。
//
//   export const TYPE_SHAPES = { 種別名: { shape: 'plate', ja: '凡例の表示名', en: 'Legend label' } };
//   export const NODE_TYPE_OF = node => 種別名またはnull;
//
// どの形も半径1の球に収まる寸法にする（大きさの規則・ラベル位置・当たり判定は球と共通のまま）。

export const DEFAULT_SHAPE = 'sphere';

const def = over => Object.freeze({ geometry: null, args: null, faceCamera: false, ...over });

/** geometry は three.js のクラス名。null は品質段階で分割数が変わる既定の球。
 *  faceCamera: 真横から見ると線になる平たい形は、少し傾けた向きでカメラに向ける。 */
export const NODE_SHAPES = Object.freeze({
  sphere: def({ icon: '<circle cx="8" cy="8" r="6"/>' }),
  plate: def({
    geometry: 'BoxGeometry', args: Object.freeze([1.4, 1.4, 0.28]), faceCamera: true,
    icon: '<rect x="3" y="3" width="10" height="10"/>',
  }),
  octahedron: def({
    geometry: 'OctahedronGeometry', args: Object.freeze([1, 0]),
    icon: '<path d="M8 1 15 8 8 15 1 8Z"/>',
  }),
  ring: def({
    geometry: 'TorusGeometry', args: Object.freeze([0.74, 0.26, 10, 28]), faceCamera: true,
    icon: '<circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" stroke-width="3"/>',
  }),
});

/** faceCamera の形をカメラの向きから傾ける角（ラジアン）。厚みと穴の立体感を残す。 */
export const FACE_TILT = Object.freeze({ x: -0.35, y: 0.45 });

export const SHAPE_STRINGS = {
  ja: { legendShapes: '形', legendShapeOther: 'その他' },
  en: { legendShapes: 'Shapes', legendShapeOther: 'Other' },
};

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

/** 宣言を検査する。使えない宣言は warnings に理由を残し、該当する種別は既定の球になる。 */
export function resolveTypeShapes(declared, typeOf) {
  const none = { types: new Map(), typeOf: null, warnings: [] };
  if (declared === undefined || declared === null) return none;
  if (!isObject(declared)) return { ...none, warnings: ['TYPE_SHAPES must be an object'] };
  if (typeof typeOf !== 'function') {
    return { ...none, warnings: ['TYPE_SHAPES needs NODE_TYPE_OF (a function returning the node type)'] };
  }
  const types = new Map();
  const warnings = [];
  for (const [type, entry] of Object.entries(declared)) {
    if (!isObject(entry) || !Object.hasOwn(NODE_SHAPES, entry.shape)) {
      warnings.push(`TYPE_SHAPES[${JSON.stringify(type)}]: unknown shape ${JSON.stringify(entry?.shape)}`);
      continue;
    }
    types.set(type, { shape: entry.shape, ja: entry.ja || type, en: entry.en || type });
  }
  return { types, typeOf, warnings };
}

/** 全ノードの { type, shape }。宣言に無い種別は type: null で既定の球。 */
export function assignShapes(nodes, resolved) {
  const out = new Map();
  let failure = null;
  for (const n of nodes) {
    let type = null;
    if (resolved.typeOf) {
      try {
        const got = resolved.typeOf(n);
        if (resolved.types.has(got)) type = got;
      } catch (err) {
        failure ??= `NODE_TYPE_OF failed on ${n.id}: ${err.message}`;
      }
    }
    out.set(n.id, { type, shape: type === null ? DEFAULT_SHAPE : resolved.types.get(type).shape });
  }
  return { shapes: out, failure };
}

/** 凡例の行。宣言順で、データにある種別だけを出す。既定に落ちるノードがあれば「その他」を足す。 */
export function shapeLegendRows(resolved, shapes, lang) {
  const present = new Set([...shapes.values()].map(s => s.type));
  const rows = [...resolved.types]
    .filter(([type]) => present.has(type))
    .map(([, e]) => ({ shape: e.shape, label: e[lang] }));
  if (rows.length && present.has(null)) {
    rows.push({ shape: DEFAULT_SHAPE, label: SHAPE_STRINGS[lang].legendShapeOther, other: true });
  }
  return rows;
}

export function shapeIcon(shape) {
  return `<svg class="shape-sw" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">${NODE_SHAPES[shape].icon}</svg>`;
}

/** 当たり判定は形に依らず球で行う。direction は単位ベクトル。最も手前に当たった item（無ければ null）。 */
export function pickSphere(origin, direction, items) {
  let best = null;
  let bestAt = Infinity;
  for (const item of items) {
    const { center, radius } = item;
    const dx = center.x - origin.x, dy = center.y - origin.y, dz = center.z - origin.z;
    const along = dx * direction.x + dy * direction.y + dz * direction.z;
    const miss2 = dx * dx + dy * dy + dz * dz - along * along;
    const half2 = radius * radius - miss2;
    if (half2 < 0) continue;
    const half = Math.sqrt(half2);
    const at = along - half >= 0 ? along - half : along + half;
    if (at >= 0 && at < bestAt) { best = item; bestAt = at; }
  }
  return best;
}
