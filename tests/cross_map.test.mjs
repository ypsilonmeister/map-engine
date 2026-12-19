import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNodeFragment, buildCrossMapUrl, resolveCrossMapLink, CROSS_MAP_STRINGS } from '../cross_map.js';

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
