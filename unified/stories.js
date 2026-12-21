// 試作A用の最小ストーリー（橋の見え方の確認用）
export { findEdgesBetween, validateStories } from './engine/stories_lib.js';

export const STORIES = [
  {
    id: 'S1',
    title: 'ピタゴラスの橋',
    title_en: 'The Pythagoras bridge',
    nodeIds: ['ph__PYTHAGORAS', 'mu__PYTHAGORAS'],
    edgeTypes: ['同一'],
    text: [
      'ピタゴラスは、思想と哲学の地図と、音楽の地図の両方にいる。',
      '統合ビューでは、同一実体は「同一」の辺で橋として結ばれる。',
    ],
    text_en: [
      'Pythagoras lives in both the philosophy map and the music map.',
      'In the unified view, the same entity is joined by a "same entity" bridge edge.',
    ],
    focus: [[0]],
  },
];
