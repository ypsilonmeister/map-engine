import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveUiCss, uiCssEnabled, attachUiCss } from '../ui_css.js';

test('未指定は上書きなし（理由なし）', () => {
  assert.deepEqual(resolveUiCss(undefined), { value: null, reason: null });
  assert.deepEqual(resolveUiCss(null), { value: null, reason: null });
});

test('文字列でない・空は無効（理由つき）', () => {
  for (const cfg of ['', '   ', 1, true, {}, [], ['a.css']]) {
    const r = resolveUiCss(cfg);
    assert.equal(r.value, null);
    assert.ok(r.reason);
  }
});

test('ファイル名の文字列は有効（前後の空白は除く）', () => {
  assert.deepEqual(resolveUiCss('ui.css'), { value: 'ui.css', reason: null });
  assert.equal(resolveUiCss('  ui.css ').value, 'ui.css');
});

test('?uiCss=off だけが無効', () => {
  assert.equal(uiCssEnabled(''), true);
  assert.equal(uiCssEnabled('?uiCss=off'), false);
  assert.equal(uiCssEnabled('?uiCss=on'), true);
});

function fakeDoc({ throws = false } = {}) {
  const appended = [];
  return {
    appended,
    createElement() {
      if (throws) throw new Error('boom');
      const handlers = {};
      return { dataset: {}, addEventListener: (t, f) => { handlers[t] = f; }, handlers };
    },
    head: { appendChild: el => appended.push(el) },
  };
}

test('attachUiCss: head の末尾に stylesheet の link を1つ足す', () => {
  const document = fakeDoc();
  const link = attachUiCss('ui.css', { document, warn: () => assert.fail('warn') });
  assert.equal(document.appended.length, 1);
  assert.equal(link.rel, 'stylesheet');
  assert.equal(link.href, 'ui.css');
});

test('attachUiCss: 読み込み失敗は警告だけ・例外にしない', () => {
  const document = fakeDoc();
  const warns = [];
  const link = attachUiCss('missing.css', { document, warn: (...a) => warns.push(a) });
  assert.doesNotThrow(() => link.handlers.error());
  assert.equal(warns.length, 1);
});

test('attachUiCss: DOM 操作が例外でも投げず null', () => {
  const warns = [];
  assert.equal(attachUiCss('ui.css', { document: fakeDoc({ throws: true }), warn: (...a) => warns.push(a) }), null);
  assert.equal(warns.length, 1);
});

test('app.js は UI_CSS を起動時に1回だけ読み、フレーム処理（animate）に触れない', () => {
  const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  assert.equal((src.match(/attachUiCss\(/g) || []).length, 1);
  const a = src.indexOf('// ---- 地図側 UI CSS');
  const b = src.indexOf('// ---- 地図側 UI CSS ここまで');
  assert.ok(a >= 0 && b > a);
  assert.doesNotMatch(src.slice(a, b), /requestAnimationFrame|setInterval/);
});

test('エンジン側に地図固有のスタイル値を埋め込まない（ui_css.js に色・CSS 宣言がない）', () => {
  const src = readFileSync(new URL('../ui_css.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b|rgba?\(|--accent/);
});
