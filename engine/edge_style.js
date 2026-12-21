// 辺の不透明度と LineMaterial のシェーダ書き換え（純関数。three.js 非依存）。

export const EDGE_WIDTH_DEFAULT = { base: 1.5, emphasis: 3 };
export const EDGE_ALPHA_MIN = 0.004;
export const EDGE_NORMAL_ALPHA_SCALE_DEFAULT = 0.6;

/** 地図側の EDGE_NORMAL_ALPHA_SCALE を検証して倍率を返す。不正値は警告して既定値。 */
export function resolveNormalAlphaScale(configured) {
  if (configured === undefined) return EDGE_NORMAL_ALPHA_SCALE_DEFAULT;
  if (typeof configured === 'number' && configured >= 0 && configured <= 1) return configured;
  console.warn('Invalid EDGE_NORMAL_ALPHA_SCALE, using default:', configured);
  return EDGE_NORMAL_ALPHA_SCALE_DEFAULT;
}

/**
 * 辺1本の細線・太線それぞれの不透明度。
 * mode: 'normal' | 'overview'（ガイド全景） | 'focus'（ガイド焦点）
 */
export function edgeAlphas({ mode, opacity, appear, dim = 1, active = false, passed = false,
  normalScale = EDGE_NORMAL_ALPHA_SCALE_DEFAULT, pulse = 1 }) {
  if (!(appear > 0.01)) return { base: 0, emphasis: 0 };
  if (mode === 'focus') {
    return { base: active ? 0 : (passed ? 0.3 : 0.035) * appear, emphasis: 0 };
  }
  const d = mode === 'overview' ? 1 : dim;
  if (d > 1) return { base: 0, emphasis: Math.min(opacity * appear * d, 1) };
  const s = mode === 'normal' ? normalScale : 1;
  return { base: Math.min(opacity * s * appear * d * pulse, 1), emphasis: 0 };
}

function replaceMarker(src, marker, replacement) {
  if (!src.includes(marker)) {
    throw new Error(`patchLineShader: marker not found (three.js の版が変わった可能性): ${marker}`);
  }
  return src.replace(marker, replacement);
}

/** 辺ごとの不透明度属性 instanceAlpha を LineMaterial（three r160）のシェーダに加える。 */
export function patchLineShader(vertexShader, fragmentShader) {
  const vs = replaceMarker(vertexShader, 'void main() {',
    'attribute float instanceAlpha;\nvarying float vEdgeAlpha;\nvoid main() {\nvEdgeAlpha = instanceAlpha;');
  let fs = replaceMarker(fragmentShader, 'void main() {',
    `varying float vEdgeAlpha;\nvoid main() {\nif ( vEdgeAlpha < ${EDGE_ALPHA_MIN} ) discard;`);
  fs = replaceMarker(fs, 'gl_FragColor = vec4( diffuseColor.rgb, alpha );',
    'gl_FragColor = vec4( diffuseColor.rgb, alpha * vEdgeAlpha );');
  return { vertexShader: vs, fragmentShader: fs };
}
