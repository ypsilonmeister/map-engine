import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNodeFragment, buildCrossMapUrl, resolveCrossMapLink, reduceFragment, CROSS_MAP_STRINGS } from '../cross_map.js';

test('parseNodeFragment: 正常系', () => {
  assert.equal(parseNodeFragment('#node=LE_CORBUSIER'), 'LE_CORBUSIER');
  assert.equal(parseNodeFragment('#node=A%20B'), 'A B');
});
test('parseNodeFragment: 異常系は null', () => {
  for (const h of ['', '#', '#node=', '#node', '#foo=A', 'node=A', '#xnode=A', '#node=%E0%A4%A', undefined, null, 5]) {
    assert.equal(parseNodeFragment(h), null, String(h));
  }
});
test('buildCrossMapUrl: 固定形式', () => {
  assert.equal(buildCrossMapUrl('design-map', 'BAUHAUS_STYLE'), 'https://ypsilonmeister.github.io/design-map/#node=BAUHAUS_STYLE');
  assert.equal(buildCrossMapUrl('m', 'A B'), 'https://ypsilonmeister.github.io/m/#node=A%20B');
});
test('parse と build は往復できる', () => {
  const url = new URL(buildCrossMapUrl('m', 'X/Y&Z'));
  assert.equal(parseNodeFragment(url.hash), 'X/Y&Z');
});
const links = { A: { map: 'design-map', node: 'B' } };
test('resolveCrossMapLink: 表示名あり / 言語欠け / 未宣言 slug', () => {
  const names = { 'design-map': { ja: 'デザイン地図', en: 'Design Map' } };
  const url = 'https://ypsilonmeister.github.io/design-map/#node=B';
  assert.deepEqual(resolveCrossMapLink(links, names, 'A', 'ja'), { url, label: 'デザイン地図' });
  assert.deepEqual(resolveCrossMapLink(links, names, 'A', 'en'), { url, label: 'Design Map' });
  assert.equal(resolveCrossMapLink(links, { 'design-map': { ja: 'x' } }, 'A', 'en').label, 'design-map');
  assert.equal(resolveCrossMapLink(links, {}, 'A', 'ja').label, 'design-map');
  assert.equal(resolveCrossMapLink(links, undefined, 'A', 'ja').label, 'design-map');
});
test('resolveCrossMapLink: エントリ無し・不正は null', () => {
  assert.equal(resolveCrossMapLink(undefined, undefined, 'A', 'ja'), null);
  assert.equal(resolveCrossMapLink({}, {}, 'A', 'ja'), null);
  assert.equal(resolveCrossMapLink(links, {}, 'toString', 'ja'), null);
  assert.equal(resolveCrossMapLink({ A: { map: 'm' } }, {}, 'A', 'ja'), null);
  assert.equal(resolveCrossMapLink({ A: null }, {}, 'A', 'ja'), null);
});
test('文言: ja / en', () => {
  assert.equal(CROSS_MAP_STRINGS.ja.crossMapLink('X'), 'Xで見る →');
  assert.equal(CROSS_MAP_STRINGS.en.crossMapLink('X'), 'View in X →');
});

// ---- ガイド中のフラグメント変更（#59 レビュー項目2）----
const IDS = new Set(['LE_CORBUSIER', 'BAUHAUS_STYLE']);
function runFragmentScenario(steps) {
  let state = { pending: false };
  let selected = null;
  let guideActive = false;
  let hash = '';
  for (const s of steps) {
    let ev = null;
    if (s.hash !== undefined) { hash = s.hash; ev = 'hash'; }
    if (s.guide !== undefined) { guideActive = s.guide; if (!s.guide) ev = 'guide-exit'; }
    if (!ev) continue;
    const r = reduceFragment(state, { type: ev, hash, guideActive, has: id => IDS.has(id) });
    state = r.state;
    if (r.select !== null) selected = r.select;
  }
  return { selected, state };
}
test('reduceFragment: 通常時は追随する', () => {
  assert.equal(runFragmentScenario([{ hash: '#node=LE_CORBUSIER' }, { hash: '#node=BAUHAUS_STYLE' }]).selected, 'BAUHAUS_STYLE');
});
test('reduceFragment: ガイド中の履歴移動は終了時に最新URLへ追随する（回帰）', () => {
  const r = runFragmentScenario([
    { hash: '#node=LE_CORBUSIER' }, { hash: '#node=BAUHAUS_STYLE' },
    { guide: true }, { hash: '#node=LE_CORBUSIER' }, { guide: false },
  ]);
  assert.equal(r.selected, 'LE_CORBUSIER');
  assert.equal(r.state.pending, false);
});
test('reduceFragment: ガイド中は選択しない / 変更が無ければ終了時も何もしない', () => {
  const mid = reduceFragment({ pending: false }, { type: 'hash', hash: '#node=LE_CORBUSIER', guideActive: true, has: id => IDS.has(id) });
  assert.equal(mid.select, null);
  assert.equal(mid.state.pending, true);
  const r = runFragmentScenario([{ hash: '#node=BAUHAUS_STYLE' }, { guide: true }, { guide: false }]);
  assert.equal(r.selected, 'BAUHAUS_STYLE');
});
test('reduceFragment: ガイド中の無効な変更は保留せず、終了時に無効になっていれば選択しない', () => {
  const a = runFragmentScenario([{ hash: '#node=BAUHAUS_STYLE' }, { guide: true }, { hash: '#node=NO_SUCH' }, { guide: false }]);
  assert.equal(a.selected, 'BAUHAUS_STYLE');
  const b = runFragmentScenario([{ hash: '#node=BAUHAUS_STYLE' }, { guide: true }, { hash: '#node=LE_CORBUSIER' }, { hash: '#node=NO_SUCH' }, { guide: false }]);
  assert.equal(b.selected, 'BAUHAUS_STYLE');
});
