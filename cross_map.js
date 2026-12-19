// 地図間リンク（#59）: 深リンク #node=<ID> の解釈と、CROSS_MAP_LINKS からの遷移先リンクの解決。
// 純関数のみ（DOM / three.js 非依存）。

export const CROSS_MAP_BASE_URL = 'https://ypsilonmeister.github.io/';

/** ボタン・リンクの既定文言（地図側 config.js の STRINGS が無くても動く。tOr 経由で上書き可能） */
export const CROSS_MAP_STRINGS = Object.freeze({
  ja: Object.freeze({ crossMapLink: (name) => `${name}で見る →` }),
  en: Object.freeze({ crossMapLink: (name) => `View in ${name} →` }),
});

/** location.hash（'#node=<ID>'）から ID を取り出す。不正な形式・空・デコード失敗は null */
export function parseNodeFragment(hash) {
  if (typeof hash !== 'string') return null;
  const m = /^#node=(.+)$/.exec(hash);
  if (!m) return null;
  let id;
  try { id = decodeURIComponent(m[1]); } catch { return null; }
  return id === '' ? null : id;
}

/** 遷移先URL。形式は固定: https://ypsilonmeister.github.io/<map>/#node=<ID> */
export function buildCrossMapUrl(map, nodeId) {
  return `${CROSS_MAP_BASE_URL}${encodeURIComponent(map)}/#node=${encodeURIComponent(nodeId)}`;
}

function isNonEmptyString(x) { return typeof x === 'string' && x !== ''; }

/**
 * 選択ノードのリンクを解決する。
 * links: CROSS_MAP_LINKS（{ 自ID: { map, node } }、未宣言は undefined）
 * names: CROSS_MAP_NAMES（{ slug: { ja, en } }、未宣言は undefined）
 * エントリが無い・不正なら null。表示名が無い slug / 言語は slug 自体を表示名にする。
 */
export function resolveCrossMapLink(links, names, nodeId, lang) {
  if (!links || typeof links !== 'object' || !Object.hasOwn(links, nodeId)) return null;
  const entry = links[nodeId];
  if (!entry || !isNonEmptyString(entry.map) || !isNonEmptyString(entry.node)) return null;
  const named = names && typeof names === 'object' && Object.hasOwn(names, entry.map) ? names[entry.map] : null;
  const label = named && isNonEmptyString(named[lang]) ? named[lang] : entry.map;
  return { url: buildCrossMapUrl(entry.map, entry.node), label };
}

/**
 * フラグメント追随の状態遷移（純関数）。ガイド中は選択を変えず、有効なIDへの変更があったことだけ保留し、
 * ガイド終了時に最新のフラグメントを反映する。
 * state: { pending: boolean }
 * ev: { type: 'hash' | 'guide-exit', hash, guideActive, has(id) }
 * 戻り値: { state, select: 選択すべきID | null }
 */
export function reduceFragment(state, ev) {
  const id = parseNodeFragment(ev.hash);
  const valid = id !== null && ev.has(id);
  if (ev.type === 'hash') {
    if (!valid) return { state, select: null };
    if (ev.guideActive) return { state: { pending: true }, select: null };
    return { state: { pending: false }, select: id };
  }
  // guide-exit: 保留があり、その時点のフラグメントが有効な場合だけ反映
  if (ev.type === 'guide-exit' && state.pending) return { state: { pending: false }, select: valid ? id : null };
  return { state, select: null };
}
