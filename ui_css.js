// 地図ごとの UI スタイル上書き（Issue #49）。エンジンは「検証と、style.css の後に1回読む」だけを持ち、
// スタイル値は各地図の CSS ファイル（config.js の UI_CSS が名前を宣言）だけが持つ（純関数）。

// 地図側の設定（CSS ファイルの URL 文字列）を検証する。不正なら null（上書きなし）と理由を返す。
// 未指定（undefined / null）は理由なしの「何もしない」。
export function resolveUiCss(cfg) {
  if (cfg === undefined || cfg === null) return { value: null, reason: null };
  if (typeof cfg !== 'string') return { value: null, reason: 'not a string' };
  const src = cfg.trim();
  if (!src) return { value: null, reason: 'empty' };
  return { value: src, reason: null };
}

// ?uiCss=off で無効（OFF との見比べ・計測用）。
export function uiCssEnabled(search) {
  return new URLSearchParams(search).get('uiCss') !== 'off';
}

// <link rel="stylesheet"> を head の末尾（engine/style.css より後）に1つ足す。読み込みは1回きりで、
// 失敗（404・不正な URL）は警告だけで地図の動作は止めない。deps は注入用（テスト）。
export function attachUiCss(src, deps = {}) {
  const doc = deps.document ?? globalThis.document;
  const warn = deps.warn ?? console.warn;
  try {
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = src;
    link.dataset.mapUiCss = '';
    link.addEventListener('error', () => warn('UI_CSS not used: failed to load', src));
    doc.head.appendChild(link);
    return link;
  } catch (err) {
    warn('UI_CSS not used:', err.message);
    return null;
  }
}
