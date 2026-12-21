// 試作A用の統合 config（merge_config.mjs が7地図から生成。人手で直さない）
export const TYPE_LABELS = {
 "導出": {
  "ja": "導出",
  "en": "Derivation"
 },
 "定義": {
  "ja": "定義",
  "en": "Definition"
 },
 "近似": {
  "ja": "近似",
  "en": "Approximation"
 },
 "類比": {
  "ja": "類比",
  "en": "Analogy"
 },
 "数字の一致のみ": {
  "ja": "数字の一致のみ",
  "en": "Numerical coincidence only"
 },
 "師弟": {
  "ja": "師弟",
  "en": "Mentorship"
 },
 "制作": {
  "ja": "制作",
  "en": "Created"
 },
 "発明": {
  "ja": "発明",
  "en": "Invented"
 },
 "確立": {
  "ja": "確立",
  "en": "Established"
 },
 "帰属": {
  "ja": "帰属",
  "en": "Belongs to"
 },
 "系譜": {
  "ja": "系譜",
  "en": "Lineage"
 },
 "実現": {
  "ja": "実現",
  "en": "Realized in"
 },
 "可能にした": {
  "ja": "可能にした",
  "en": "Enabled"
 },
 "派生": {
  "ja": "派生",
  "en": "Derived"
 },
 "著述": {
  "ja": "著述",
  "en": "Authored"
 },
 "提唱": {
  "ja": "提唱",
  "en": "Proposed"
 },
 "影響": {
  "ja": "影響",
  "en": "Influence"
 },
 "批判": {
  "ja": "批判",
  "en": "Criticism"
 },
 "対立": {
  "ja": "対立",
  "en": "Opposition"
 },
 "借用": {
  "ja": "借用",
  "en": "Borrowing"
 },
 "同一": {
  "ja": "同一",
  "en": "Same entity"
 }
};
export const GROUP_LABELS = {
 "数学": {
  "ja": "数学",
  "en": "Math"
 },
 "物理": {
  "ja": "物理",
  "en": "Physics"
 },
 "化学": {
  "ja": "化学",
  "en": "Chemistry"
 },
 "ハブ": {
  "ja": "ハブ",
  "en": "Hub"
 },
 "数秘術": {
  "ja": "数秘術",
  "en": "Numerology"
 },
 "計測・実験": {
  "ja": "計測・実験",
  "en": "Measurement & Experiment"
 },
 "技術": {
  "ja": "技術",
  "en": "Technology"
 },
 "生物・医学": {
  "ja": "生物・医学",
  "en": "Biology & Medicine"
 },
 "建築": {
  "ja": "建築",
  "en": "Architecture"
 },
 "土木": {
  "ja": "土木",
  "en": "Civil Engineering"
 },
 "絵画": {
  "ja": "絵画",
  "en": "Painting"
 },
 "プロジェクト": {
  "ja": "プロジェクト",
  "en": "Project"
 },
 "理論": {
  "ja": "理論",
  "en": "Theory & Elements"
 },
 "クラシック": {
  "ja": "クラシック",
  "en": "Classical"
 },
 "ジャズ": {
  "ja": "ジャズ",
  "en": "Jazz"
 },
 "ポップス": {
  "ja": "ポップス",
  "en": "Pop & Rock"
 },
 "民族・伝統": {
  "ja": "民族・伝統",
  "en": "Folk & Traditional"
 },
 "電子音楽": {
  "ja": "電子音楽",
  "en": "Electronic"
 },
 "西洋古代": {
  "ja": "西洋古代",
  "en": "Ancient West"
 },
 "西洋中世": {
  "ja": "西洋中世",
  "en": "Medieval West"
 },
 "西洋近世": {
  "ja": "西洋近世",
  "en": "Early Modern West"
 },
 "西洋近代": {
  "ja": "西洋近代",
  "en": "Modern West"
 },
 "西洋現代": {
  "ja": "西洋現代",
  "en": "Contemporary West"
 },
 "インド": {
  "ja": "インド",
  "en": "India"
 },
 "中国": {
  "ja": "中国",
  "en": "China"
 },
 "日本": {
  "ja": "日本",
  "en": "Japan"
 },
 "系統・言語": {
  "ja": "系統・言語",
  "en": "Families & Languages"
 },
 "音韻": {
  "ja": "音韻",
  "en": "Phonology"
 },
 "文法": {
  "ja": "文法",
  "en": "Grammar"
 },
 "文字": {
  "ja": "文字",
  "en": "Writing"
 },
 "人物": {
  "ja": "人物",
  "en": "People"
 },
 "理論・概念": {
  "ja": "理論・概念",
  "en": "Theory & Concepts"
 },
 "家具": {
  "ja": "家具",
  "en": "Furniture"
 },
 "プロダクト": {
  "ja": "プロダクト",
  "en": "Product"
 },
 "グラフィック": {
  "ja": "グラフィック",
  "en": "Graphic"
 },
 "論文": {
  "ja": "論文",
  "en": "Papers"
 },
 "モデル": {
  "ja": "モデル",
  "en": "Models"
 },
 "組織": {
  "ja": "組織",
  "en": "Organizations"
 },
 "概念・手法": {
  "ja": "概念・手法",
  "en": "Concepts & Methods"
 }
};
export const GROUP_COLORS = {"数学":5088255,"物理":16758861,"化学":8247421,"ハブ":14211288,"数秘術":13201226,"計測・実験":15917972,"技術":10316799,"生物・医学":4182217,"建築":16753259,"土木":9418973,"絵画":15895476,"理論":15917972,"クラシック":5088255,"ジャズ":16753259,"ポップス":15895476,"民族・伝統":8247421,"電子音楽":10316799,"西洋古代":8368233,"西洋中世":10894656,"西洋近世":2792847,"西洋近代":15320170,"西洋現代":9338051,"インド":16024619,"中国":4553629,"日本":12348453,"系統・言語":6983167,"音韻":3065014,"文法":8368233,"文字":15320170,"人物":16024619,"理論・概念":9338051,"家具":15311163,"プロダクト":10466503,"グラフィック":15688801,"論文":9418973,"モデル":3065014,"組織":15895476,"概念・手法":9338051};
export const EDGE_STYLES = {
 "導出": {
  "color": 15264498,
  "opacity": 0.85,
  "dash": null,
  "guideWidth": 4,
  "guideDash": null,
  "lineStyle": "solid"
 },
 "定義": {
  "color": 7268312,
  "opacity": 0.8,
  "dash": null,
  "guideWidth": 4,
  "guideDash": null,
  "lineStyle": "solid"
 },
 "近似": {
  "color": 16765286,
  "opacity": 0.75,
  "dash": [
   3,
   2
  ],
  "guideWidth": 3,
  "guideDash": [
   3,
   2
  ],
  "lineStyle": "dashed"
 },
 "類比": {
  "color": 11771355,
  "opacity": 0.5,
  "dash": [
   2,
   2
  ],
  "guideWidth": 3,
  "guideDash": [
   2,
   2
  ],
  "lineStyle": "dashed"
 },
 "数字の一致のみ": {
  "color": 10134461,
  "opacity": 0.45,
  "dash": [
   0.8,
   1.6
  ],
  "guideWidth": 3,
  "guideDash": [
   0.4,
   1.2
  ],
  "lineStyle": "dotted"
 },
 "師弟": {
  "color": 16765286,
  "opacity": 0.9,
  "dash": null,
  "guideWidth": 5,
  "guideDash": null,
  "lineStyle": "solid"
 },
 "制作": {
  "color": 15264498,
  "opacity": 0.85,
  "dash": null,
  "guideWidth": 4,
  "guideDash": null,
  "lineStyle": "solid"
 },
 "発明": {
  "color": 7268312,
  "opacity": 0.85,
  "dash": null,
  "guideWidth": 4,
  "guideDash": null,
  "lineStyle": "solid"
 },
 "確立": {
  "color": 15895476,
  "opacity": 0.85,
  "dash": null,
  "guideWidth": 4,
  "guideDash": null,
  "lineStyle": "solid"
 },
 "帰属": {
  "color": 11771355,
  "opacity": 0.65,
  "dash": [
   3,
   2
  ],
  "guideWidth": 3,
  "guideDash": [
   3,
   2
  ],
  "lineStyle": "dashed"
 },
 "系譜": {
  "color": 9418973,
  "opacity": 0.8,
  "dash": null,
  "guideWidth": 4,
  "guideDash": null,
  "lineStyle": "solid"
 },
 "実現": {
  "color": 16753259,
  "opacity": 0.85,
  "dash": null,
  "guideWidth": 4,
  "guideDash": null,
  "lineStyle": "solid"
 },
 "可能にした": {
  "color": 8247421,
  "opacity": 0.7,
  "dash": [
   4,
   2
  ],
  "guideWidth": 3,
  "guideDash": [
   4,
   2
  ],
  "lineStyle": "dashed"
 },
 "派生": {
  "color": 13951319,
  "opacity": 0.75,
  "dash": [
   5,
   3
  ],
  "guideWidth": 3,
  "guideDash": [
   5,
   3
  ],
  "lineStyle": "dashed"
 },
 "著述": {
  "color": 15264498,
  "opacity": 0.85,
  "dash": null,
  "guideWidth": 4,
  "guideDash": null,
  "lineStyle": "solid"
 },
 "提唱": {
  "color": 3065014,
  "opacity": 0.85,
  "dash": null,
  "guideWidth": 4,
  "guideDash": null,
  "lineStyle": "solid"
 },
 "影響": {
  "color": 16757642,
  "opacity": 0.7,
  "dash": [
   4,
   2
  ],
  "guideWidth": 3,
  "guideDash": [
   4,
   2
  ],
  "lineStyle": "dashed"
 },
 "批判": {
  "color": 16735631,
  "opacity": 0.85,
  "dash": null,
  "guideWidth": 4,
  "guideDash": null,
  "lineStyle": "solid"
 },
 "対立": {
  "color": 16726832,
  "opacity": 0.9,
  "dash": null,
  "guideWidth": 4,
  "guideDash": null,
  "lineStyle": "solid"
 },
 "借用": {
  "color": 8247421,
  "opacity": 0.7,
  "dash": [
   4,
   2
  ],
  "guideWidth": 3,
  "guideDash": [
   4,
   2
  ],
  "lineStyle": "dashed"
 },
 "同一": {
  "color": 16777215,
  "opacity": 0.95,
  "dash": null,
  "guideWidth": 5,
  "guideDash": null,
  "lineStyle": "solid"
 }
};
export const CONF_LABELS = {
 "確実": {
  "ja": "確実",
  "en": "Verified"
 },
 "推定": {
  "ja": "推定",
  "en": "Estimated"
 },
 "プロジェクト": {
  "ja": "プロジェクト",
  "en": "Project"
 },
 "表示用ハブ": {
  "ja": "表示用ハブ",
  "en": "Display hub"
 },
 "確定": {
  "ja": "確定",
  "en": "Verified"
 },
 "代表例": {
  "ja": "代表例",
  "en": "Representative year"
 }
};
export { STRINGS } from './base_config.js';
export const PLAY_STEP = 20;
export { EN_GUIDE_CHARS_PER_SEC } from './base_config.js';
export const STORAGE_KEY = 'unified-proto:lang';
export const CLUSTER_KEY = 'map';
export const MAP_FILTER = [
  { id: 'number-law-map', ja: '数と法則', en: 'Numbers & Laws' },
  { id: 'art-architecture-map', ja: '様式と人', en: 'Style & People' },
  { id: 'music-map', ja: '音楽', en: 'Music' },
  { id: 'philosophy-map', ja: '思想と哲学', en: 'Philosophy' },
  { id: 'linguistics-map', ja: '言語学', en: 'Linguistics' },
  { id: 'design-map', ja: 'デザイン', en: 'Design' },
  { id: 'ai-map', ja: 'AI', en: 'AI' },
];
export const LINEAGE_TYPES = ['同一'];
export const EDGE_DEFAULT = '同一';
export const EDGE_DIMMED = '同一';
export const INTRO_HIGHLIGHT_NODE = 'ph__PYTHAGORAS';
export const START_STORY = 'S1';

// プレビュー公開用の題字（試作サイト側の上書き。本体の生成には含めない）
STRINGS.ja.docTitle = '統合ビュー（試作）';
STRINGS.ja.siteTitle = '統合ビュー（試作）';
STRINGS.en.docTitle = 'Unified View (Prototype)';
STRINGS.en.siteTitle = 'Unified View (Prototype)';
