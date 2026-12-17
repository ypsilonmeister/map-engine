import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSheetOffsetY, followOffset, sheetTopInCanvas, fullSheetMaxHeight, nextSheetStage, SHEET_STRINGS,
} from '../sheet_offset.js';

const area = { viewTop: 60, sheetTop: 300 };

test('可視領域内の球は動かさない', () => {
  assert.equal(computeSheetOffsetY({ ...area, nodeY: 150, nodeR: 20 }), 0);
});

test('シートの裏の球は可視領域へ上げる', () => {
  const nodeY = 500, nodeR = 20;
  const oy = computeSheetOffsetY({ ...area, nodeY, nodeR });
  assert.ok(nodeY - oy + nodeR <= area.sheetTop - 12);
  assert.ok(nodeY - oy - nodeR >= area.viewTop);
});

test('可視領域が球より狭ければ中央、非数は現在値', () => {
  assert.equal(computeSheetOffsetY({ viewTop: 100, sheetTop: 120, nodeY: 400, nodeR: 40 }), 290);
  assert.equal(computeSheetOffsetY({ ...area, nodeY: NaN, nodeR: 1, currentOy: 7 }), 7);
});

test('現在のオフセットで見えていれば値が揺れない', () => {
  const oy = computeSheetOffsetY({ ...area, nodeY: 500, nodeR: 20 });
  assert.equal(computeSheetOffsetY({ ...area, nodeY: 505, nodeR: 20, currentOy: oy }), oy);
  assert.equal(computeSheetOffsetY({ ...area, nodeY: 800, nodeR: 20, currentOy: oy }), 620);
});

test('追従: 即時・収束・行き過ぎなし', () => {
  assert.equal(followOffset(0, 200, 0, { reduced: true }), 200);
  assert.equal(followOffset(0, 200, 0), 0);
  let v = 0;
  for (let i = 0; i < 25; i++) v = followOffset(v, 200, 0.01);
  assert.ok(200 - v < 10);
  assert.equal(followOffset(199.8, 200, 0.001), 200);
  assert.ok(followOffset(0, 200, 10) <= 200);
});

test('シート上端と全文段の高さ', () => {
  assert.equal(sheetTopInCanvas({ viewportH: 800, sheetBottom: 8, sheetHeight: 352, stageTop: 120 }), 320);
  const base = { sheetBottom: 8, stageTop: 120, viewTop: 58, normalMax: 352 };
  const h = fullSheetMaxHeight({ ...base, viewportH: 800 });
  assert.equal(h, 502);
  assert.equal(sheetTopInCanvas({ viewportH: 800, sheetBottom: 8, sheetHeight: h, stageTop: 120 }) - 58, 112);
  assert.equal(fullSheetMaxHeight({ ...base, viewportH: 500, normalMax: 220 }), 220);
});

test('段階の移り方', () => {
  assert.equal(nextSheetStage('peek', 'tap'), 'normal');
  assert.equal(nextSheetStage('normal', 'tap'), 'full');
  assert.equal(nextSheetStage('full', 'tap'), 'normal');
  assert.equal(nextSheetStage('peek', 'swipeDown'), 'closed');
  assert.equal(nextSheetStage('normal', 'swipeUp'), 'full');
  for (const s of ['peek', 'normal', 'full']) assert.equal(nextSheetStage(s, 'close'), 'closed');
});

test('SHEET_STRINGS は ja/en 両方に sheetExpand と sheetCollapse を持つ', () => {
  for (const lang of ['ja', 'en']) {
    assert.ok(SHEET_STRINGS[lang].sheetExpand.length > 0);
    assert.ok(SHEET_STRINGS[lang].sheetCollapse.length > 0);
  }
});
