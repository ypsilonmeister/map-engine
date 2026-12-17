// ストーリー定義と実データとの照合。DOM と three.js に依存しない。
export { findEdgesBetween, validateStories } from './engine/stories_lib.js';

export const STORIES = [
  {
    id: 'S1',
    title: '12の音への道',
    title_en: 'The road to twelve notes',
    nodeIds: ['PYTHAGORAS', 'PYTHAGOREAN_TUNING', 'MELODY'],
    edgeTypes: ['発明', '可能にした'],
    text: [
      'ピタゴラスは、弦の長さを半分にすると音が1オクターブ上がることに気づいたと伝わる。',
      '音程が数の比で書けるようになると、旋律は記憶の中の歌から、再現できる骨格を持った。',
      '5度の比を積み重ねた先に、やがて1オクターブを12に分ける世界が開いていく。',
    ],
    text_en: [
      'Pythagoras is said to have noticed that halving a string raises its pitch by an octave.',
      'Once intervals could be written as ratios of numbers, melody gained a reproducible skeleton beyond memory.',
      'Stacking the ratio of the fifth eventually opens the world that divides the octave into twelve.',
    ],
    focus: [[0], [1, 2]],
  },
];

