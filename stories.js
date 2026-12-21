// ストーリー定義と実データとの照合。DOM と three.js に依存しない。
export { findEdgesBetween, validateStories } from './engine/stories_lib.js';

export const STORIES = [
  {
    id: 'S1',
    title: '音・思想・言葉',
    title_en: 'Sound, thought and language',
    nodeIds: ['MAP_MUSIC', 'PYTHAGORAS', 'MAP_PHILOSOPHY', 'MOTOORI_NORINAGA', 'MAP_LINGUISTICS'],
    edgeTypes: ['錨', '錨', '錨', '錨'],
    focus: [[0], [1], [2], [2]],
    text: [
      '音楽の地図と思想と哲学の地図は、ピタゴラスを共有しています。音階の数理は、古代では音楽であり哲学でした。',
      '思想と哲学の地図の端には本居宣長がいて、言語学の地図へ橋がかかります。古事記伝をめぐる探究は、思想であると同時に、ことばの研究でした。',
      'こうして音楽から哲学へ、哲学から言語学へ、三つの地図が錨でつながります。',
    ],
    text_en: [
      'The maps of Music and of Philosophy share Pythagoras: in the ancient world, the mathematics of scales was both music and philosophy.',
      'At the edge of the Philosophy map stands Motoori Norinaga, a bridge to the Linguistics map. His work on the Kojikiden was philosophy and, at the same time, the study of language.',
      'So Music joins Philosophy, and Philosophy joins Linguistics, anchor by anchor.',
    ],
  },
  {
    id: 'S2',
    title: '様式とデザイン',
    title_en: 'Style and design',
    nodeIds: ['MAP_ART', 'LE_CORBUSIER', 'MAP_DESIGN'],
    edgeTypes: ['錨', '錨'],
    focus: [[0], [1]],
    text: [
      '様式と人の地図とデザインの地図は、6件の錨を共有する一番太い橋でつながっています。',
      'ル・コルビュジエは建築家であると同時に、家具とプロダクトの設計者でした。両方の地図に同じIDで登場します。',
    ],
    text_en: [
      'The maps of Style and of Design are joined by the thickest bridge of all: six shared anchors.',
      'Le Corbusier was an architect and, at the same time, a designer of furniture and products; he appears under the same ID in both maps.',
    ],
  },
  {
    id: 'S3',
    title: '科学とAI',
    title_en: 'Science and AI',
    nodeIds: ['MAP_NUMBER_LAW', 'PERCEPTRON', 'MAP_AI'],
    edgeTypes: ['錨', '錨'],
    focus: [[0], [1]],
    text: [
      '数と法則の地図とAIの地図をつなぐ錨は、いまのところパーセプトロン1件だけです。',
      '1958年のパーセプトロンは、数理の到達点であると同時に、AIの系譜の出発点でもありました。',
    ],
    text_en: [
      'For now, a single anchor joins the maps of Numbers and Laws and of AI: the perceptron.',
      'The perceptron of 1958 was a milestone of mathematics and, at the same time, a starting point of the AI lineage.',
    ],
  },
];
