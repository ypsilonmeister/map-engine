// 一次資料リンク（#65）の文言。app.js 本体に日本語リテラルを置かない作法（cross_map.js 等）に合わせ、
// 機能モジュール側に *_STRINGS を持つ。地図側 STRINGS の sourceLink で上書きできる。
export const SOURCE_LINK_STRINGS = Object.freeze({
  ja: Object.freeze({ sourceLink: '一次資料（論文・公式）を読む →' }),
  en: Object.freeze({ sourceLink: 'Read the primary source →' }),
});
