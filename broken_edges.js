// 断絶の淵（#25）: 地図の config が宣言した辺だけを、かすれて消える線にする（純関数。three.js 非依存）。
// どの辺が断絶かは機械判定せず、BROKEN_EDGES: [{ s, t, type }] で1本ずつ印を付ける。

/** かすれ表現。t は始点 0 → 終点 1。fadeOut の間に消え、fadeIn の間に strength までかすかに戻る */
export const BROKEN_FADE = Object.freeze({
  fadeOut: [0.12, 0.52], fadeIn: [0.72, 0.92], strength: 0.45, grains: 56,
});

/** 動きを減らす設定の静的な破線（描く区間）。中ほどに向かって短くなり、中央は大きく空く */
export const BROKEN_DASHES = Object.freeze(
  [[0, 0.2], [0.26, 0.36], [0.42, 0.46], [0.74, 0.8], [0.86, 1]].map(Object.freeze));

/**
 * config の宣言を data の辺に突き合わせる。始点・終点・種別の完全一致（向きも区別）。
 * 返す edges は data の辺オブジェクト（data の並び順）。宣言なし → 空。
 */
export function resolveBrokenEdges(configured, edges) {
  const warnings = [];
  if (configured === undefined) return { edges: [], warnings };
  if (!Array.isArray(configured)) {
    warnings.push('Invalid BROKEN_EDGES (expected an array of { s, t, type }), ignored');
    return { edges: [], warnings };
  }
  const keyOf = e => JSON.stringify([e.s, e.t, e.type]);
  const known = new Set(edges.map(keyOf));
  const wanted = new Set();
  for (const entry of configured) {
    if (![entry?.s, entry?.t, entry?.type].every(v => typeof v === 'string')) {
      warnings.push(`BROKEN_EDGES: invalid entry ignored: ${JSON.stringify(entry)}`);
    } else if (!known.has(keyOf(entry))) {
      warnings.push(`BROKEN_EDGES: no such edge, ignored: ${entry.s} -[${entry.type}]-> ${entry.t}`);
    } else {
      wanted.add(keyOf(entry));
    }
  }
  return { edges: edges.filter(e => wanted.has(keyOf(e))), warnings };
}

function replaceMarker(src, marker, replacement) {
  if (!src.includes(marker)) {
    throw new Error(`patchBrokenShader: marker not found (three.js の版が変わった可能性): ${marker}`);
  }
  return src.replace(marker, replacement);
}

const glsl = v => v.toFixed(4);

/**
 * LineMaterial（three r160）のシェーダに、線分に沿った不透明度の変化を加える。
 * uniform brokenStatic が 0 ならかすれ、1 なら静的な破線。patchLineShader より先に当てる。
 */
export function patchBrokenShader(vertexShader, fragmentShader) {
  const { fadeOut, fadeIn, strength, grains } = BROKEN_FADE;
  const dashes = BROKEN_DASHES
    .map(([a, b]) => `( t >= ${glsl(a)} && t <= ${glsl(b)} )`).join(' || ');
  const vs = replaceMarker(vertexShader, 'void main() {',
    'varying float vBreakT;\nvoid main() {\nvBreakT = ( position.y < 0.5 ) ? 0.0 : 1.0;');
  let fs = replaceMarker(fragmentShader, 'void main() {', `varying float vBreakT;
uniform float brokenStatic;
float brokenAlpha( float t ) {
  if ( brokenStatic > 0.5 ) return ( ${dashes} ) ? 1.0 : 0.0;
  float fade = 1.0 - smoothstep( ${glsl(fadeOut[0])}, ${glsl(fadeOut[1])}, t )
    + ${glsl(strength)} * smoothstep( ${glsl(fadeIn[0])}, ${glsl(fadeIn[1])}, t );
  float grain = fract( sin( floor( t * ${glsl(grains)} ) * 12.9898 ) * 43758.5453 );
  return fade * step( grain, fade * 1.25 );
}
void main() {`);
  fs = replaceMarker(fs, 'gl_FragColor = vec4( diffuseColor.rgb, alpha );',
    'alpha *= brokenAlpha( vBreakT );\nif ( alpha <= 0.0 ) discard;\ngl_FragColor = vec4( diffuseColor.rgb, alpha );');
  return { vertexShader: vs, fragmentShader: fs };
}
