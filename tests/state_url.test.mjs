import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  STATE_STRINGS, validateState, makeState, encodeState, decodeState, parseStateFragment, buildStateUrl,
  restoreView, restoreYear, bookmarkStorageKey, parseBookmarks, addBookmark, removeBookmark, BOOKMARK_NAME_MAX,
} from '../state_url.js';

const S = { c: [0, 34, 128], t: [1.5, -2, 0], n: 'ノード/1+a?', y: -350 };
const enc = obj => Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj)).toString('base64url');

test('符号化は base64url(JSON) で、往復すると一致する（日本語 ID・null）', () => {
  assert.equal(encodeState(S), enc(S));
  assert.match(encodeState(S), /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodeState(encodeState(S)), S);
  assert.deepEqual(decodeState(encodeState({ ...S, n: null })), { ...S, n: null });
});

test('年代「はじまり」（-Infinity）は共有URLとしおりの往復で戻る', () => {
  const view = { position: { x: 0, y: 20, z: 90 }, target: { x: 0, y: 0, z: 0 }, selectedId: null };
  const state = makeState({ ...view, year: -Infinity });
  assert.ok(Number.isFinite(state.y));
  const shared = parseStateFragment(new URL(buildStateUrl('https://e.example/', state)).hash).state;
  const [bookmark] = parseBookmarks(JSON.stringify(addBookmark([], 'a', state)));
  for (const restored of [shared, bookmark.state]) {
    assert.deepEqual(restored, state);
    for (const min of [-3000, 0, 1900]) assert.equal(restoreYear(restored.y, min), -Infinity);
  }
});

test('restoreYear: スライダー最小値以上の年代はそのまま', () => {
  for (const y of [-3000, -350, 2022]) assert.equal(restoreYear(y, -3000), y);
});

test('復号できない・形が違う入力は null（例外にしない）', () => {
  const bad = [
    undefined, '', '!!!', 'a', 'abc=', enc('{'), enc('null'), enc('[]'), enc('1'),
    Buffer.from([0xff, 0xfe]).toString('base64url'), 'A'.repeat(5000),
    enc({ ...S, c: [1, 2] }), enc({ ...S, t: [1, 2, '3'] }), enc({ ...S, c: [1e9, 0, 0] }),
    enc({ ...S, c: S.t }), enc({ ...S, n: 5 }), enc({ ...S, n: '' }), enc({ ...S, y: null }),
    enc({ c: S.c, t: S.t, y: 1 }),
  ];
  for (const b of bad) assert.equal(decodeState(b), null, String(b).slice(0, 60));
});

test('余分なキーは捨てる', () => {
  assert.deepEqual(validateState({ ...S, x: 1 }), S);
});

test('makeState は座標を丸め、年代と選択はそのまま持つ', () => {
  const s = makeState({ position: { x: 1.23456, y: 0, z: 2 }, target: { x: 0, y: 0, z: 0 }, selectedId: null, year: 1905 });
  assert.deepEqual(s, { c: [1.23, 0, 2], t: [0, 0, 0], n: null, y: 1905 });
});

test('フラグメント: #s= と #node= の併記、通常 URL、壊れた #s=', () => {
  assert.deepEqual(parseStateFragment(`#s=${enc(S)}`), { state: S, nodeHash: '' });
  assert.deepEqual(parseStateFragment(`#node=abc&s=${enc(S)}`), { state: S, nodeHash: '#node=abc' });
  assert.deepEqual(parseStateFragment('#node=abc'), { state: null, nodeHash: '#node=abc' });
  assert.deepEqual(parseStateFragment('#s=%%%'), { state: null, nodeHash: '' });
  assert.deepEqual(parseStateFragment(''), { state: null, nodeHash: '' });
});

test('buildStateUrl は既存フラグメントを置き換え、クエリは保つ', () => {
  assert.equal(buildStateUrl('https://e.example/m/?a=1#node=x', S), `https://e.example/m/?a=1#s=${enc(S)}`);
});

const VP = { width: 1280, height: 720, fovY: 55 };
const V = { c: [0, 0, 100], t: [0, 0, 0], n: 'a', y: 1 };

test('restoreView: ノードが中央寄りなら保存した視点のまま', () => {
  assert.deepEqual(restoreView(V, { x: 5, y: 5, z: 0 }, VP).target, { x: 0, y: 0, z: 0 });
  assert.deepEqual(restoreView(V, null, VP).position, { x: 0, y: 0, z: 100 });
});

test('restoreView: 中央から外れた・背後のノードは向きと距離を保って中央へ', () => {
  for (const node of [{ x: 200, y: 0, z: 0 }, { x: 0, y: 40, z: 0 }, { x: 0, y: 0, z: 300 }]) {
    const v = restoreView(V, node, VP);
    assert.deepEqual(v.target, node);
    assert.deepEqual(v.position, { x: node.x, y: node.y, z: node.z + 100 });
  }
});

test('しおり: キー、追加・上書き・削除、壊れた保存値', () => {
  assert.equal(bookmarkStorageKey('k'), 'k:bookmarks');
  let list = addBookmark([], '  一 ', S);
  list = addBookmark(list, '二', S);
  list = addBookmark(list, '一', { ...S, y: 2 });
  assert.deepEqual(list.map(b => [b.name, b.state.y]), [['一', 2], ['二', -350]]);
  assert.equal(addBookmark(list, '   ', S), list);
  assert.equal(addBookmark([], 'x'.repeat(200), S)[0].name.length, BOOKMARK_NAME_MAX);
  assert.deepEqual(removeBookmark(list, '一').map(b => b.name), ['二']);
  assert.deepEqual(parseBookmarks(JSON.stringify(list)), list);
  for (const raw of [null, '{', '{}', '"x"']) assert.deepEqual(parseBookmarks(raw), []);
  assert.deepEqual(parseBookmarks(JSON.stringify([null, { name: 'a' }, { name: 1, state: S }, list[0]])), [list[0]]);
});

test('app.js: 状態の適用はエポックカードを閉じる前に自動回転の保持を破棄する', () => {
  const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('function applyViewState('), src.indexOf('function settleViewState('));
  assert.match(body, /epochAutoRotateHold = null;\s*epochDialog\.close\(\);/);
});

test('文言は ja/en で同じキーを持ち、app.js の追加箇所に日本語リテラルが無い', () => {
  assert.deepEqual(Object.keys(STATE_STRINGS.ja), Object.keys(STATE_STRINGS.en));
  const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  for (const [from, to] of [['// ---- 状態の保存・共有', '// ---- 状態の保存・共有ここまで']]) {
    const a = src.indexOf(from), b = src.indexOf(to);
    assert.ok(a >= 0 && b > a);
    const code = src.slice(a, b).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
    assert.doesNotMatch(code, /['"`][^'"`\n]*[\u3040-\u30ff\u4e00-\u9fff][^'"`\n]*['"`]/);
  }
});
