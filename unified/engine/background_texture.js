// 背景の静止した質感（Issue #12）。エンジンは「読み込み・描画・ON/OFF」だけを持ち、
// 絵柄（画像）と不透明度・タイル寸法は各地図の config.js の BACKGROUND_TEXTURE が決める（純関数）。

export const BG_TEXTURE = Object.freeze({
  maxOpacity: 0.20,            // 不透明度の上限（2026-12-18 改訂: 0.06 では実機で知覚できず、ラベルコントラスト条件を本当の守りとする）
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

// 画像を読み込み、容量を検査して { blob, width, height } を返す。URL の構築も含めて失敗は全て reject になる
// （async 関数内で行うため、不正な src で同期例外が漏れない）。deps は注入用（テスト）。
export async function loadTextureImage(cfg, deps = {}) {
  const doFetch = deps.fetch ?? globalThis.fetch;
  const base = deps.base ?? globalThis.document?.baseURI;
  const decode = deps.decode ?? (async blob => {
    const bmp = await createImageBitmap(blob);
    const size = { width: bmp.width, height: bmp.height };
    bmp.close();
    return size;
  });
  const res = await doFetch(new URL(cfg.src, base));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  const { width, height } = await decode(blob);
  const bad = textureRejectReason({ fileBytes: blob.size, width, height });
  if (bad) throw new Error(bad);
  return { blob, width, height };
}
