import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BG_TEXTURE, resolveBackgroundTexture, textureRejectReason, gpuBytes, tileRepeat, bgTextureEnabled, loadTextureImage,
} from '../background_texture.js';

test('未指定は質感なし（理由なし）', () => {
  assert.deepEqual(resolveBackgroundTexture(undefined), { value: null, reason: null });
  assert.deepEqual(resolveBackgroundTexture(null), { value: null, reason: null });
});

test('不正な設定は質感なしと理由', () => {
  for (const cfg of ['x', 1, {}, { src: '' }, { src: 'a.png' }, { src: 'a.png', opacity: 0 },
    { src: 'a.png', opacity: -1 }, { src: 'a.png', opacity: 0.05, tile: 'x' }]) {
    const r = resolveBackgroundTexture(cfg);
    assert.equal(r.value, null);
    assert.ok(r.reason);
  }
});

test('不透明度は 0.20 を超えない', () => {
  assert.equal(BG_TEXTURE.maxOpacity, 0.20);
  assert.equal(resolveBackgroundTexture({ src: 'a.png', opacity: 0.5 }).value.opacity, 0.20);
  assert.equal(resolveBackgroundTexture({ src: 'a.png', opacity: 0.04 }).value.opacity, 0.04);
});

test('タイル寸法は既定値と範囲', () => {
  assert.equal(resolveBackgroundTexture({ src: 'a.png', opacity: 0.04 }).value.tile, 256);
  assert.equal(resolveBackgroundTexture({ src: 'a.png', opacity: 0.04, tile: 10 }).value.tile, 64);
  assert.equal(resolveBackgroundTexture({ src: 'a.png', opacity: 0.04, tile: 5000 }).value.tile, 1024);
});

test('容量の上限: 512KB・GPU 4MB', () => {
  assert.equal(textureRejectReason({ fileBytes: 512 * 1024, width: 1024, height: 1024 }), null);
  assert.match(textureRejectReason({ fileBytes: 512 * 1024 + 1, width: 256, height: 256 }), /file too large/);
  assert.match(textureRejectReason({ fileBytes: 1000, width: 1025, height: 1024 }), /GPU/);
  assert.match(textureRejectReason({ fileBytes: 1000, width: 0, height: 10 }), /empty/);
  assert.equal(gpuBytes(512, 512), 1024 * 1024);
});

test('繰り返し数はタイル寸法で決まる', () => {
  assert.deepEqual(tileRepeat(1280, 720, 256), [5, 2.8125]);
  assert.deepEqual(tileRepeat(0, 0, 256), [1 / 256, 1 / 256]);
});

test('?bgTexture=off だけが無効', () => {
  assert.equal(bgTextureEnabled(''), true);
  assert.equal(bgTextureEnabled('?bgTexture=off'), false);
  assert.equal(bgTextureEnabled('?bgTexture=on'), true);
});

test('app.js の質感の追加箇所に日本語の文字列リテラルを書かない', () => {
  const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const a = src.indexOf('// ---- 背景の質感');
  const b = src.indexOf('// ---- 背景の質感ここまで');
  assert.ok(a >= 0 && b > a);
  const code = src.slice(a, b).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(code, /['"`][^'"`\n]*[\u3040-\u30ff\u4e00-\u9fff][^'"`\n]*['"`]/);
});

test('不正な src でも loadTextureImage は同期例外を投げず reject になる（初期化が止まらない）', async () => {
  let p;
  assert.doesNotThrow(() => { p = loadTextureImage({ src: 'https://[', opacity: 0.05 }, { base: 'http://localhost/' }); });
  await assert.rejects(p, /Invalid URL|invalid/i);
});

test('loadTextureImage: HTTP エラー・容量超過は reject、正常は寸法を返す', async () => {
  const mk = (ok, size) => async () => ({ ok, status: ok ? 200 : 404, blob: async () => ({ size }) });
  const base = 'http://localhost/';
  const decode = async () => ({ width: 64, height: 64 });
  await assert.rejects(loadTextureImage({ src: 'a.png' }, { base, fetch: mk(false, 1), decode }), /HTTP 404/);
  await assert.rejects(loadTextureImage({ src: 'a.png' }, { base, fetch: mk(true, 600 * 1024), decode }), /file too large/);
  const r = await loadTextureImage({ src: 'a.png' }, { base, fetch: mk(true, 100), decode });
  assert.deepEqual([r.width, r.height], [64, 64]);
});

test('app.js は URL 構築を loadTextureImage（async）に任せ、直接 new URL(cfg.src) を呼ばない', () => {
  const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /new URL\(cfg\.src/);
});
