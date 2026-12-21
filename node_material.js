// ノードの材質プリセット（Issue #26）。地図は palette.json の "material" で名前を選ぶ。
// 値はノード生成時にマテリアルへ1回だけ入れ、毎フレームの処理には触れない（three.js には依存しない）。
//   roughness / metalness : 球の MeshStandardMaterial の値
//   emissive  : 自己発光色に掛ける係数（選択などの発光の強弱もこの比で変わる）
//   flatShading : 面ごとの陰影（多面体の見た目）
//   glow      : ハブのハロー（スプライト）の強さの係数
//   glowStops : ハローの放射グラデーション [位置, 白の不透明度]
// 分野色そのものは変えない。金属感を上げると色が沈んで分野が近づくので、emissive で補っている。
// 値を変えるときは tests/node_material.test.mjs と tools/perf/materials.mjs で色差を測り直す。

const SOFT_GLOW = Object.freeze([[0, 0.55], [0.35, 0.16], [1, 0]]);

const preset = over => Object.freeze({
  roughness: 0.32, metalness: 0.15, emissive: 1, flatShading: false, glow: 1, glowStops: SOFT_GLOW, ...over,
});

export const DEFAULT_MATERIAL = 'standard';

export const MATERIAL_PRESETS = Object.freeze({
  // 現行の見た目
  standard: preset({}),
  // 結晶: 面の立った硬い光沢
  crystal: preset({ roughness: 0.18, metalness: 0.05, emissive: 1.5, flatShading: true }),
  // 石材: 反射のない粗い面
  stone: preset({ roughness: 0.95, metalness: 0, emissive: 1.7, glow: 0.6 }),
  // 真鍮: 金属感のある広めの照り
  brass: preset({ roughness: 0.38, metalness: 0.35, emissive: 1.85 }),
  // 共鳴ハロー: ハブの周りに同心の輪
  halo: preset({
    glowStops: Object.freeze([
      [0, 0.55], [0.3, 0.14], [0.42, 0.05], [0.52, 0.22], [0.62, 0.04], [0.76, 0.12], [0.9, 0.02], [1, 0],
    ]),
  }),
});

/** 指定名 → { name, value, reason }。指定なしは既定。未知の指定は reason を付けて既定にする。 */
export function resolveMaterial(spec) {
  const fallback = { name: DEFAULT_MATERIAL, value: MATERIAL_PRESETS[DEFAULT_MATERIAL] };
  if (spec === undefined || spec === null) return { ...fallback, reason: null };
  if (typeof spec === 'string' && Object.hasOwn(MATERIAL_PRESETS, spec)) {
    return { name: spec, value: MATERIAL_PRESETS[spec], reason: null };
  }
  return { ...fallback, reason: `unknown material preset ${JSON.stringify(spec)}` };
}
