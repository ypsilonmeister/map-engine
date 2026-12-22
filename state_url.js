// 状態の保存・共有（#21）: URL フラグメント #s=<base64url(JSON)> と視点しおり。純関数のみ（DOM / three.js 非依存）。
// 状態の形: { c: [カメラ位置 x,y,z], t: [注視点 x,y,z], n: 選択ノードID | null, y: 年代 }
import { projectToScreen } from './guide.js';

export const STATE_STRINGS = Object.freeze({
  ja: Object.freeze({
    shareBtn: '共有URLをコピー', bookmarkBtn: '視点しおり', bookmarkTitle: '視点しおり',
    bookmarkName: '名前', bookmarkSave: '今の状態を保存', bookmarkDelete: '削除', bookmarkClose: '閉じる',
    bookmarkEmpty: 'しおりはまだありません。', bookmarkNeedName: '名前を入力してください。',
    bookmarkSaveFailed: 'このブラウザには保存できませんでした。',
    shareCopied: 'コピーしました', shareFailed: 'コピーできませんでした。下のURLを手動でコピーしてください。',
    shareUrlLabel: '共有URL',
    bookmarkDeleteAria: name => `しおり「${name}」を削除`,
  }),
  en: Object.freeze({
    shareBtn: 'Copy share URL', bookmarkBtn: 'Bookmarks', bookmarkTitle: 'View bookmarks',
    bookmarkName: 'Name', bookmarkSave: 'Save current view', bookmarkDelete: 'Delete', bookmarkClose: 'Close',
    bookmarkEmpty: 'No bookmarks yet.', bookmarkNeedName: 'Enter a name.',
    bookmarkSaveFailed: 'Could not save in this browser.',
    shareCopied: 'Copied', shareFailed: 'Copy failed. Copy the URL below manually.',
    shareUrlLabel: 'Share URL',
    bookmarkDeleteAria: name => `Delete bookmark “${name}”`,
  }),
});

export const BOOKMARK_NAME_MAX = 80;
const COORD_LIMIT = 1e5;      // これを超える座標は壊れた入力とみなす
const ENCODED_MAX = 4096;     // #s= の値の長さの上限
// 年代「はじまり」（-Infinity）は JSON で null になるので、有限の値で保存する
const PROLOGUE_Y = -Number.MAX_SAFE_INTEGER;

const isCoord = v => Array.isArray(v) && v.length === 3
  && v.every(x => Number.isFinite(x) && Math.abs(x) <= COORD_LIMIT);

/** 形が正しければ正規化した状態（余分なキーは捨てる）、違えば null */
export function validateState(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
  if (!isCoord(s.c) || !isCoord(s.t)) return null;
  if (s.c.every((x, i) => x === s.t[i])) return null; // 向きが定まらない
  if (s.n !== null && (typeof s.n !== 'string' || s.n === '')) return null;
  if (!Number.isFinite(s.y)) return null;
  return { c: [...s.c], t: [...s.t], n: s.n, y: s.y };
}

/** 現在の値から状態を作る（座標は小数2桁に丸めて URL を短くする） */
export function makeState({ position, target, selectedId, year }) {
  const round = v => Math.round(v * 100) / 100;
  return {
    c: [position.x, position.y, position.z].map(round),
    t: [target.x, target.y, target.z].map(round),
    n: selectedId ?? null,
    y: year === -Infinity ? PROLOGUE_Y : year,
  };
}

/** 保存された年代 → 復元する年代。スライダー最小値より小さければ「はじまり」（-Infinity） */
export const restoreYear = (y, sliderMin) => (y < sliderMin ? -Infinity : y);

export function encodeState(state) {
  const bytes = new TextEncoder().encode(JSON.stringify(state));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** 復号できない・形が違うときは null（例外を投げない） */
export function decodeState(text) {
  if (typeof text !== 'string' || text.length > ENCODED_MAX || !/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(bin, ch => ch.charCodeAt(0));
    return validateState(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
  } catch {
    return null;
  }
}

/**
 * location.hash の解釈。'#s=...' と '#node=...' は '&' で併記できる。
 * 戻り値: { state: 有効な状態 | null, nodeHash: '#node=...' | '' }
 */
export function parseStateFragment(hash) {
  const parts = typeof hash === 'string' && hash.startsWith('#') ? hash.slice(1).split('&') : [];
  const s = parts.find(p => p.startsWith('s='));
  const node = parts.find(p => p.startsWith('node='));
  return { state: s ? decodeState(s.slice(2)) : null, nodeHash: node ? `#${node}` : '' };
}

/** 共有URL。base の既存フラグメントは置き換える */
export function buildStateUrl(base, state) {
  return `${String(base).split('#')[0]}#s=${encodeState(state)}`;
}

/**
 * 配置が収束した後のカメラ。配置は読み込みごとに変わりうるので、選択ノードが画面の中央寄り
 * （縦横とも中央の半分）に無ければ、向きと距離を保ったまま注視点をノードへ移す。
 */
export function restoreView(state, nodePos, viewport) {
  const vec = ([x, y, z]) => ({ x, y, z });
  const view = { position: vec(state.c), target: vec(state.t) };
  if (!nodePos) return view;
  const p = projectToScreen(nodePos, view, viewport);
  const central = p.depth > 0
    && Math.abs(p.x / viewport.width - 0.5) <= 0.25 && Math.abs(p.y / viewport.height - 0.5) <= 0.25;
  if (central) return view;
  const target = { x: nodePos.x, y: nodePos.y, z: nodePos.z };
  return {
    position: {
      x: target.x + state.c[0] - state.t[0],
      y: target.y + state.c[1] - state.t[1],
      z: target.z + state.c[2] - state.t[2],
    },
    target,
  };
}

export const bookmarkStorageKey = storageKey => `${storageKey}:bookmarks`;

/** localStorage の文字列 → [{name, state}]。壊れた要素は捨てる */
export function parseBookmarks(raw) {
  let list;
  try { list = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const b of list) {
    const state = validateState(b?.state);
    if (state && typeof b.name === 'string' && b.name !== '') out.push({ name: b.name, state });
  }
  return out;
}

export function normalizeBookmarkName(name) {
  return String(name ?? '').trim().slice(0, BOOKMARK_NAME_MAX);
}

/** 同じ名前は上書き（位置は保つ）。名前が空なら変更しない */
export function addBookmark(list, name, state) {
  const n = normalizeBookmarkName(name);
  if (!n) return list;
  const entry = { name: n, state };
  return list.some(b => b.name === n) ? list.map(b => (b.name === n ? entry : b)) : [...list, entry];
}

export function removeBookmark(list, name) {
  return list.filter(b => b.name !== name);
}
