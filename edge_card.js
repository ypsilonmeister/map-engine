// 線の証拠票（#24）の DOM。地図側の index.html を変えずに済むよう、要素はエンジンが作る。

export const EDGE_CARD_STRINGS = Object.freeze({
  ja: Object.freeze({
    edgeCardAria: '関係の根拠',
    edgeCardClose: '閉じる',
    edgeCardNoBasis: 'この関係には根拠文がありません',
    edgeCardUntranslated: 'この根拠文は、表示中の言語では用意されていません',
    edgeCardBasis: '根拠',
    edgeCardSource: source => `出所: ${source}`,
  }),
  en: Object.freeze({
    edgeCardAria: 'Evidence for this relation',
    edgeCardClose: 'Close',
    edgeCardNoBasis: 'No basis is recorded for this relation',
    edgeCardUntranslated: 'The basis is not available in this language',
    edgeCardBasis: 'Basis',
    edgeCardSource: source => `Source: ${source}`,
  }),
});

export function createEdgeCard(parent, { onClose }) {
  const make = (tag, className) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    return el;
  };
  const root = make('section');
  root.id = 'edgeCard';
  root.hidden = true;
  const close = make('button', 'edge-card-close');
  close.type = 'button';
  close.textContent = '×';
  close.addEventListener('click', onClose);
  const badge = make('span', 'edge-badge');
  const pair = make('p', 'edge-card-pair');
  const basisHead = make('p', 'edge-card-head');
  const basis = make('p', 'edge-card-basis');
  const source = make('p', 'edge-card-source');
  root.append(close, badge, pair, basisHead, basis, source);
  // 読み上げは、要素が見えてから中身が変わると通知される。外枠を常設の live 領域にする
  const live = make('div');
  live.setAttribute('aria-live', 'polite');
  live.appendChild(root);
  parent.appendChild(live);

  return {
    badge,
    /** view: { from, to, basis: { text, missing }, source }。text(key, ...args) は文言の取得。 */
    show(view, text, { atTop = false } = {}) {
      root.setAttribute('aria-label', text('edgeCardAria'));
      close.setAttribute('aria-label', text('edgeCardClose'));
      pair.textContent = `${view.from} → ${view.to}`;
      basisHead.textContent = text('edgeCardBasis');
      const { missing } = view.basis;
      basis.textContent = missing
        ? text(missing === 'none' ? 'edgeCardNoBasis' : 'edgeCardUntranslated')
        : view.basis.text;
      basis.classList.toggle('is-missing', Boolean(missing));
      source.textContent = view.source ? text('edgeCardSource', view.source) : '';
      source.hidden = !view.source;
      root.classList.toggle('at-top', atTop);
      root.hidden = false;
    },
    hide() { root.hidden = true; },
  };
}
