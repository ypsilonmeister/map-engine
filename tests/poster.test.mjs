// ポスター書き出し（Issue #28）の純関数
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  POSTER, POSTER_STRINGS, buildLegendSections, yearRange, posterScale, wrapText,
  layoutPoster, drawPosterOps, posterFileName,
} from '../poster.js';

const edgeStyles = { a: { lineStyle: 'solid' }, b: { lineStyle: 'dashed' } };
const groupItem = g => ({ kind: 'group', label: g, color: '#ff0000', dim: false });
const edgeItem = (type, st) => ({ kind: 'edge', label: type, color: '#00ff00', lineStyle: st.lineStyle });
// 1文字 = フォントサイズの半分
const measure = (text, font) => text.length * parseFloat(font.split(' ')[1]) / 2;
const sectionsOf = extra => buildLegendSections({
  nodes: [], groupNames: ['g1', 'g2'], edgeStyles, lang: 'ja', edgesLabel: '辺', groupItem, edgeItem, ...extra,
});
const layoutOf = (mapW, mapH, sections = sectionsOf()) => layoutPoster({
  mapW, mapH, title: 'TITLE', mapName: 'NAME', yearText: 'YEARS', sections, measure,
});

test('文言は ja/en で同じキーを持つ', () => {
  assert.deepEqual(Object.keys(POSTER_STRINGS.ja), Object.keys(POSTER_STRINGS.en));
  assert.equal(POSTER_STRINGS.ja.posterYearRange('1', '1'), '年代範囲: 1');
  assert.equal(POSTER_STRINGS.en.posterYearRange('1', '9'), 'Period: 1 – 9');
});

test('凡例: 通常の地図は分野と辺種別を1つの節にする', () => {
  const [section, ...rest] = sectionsOf();
  assert.equal(rest.length, 0);
  assert.equal(section.label, null);
  assert.deepEqual(section.items.map(i => i.label), ['g1', 'g2', 'a', 'b']);
});

test('凡例: 地図の宣言があれば節に分け、ノードの無い地図は省く', () => {
  const sections = sectionsOf({
    mapDefs: [{ id: 'm1', ja: '一', en: 'One' }, { id: 'none', ja: '無' }, { id: 'm2' }],
    nodes: [{ map: 'm2', group: 'y' }, { map: 'm1', group: 'x' }, { map: 'm1', group: 'x' }],
  });
  assert.deepEqual(sections.map(s => [s.label, s.items.map(i => i.label)]),
    [['一', ['x']], ['m2', ['y']], ['辺', ['a', 'b']]]);
});

test('年代範囲: 最古から現在位置まで。最古より前は現在位置だけ', () => {
  const years = [500, null, -300, undefined, 1900];
  assert.deepEqual(yearRange(years, 1200, String), { from: '-300', to: '1200' });
  assert.deepEqual(yearRange(years, -Infinity, () => 'はじまり'), { from: 'はじまり', to: 'はじまり' });
  assert.deepEqual(yearRange([null], 10, String), { from: '10', to: '10' });
});

test('倍率: 小さい画面でも大きい画面でも下限以上。画素数と辺の上限を守る', () => {
  for (const [w, h] of [[360, 500], [1280, 600]]) {
    const l = layoutOf(w, h);
    const k = posterScale({ mapW: w, mapH: h, width: l.width, height: l.height });
    assert.ok(k >= POSTER.minScale && k <= POSTER.maxScale, `${w}x${h}: ${k}`);
  }
  const big = posterScale({ mapW: 3840, mapH: 2000, width: 3840, height: 2400 });
  assert.ok(3840 * big <= POSTER.maxSide + 1e-6);
  assert.ok(3840 * 2400 * big * big <= POSTER.maxArea + 1);
  assert.ok(posterScale({ mapW: 1000, mapH: 500, width: 1000, height: 700, maxSide: 2048 }) <= 2.048);
});

test('折り返し: 欧文は単語を保ち、和文は文字単位', () => {
  const m = s => s.length;
  assert.deepEqual(wrapText('Map of Music history', 9, m), ['Map of', 'Music', 'history']);
  assert.deepEqual(wrapText('あいうえお', 2, m), ['あい', 'うえ', 'お']);
  assert.deepEqual(wrapText('', 5, m), []);
});

test('レイアウト: タイトル・地図名・年代・凡例を含み、地図と重ならず画像内に収まる', () => {
  const many = [{ label: '節', items: Array.from({ length: 30 }, (_, i) => groupItem(`group-${i}`)) }];
  for (const [w, h] of [[360, 500], [1280, 600]]) {
    const l = layoutOf(w, h, many);
    const texts = l.ops.filter(o => o.kind === 'text');
    for (const s of ['TITLE', 'NAME', 'YEARS', '節', 'group-29']) assert.ok(texts.some(o => o.text === s), s);
    assert.equal(l.width, w);
    assert.deepEqual([l.map.w, l.map.h], [w, h]);
    for (const op of l.ops) {
      assert.ok(op.y < l.map.y || op.y > l.map.y + l.map.h, `overlaps map: ${op.text ?? op.kind}`);
      assert.ok(op.y >= 0 && op.y <= l.height && op.x >= 0 && op.x <= w);
    }
    for (const t of texts) assert.ok(parseFloat(t.font.split(' ')[1]) >= 13);
    assert.ok(new Set(l.ops.filter(o => o.kind === 'dot').map(o => o.y)).size > 1, 'legend wraps');
  }
});

test('描画: 淡い凡例は不透明度を下げ、破線は破線で描く', () => {
  const calls = [];
  const ctx = new Proxy({}, {
    get: (t, k) => (k in t ? t[k] : (...a) => calls.push([k, ...a])),
    set: (t, k, v) => { calls.push(['=', k, v]); t[k] = v; return true; },
  });
  const sections = [{ label: null, items: [{ ...groupItem('x'), dim: true }, edgeItem('b', edgeStyles.b)] }];
  drawPosterOps(ctx, layoutOf(360, 500, sections).ops);
  assert.ok(calls.some(c => c[0] === '=' && c[1] === 'globalAlpha' && c[2] === 0.35));
  assert.ok(calls.some(c => c[0] === 'setLineDash' && c[1].length === 2));
  assert.ok(calls.some(c => c[0] === 'fillText' && c[1] === 'TITLE'));
});

test('ファイル名: 使えない文字を除く', () => {
  assert.equal(posterFileName('Map of A/B', 'Up to 1950'), 'Map-of-A-B_Up-to-1950.png');
  assert.equal(posterFileName('音楽の関連地図', '紀元前300年'), '音楽の関連地図_紀元前300年.png');
  assert.equal(posterFileName('..', ''), 'map.png');
});
