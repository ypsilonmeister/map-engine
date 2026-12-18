// 背景の静止した質感（Issue #12）。エンジンは「読み込み・描画・ON/OFF」だけを持ち、
// 絵柄（画像）と不透明度・タイル寸法は各地図の config.js の BACKGROUND_TEXTURE が決める（純関数）。

export const BG_TEXTURE = Object.freeze({
  maxOpacity: 0.06,            // 受け入れ条件: 不透明度の上限
  maxFileBytes: 512 * 1024,    // 地図ごとに1枚・512KB 以下
  maxGpuBytes: 4 * 1024 * 1024, // GPU メモリ増の上限（RGBA8・ミップマップなし）
  defaultTile: 256,            // CSS px。タイル1枚の画面上の一辺
  minTile: 64,
  maxTile: 1024,
});

// 地図側の設定 { src, opacity, tile? } を検証する。不正なら null（質感なし）と理由を返す。
// opacity が上限を超えるときは上限へ丸める。
export function resolveBackgroundTexture(cfg) {
  if (cfg === undefined || cfg === null) return { value: null, reason: null };
  if (typeof cfg !== 'object') return { value: null, reason: 'not an object' };
  if (typeof cfg.src !== 'string' || !cfg.src) return { value: null, reason: 'src is required' };
  const opacity = Number(cfg.opacity);
  if (!Number.isFinite(opacity) || opacity <= 0) return { value: null, reason: 'opacity must be > 0' };
  let tile = cfg.tile === undefined ? BG_TEXTURE.defaultTile : Number(cfg.tile);
  if (!Number.isFinite(tile)) return { value: null, reason: 'tile must be a number' };
  tile = Math.min(BG_TEXTURE.maxTile, Math.max(BG_TEXTURE.minTile, tile));
  return {
    value: { src: cfg.src, opacity: Math.min(opacity, BG_TEXTURE.maxOpacity), tile },
    reason: null,
  };
}

export function gpuBytes(width, height) {
  return width * height * 4;
}

// 読み込んだ画像の検査。ファイルサイズと GPU 容量の上限を超えたら理由を返す（null なら可）。
export function textureRejectReason({ fileBytes, width, height }) {
  if (!(width > 0 && height > 0)) return 'empty image';
  if (fileBytes > BG_TEXTURE.maxFileBytes) return `file too large: ${fileBytes} > ${BG_TEXTURE.maxFileBytes}`;
  if (gpuBytes(width, height) > BG_TEXTURE.maxGpuBytes) {
    return `GPU memory too large: ${gpuBytes(width, height)} > ${BG_TEXTURE.maxGpuBytes}`;
  }
  return null;
}

// 画面（CSS px）に対するタイルの繰り返し数。画面の大きさに関わらずタイルの見かけの大きさは一定。
export function tileRepeat(viewW, viewH, tile) {
  return [Math.max(viewW, 1) / tile, Math.max(viewH, 1) / tile];
}

// ?bgTexture=off で無効（計測用）。
export function bgTextureEnabled(search) {
  return new URLSearchParams(search).get('bgTexture') !== 'off';
}

export const BG_VERT = `
varying vec2 vUv;
uniform vec2 uRepeat;
void main() {
  vUv = vec2(position.x * 0.5 + 0.5, 0.5 - position.y * 0.5) * uRepeat;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`;

export const BG_FRAG = `
uniform sampler2D uMap;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  vec4 t = texture2D(uMap, vUv);
  gl_FragColor = vec4(t.rgb, t.a * uOpacity);
}`;
