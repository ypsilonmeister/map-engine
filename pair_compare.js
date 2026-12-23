// 二点の照合台（#23）: 2ノードの直接の関係（辺の有無・種別・根拠文）だけを並べる。
// 純関数のみ（DOM / three.js 非依存）。
// 操作: 詳細パネルの「二点を照合」→ 次にタップした球が相手。通常の1ノード選択とは状態で分ける。
//   state: null（照合していない） | { a, b: null }（相手待ち） | { a, b }（結果表示）

export const PAIR_COMPARE_STRINGS = Object.freeze({
  ja: Object.freeze({
    compareBtn: '二点を照合',
    compareWaitingTitle: name => `相手の球をタップ：${name}`,
    compareWaitingBody: name => `「${name}」と比べる球をもう1つタップしてください。`,
    compareResultTitle: (a, b) => `${a} と ${b}`,
    compareDirect: count => `直接の関係（${count}件）`,
    compareSep: '：',
    compareNone: '直接の関係なし',
    compareNoBasis: '根拠文の記載なし',
    compareCommon: count => `共通の隣接ノード（${count}件）`,
    compareAgain: '相手を選び直す',
    compareExit: '照合をやめる',
  }),
  en: Object.freeze({
    compareBtn: 'Compare two',
    compareWaitingTitle: name => `Tap another sphere: ${name}`,
    compareWaitingBody: name => `Tap one more sphere to compare with “${name}”.`,
    compareResultTitle: (a, b) => `${a} and ${b}`,
    compareDirect: count => `Direct relations (${count})`,
    compareSep: ': ',
    compareNone: 'No direct relation',
    compareNoBasis: 'No basis text recorded',
    compareCommon: count => `Shared neighbors (${count})`,
    compareAgain: 'Pick another',
    compareExit: 'Stop comparing',
  }),
});

/**
 * 地図のタップ（id はノード。空白は null）を照合がどう扱うか。
 * handled: false なら呼び出し側は通常の選択・解除をそのまま行う。
 * 相手待ちの間は、空白と起点の再タップでは何も起きない（小さい球を外しても待ちが続く）。
 */
export function pairCompareTap(state, id) {
  if (state === null || state.b !== null) return { state: null, handled: false };
  if (id === null || id === state.a) return { state, handled: true };
  return { state: { a: state.a, b: id }, handled: true };
}

/** direct: a と b を両端に持つ辺（向きは問わない）。common: 両方と辺でつながる第三のノード id */
export function comparePair(edges, a, b) {
  const direct = [];
  const nearA = new Set();
  const nearB = new Set();
  for (const e of edges) {
    if ((e.s === a && e.t === b) || (e.s === b && e.t === a)) direct.push(e);
    if (e.s === a) nearA.add(e.t);
    if (e.t === a) nearA.add(e.s);
    if (e.s === b) nearB.add(e.t);
    if (e.t === b) nearB.add(e.s);
  }
  const common = [...nearA].filter(id => id !== a && id !== b && nearB.has(id));
  return { direct, common };
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = s => String(s).replace(/[&<>"']/g, c => ESCAPES[c]);

/**
 * 詳細パネルの中身（シートの行より下）。
 * nameOf(id) / typeOf(edge) / basisOf(edge) は表示言語の文字列、text(key, ...args) は画面文言を返す。
 * 共通の隣接は直接の関係ではないので、畳んだ <details> に名前だけを入れる（0件なら出さない）。
 */
export function pairPanelHtml(state, { edges, nameOf, typeOf, basisOf, text }) {
  const button = (id, key) => `<button type="button" id="${id}" class="pair-btn">${esc(text(key))}</button>`;
  const a = nameOf(state.a);
  if (state.b === null) {
    return `<h2>${esc(text('compareWaitingTitle', a))}</h2>
    <p>${esc(text('compareWaitingBody', a))}</p>
    ${button('compareExit', 'compareExit')}`;
  }
  const { direct, common } = comparePair(edges, state.a, state.b);
  const relations = direct.length
    ? `<p>${esc(text('compareDirect', direct.length))}</p><ul class="pair-direct">${direct.map(e =>
      `<li><strong>${esc(typeOf(e))}</strong>${esc(text('compareSep'))}${esc(nameOf(e.s))} → ${esc(nameOf(e.t))}<br>${
        esc(basisOf(e) || text('compareNoBasis'))}</li>`).join('')}</ul>`
    : `<p class="pair-none">${esc(text('compareNone'))}</p>`;
  const shared = common.length
    ? `<details class="pair-common"><summary>${esc(text('compareCommon', common.length))}</summary><ul>${
      common.map(id => `<li>${esc(nameOf(id))}</li>`).join('')}</ul></details>`
    : '';
  return `<h2>${esc(text('compareResultTitle', a, nameOf(state.b)))}</h2>
    ${relations}
    ${shared}
    ${button('compareAgain', 'compareAgain')} ${button('compareExit', 'compareExit')}`;
}
