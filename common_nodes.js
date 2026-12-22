// 地図間ワープ（#22）: 共通ノードの機械判定と、そのリンクの解決。
// DOM / three.js に依存しない。取得関数は引数で受ける。
//
// 判定方法（固定）:
//  1. キーは data.json の wiki 列（日本語版 Wikipedia の記事名。記事URLも記事名に直す）。
//     wiki_en は使わない（個別の手法に一般記事を割り当てた行があり、別物が結ばれるため）。
//  2. 2つの地図の両方にある記事名について、同じIDのノードがあればそのノード同士を結ぶ。
//  3. 同じIDが無ければ、両側とも該当ノードがちょうど1つのときだけ結ぶ（複数なら結ばない）。

import { CROSS_MAP_BASE_URL, buildCrossMapUrl } from './cross_map.js';

const PEER_TIMEOUT_MS = 10000;

/** wiki 列の値を照合用の記事名にする。日本語版以外のURL・空・壊れた値は null */
export function normalizeWikiTitle(value) {
  if (typeof value !== 'string') return null;
  let title = value.trim();
  if (/^https?:\/\//i.test(title)) {
    try {
      const url = new URL(title);
      if (!/^ja(\.m)?\.wikipedia\.org$/.test(url.hostname) || !url.pathname.startsWith('/wiki/')) return null;
      title = decodeURIComponent(url.pathname.slice('/wiki/'.length) + url.hash);
    } catch { return null; }
  }
  title = title.replace(/[_\s]+/g, ' ').trim().normalize('NFC');
  return title === '' ? null : title;
}

function idsByTitle(nodes) {
  const out = new Map();
  for (const n of nodes) {
    const title = normalizeWikiTitle(n?.wiki);
    if (title === null || typeof n.id !== 'string' || n.id === '') continue;
    if (!out.has(title)) out.set(title, []);
    out.get(title).push(n.id);
  }
  return out;
}

/**
 * 自地図と相手地図の共通ノード一覧。
 * peers: [{ map: slug, nodes }]
 * 戻り値: [{ id, map, node, title }]（peers の順、その中は自ID順）
 */
export function findCommonNodes(selfNodes, peers) {
  const mine = idsByTitle(selfNodes);
  const out = [];
  for (const peer of peers) {
    const theirs = idsByTitle(peer.nodes);
    const found = [];
    for (const [title, ids] of mine) {
      const others = theirs.get(title);
      if (!others) continue;
      const sameId = ids.filter(id => others.includes(id));
      if (sameId.length) {
        for (const id of sameId) found.push({ id, map: peer.map, node: id, title });
      } else if (ids.length === 1 && others.length === 1) {
        found.push({ id: ids[0], map: peer.map, node: others[0], title });
      }
    }
    found.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    out.push(...found);
  }
  return out;
}

/** CROSS_MAP_PEERS を整える。未宣言・不正値・重複・自地図（URLの先頭パス）は除く */
export function peerSlugs(declared, pathname = '') {
  if (!Array.isArray(declared)) return [];
  const self = String(pathname).split('/')[1] ?? '';
  return [...new Set(declared.filter(s => typeof s === 'string' && s !== '' && s !== self))];
}

/**
 * 相手地図の data.json を必要になった時点で読み、共通ノード一覧を返す関数を作る。
 * 読めなかった地図は飛ばす（次の呼び出しで取り直す）。読めた地図は取り直さない。
 */
export function createCommonNodeLoader({ slugs, selfNodes, fetchFn, onError = () => {} }) {
  const cache = new Map(); // slug -> Promise<{ map, nodes } | null>
  const load = slug => {
    if (!cache.has(slug)) {
      cache.set(slug, (async () => {
        const res = await fetchFn(`${CROSS_MAP_BASE_URL}${encodeURIComponent(slug)}/data.json`,
          { signal: AbortSignal.timeout(PEER_TIMEOUT_MS) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const { nodes } = await res.json();
        if (!Array.isArray(nodes)) throw new Error('nodes missing');
        return { map: slug, nodes };
      })().catch(err => { cache.delete(slug); onError(slug, err); return null; }));
    }
    return cache.get(slug);
  };
  return async () => findCommonNodes(selfNodes, (await Promise.all(slugs.map(load))).filter(Boolean));
}

/**
 * 選択ノードの機械判定リンク。手書きの CROSS_MAP_LINKS がある相手地図は手書きを優先して除く。
 * 戻り値: [{ url, label }]
 */
export function resolveCommonLinks(common, links, names, nodeId, lang) {
  const manualMap = links && Object.hasOwn(links, nodeId) ? links[nodeId]?.map : undefined;
  return common.filter(c => c.id === nodeId && c.map !== manualMap).map(c => {
    const label = names && Object.hasOwn(names, c.map) ? names[c.map]?.[lang] : undefined;
    return { url: buildCrossMapUrl(c.map, c.node), label: typeof label === 'string' && label !== '' ? label : c.map };
  });
}
