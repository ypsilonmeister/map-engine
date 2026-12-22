import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAIR_COMPARE_STRINGS, pairCompareTap, comparePair, pairPanelHtml } from '../pair_compare.js';

// A→B は直接の辺。A–D は共通の隣接 C を持つが直接の辺はない。A–E は何もつながらない
const edges = [
  { s: 'A', t: 'B', type: 't1', basis: 'ab の根拠' },
  { s: 'A', t: 'C', type: 't1', basis: 'ac の根拠' },
  { s: 'D', t: 'C', type: 't2', basis: 'dc の根拠' },
];

const view = (a, b, { lang = 'ja', list = edges, nameOf = id => `名${id}` } = {}) => pairPanelHtml({ a, b }, {
  edges: list,
  nameOf,
  typeOf: e => `種${e.type}`,
  basisOf: e => e.basis,
  text: (key, ...args) => {
    const v = PAIR_COMPARE_STRINGS[lang][key];
    return typeof v === 'function' ? v(...args) : v;
  },
});
const plain = html => html.replace(/<br>|<\/(h2|p|li|summary|button)>/g, '\n').replace(/<[^>]+>/g, '')
  .split('\n').map(s => s.trim()).filter(Boolean);

test('直接の辺あり: 種別・向き・根拠文を示す', () => {
  assert.deepEqual(plain(view('A', 'B')), [
    '名A と 名B', '直接の関係（1件）', '種t1：名A → 名B', 'ab の根拠', '相手を選び直す', '照合をやめる',
  ]);
});

test('選ぶ順を逆にしても、辺の向きは変わらない', () => {
  assert.ok(plain(view('B', 'A')).includes('種t1：名A → 名B'));
});

test('直接の辺なし: 明示の文言を出し、共通の隣接の欄は出さない', () => {
  const html = view('A', 'E');
  assert.deepEqual(plain(html), ['名A と 名E', '直接の関係なし', '相手を選び直す', '照合をやめる']);
  assert.doesNotMatch(html, /<details|<ul/);
});

test('共通の隣接あり: 直接の関係なしと示した上で、名前だけを畳んで出す', () => {
  const html = view('A', 'D');
  assert.deepEqual(plain(html), [
    '名A と 名D', '直接の関係なし', '共通の隣接ノード（1件）', '名C', '相手を選び直す', '照合をやめる',
  ]);
  assert.match(html, /<details class="pair-common">/); // open 属性なし = 畳んだ状態
  assert.doesNotMatch(html, /根拠/); // 経由する辺の根拠は出さない
});

test('2ノード間の辺が複数なら全部並べる。根拠文が空なら、その旨を書く', () => {
  const list = [{ s: 'A', t: 'B', type: 't1', basis: '' }, { s: 'B', t: 'A', type: 't2', basis: '逆向き' }];
  assert.deepEqual(plain(view('A', 'B', { list })).slice(1, 6), [
    '直接の関係（2件）', '種t1：名A → 名B', '根拠文の記載なし', '種t2：名B → 名A', '逆向き',
  ]);
});

test('英語表示の関係なし', () => {
  assert.ok(plain(view('A', 'E', { lang: 'en' })).includes('No direct relation'));
});

test('英語表示の直接の辺あり: 区切りは半角コロン', () => {
  assert.ok(plain(view('A', 'B', { lang: 'en' })).includes('種t1: 名A → 名B'));
});

test('相手待ちの表示', () => {
  assert.deepEqual(plain(view('A', null)), [
    '相手の球をタップ：名A', '「名A」と比べる球をもう1つタップしてください。', '照合をやめる',
  ]);
});

test('名前と根拠文は HTML として解釈されない', () => {
  const html = view('A', 'B', { nameOf: () => '<img>', list: [{ s: 'A', t: 'B', type: 't', basis: '<b>&' }] });
  assert.doesNotMatch(html, /<img>|<b>/);
  assert.match(html, /&lt;b&gt;&amp;/);
});

test('共通の隣接: 重複した辺は1回だけ数え、当の2点は含めない', () => {
  const list = [...edges, { s: 'C', t: 'A', type: 't2' }, { s: 'A', t: 'D', type: 't2' }];
  const r = comparePair(list, 'A', 'D');
  assert.deepEqual(r.common, ['C']);
  assert.equal(r.direct.length, 1);
});

test('ja と en の文言キーは一致する', () => {
  assert.deepEqual(Object.keys(PAIR_COMPARE_STRINGS.en), Object.keys(PAIR_COMPARE_STRINGS.ja));
});

test('照合していなければ、タップは通常の選択・解除へ素通しする', () => {
  assert.deepEqual(pairCompareTap(null, 'A'), { state: null, handled: false });
  assert.deepEqual(pairCompareTap(null, null), { state: null, handled: false });
});

test('相手待ち: 別の球で結果へ。空白と起点の再タップは待ちのまま', () => {
  const waiting = { a: 'A', b: null };
  assert.deepEqual(pairCompareTap(waiting, 'B'), { state: { a: 'A', b: 'B' }, handled: true });
  assert.deepEqual(pairCompareTap(waiting, null), { state: waiting, handled: true });
  assert.deepEqual(pairCompareTap(waiting, 'A'), { state: waiting, handled: true });
});

test('結果表示中のタップは照合を終えて通常の操作になる', () => {
  for (const id of ['C', 'B', null]) {
    assert.deepEqual(pairCompareTap({ a: 'A', b: 'B' }, id), { state: null, handled: false });
  }
});
