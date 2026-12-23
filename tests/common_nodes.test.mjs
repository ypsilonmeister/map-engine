import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  normalizeWikiTitle, findCommonNodes, peerSlugs, createCommonNodeLoader, resolveCommonLinks,
} from '../common_nodes.js';

const path = name => fileURLToPath(new URL(`./fixtures/common_nodes/${name}.json`, import.meta.url));
const nodes = name => JSON.parse(readFileSync(path(name), 'utf8')).nodes;
const pair = (id, map, node, title) => ({ id, map, node, title });

test('判定結果の一覧（固定入力）', () => {
  const peers = [{ map: 'beta', nodes: nodes('beta') }, { map: 'gamma', nodes: nodes('gamma') }];
  assert.deepEqual(findCommonNodes(nodes('alpha'), peers), [
    pair('ALPHA_ID', 'beta', 'BETA_ID', '記事C'), // IDが違っても両側1件なら結ぶ
    pair('SAME', 'beta', 'SAME', '記事A'),
    pair('STYLE', 'beta', 'STYLE', '記事B'),       // 同名が複数なら同じIDだけ（BUILDING は結ばない）
    pair('URL_FORM', 'beta', 'URL_OTHER', '記事 E'),
    pair('SAME', 'gamma', 'GAMMA_A', '記事A'),
  ]);
});

test('判定は双方向で対になる', () => {
  const list = (a, b) => findCommonNodes(nodes(a), [{ map: b, nodes: nodes(b) }]);
  const forward = list('alpha', 'beta').map(c => `${c.id}|${c.node}`).sort();
  const back = list('beta', 'alpha').map(c => `${c.node}|${c.id}`).sort();
  assert.deepEqual(back, forward);
});

test('一覧CLI: 各組を1回ずつ出力する', () => {
  const cli = fileURLToPath(new URL('../tools/list_common_nodes.mjs', import.meta.url));
  const out = execFileSync(process.execPath, [cli, ...['alpha', 'beta', 'gamma'].map(n => `${n}=${path(n)}`)], { encoding: 'utf8' });
  assert.deepEqual(out.trim().split('\n').map(l => l.split('\t').slice(0, 4).join(' ')), [
    'alpha ALPHA_ID beta BETA_ID',
    'alpha SAME beta SAME',
    'alpha STYLE beta STYLE',
    'alpha URL_FORM beta URL_OTHER',
    'alpha SAME gamma GAMMA_A',
    'beta SAME gamma GAMMA_A',
  ]);
});

test('normalizeWikiTitle', () => {
  assert.equal(normalizeWikiTitle(' A_B '), 'A B');
  assert.equal(normalizeWikiTitle('https://ja.m.wikipedia.org/wiki/%E8%A8%98_x'), '記 x');
  assert.equal(normalizeWikiTitle('https://ja.wikipedia.org/wiki/A#s'), 'A#s');
  for (const v of ['', ' ', null, undefined, 3, 'https://en.wikipedia.org/wiki/A',
    'https://ja.wikipedia.org/w/index.php?title=A', 'https://ja.wikipedia.org/wiki/%E0%A4%A']) {
    assert.equal(normalizeWikiTitle(v), null, String(v));
  }
});

test('peerSlugs: 未宣言は空、重複・不正値・自地図を除く', () => {
  assert.deepEqual(peerSlugs(undefined), []);
  assert.deepEqual(peerSlugs('beta'), []);
  assert.deepEqual(peerSlugs(['alpha', 'beta', 'beta', '', 1], '/alpha/index.html'), ['beta']);
});

test('loader: 読めた地図だけで判定し、失敗した地図は次回取り直す', async () => {
  const calls = [];
  const errors = [];
  let gammaDown = true;
  const load = createCommonNodeLoader({
    slugs: ['beta', 'gamma'],
    selfNodes: nodes('alpha'),
    fetchFn: async url => {
      calls.push(url);
      const slug = url.split('/').at(-2);
      if (slug === 'gamma' && gammaDown) return { ok: false, status: 404 };
      return { ok: true, json: async () => ({ nodes: nodes(slug) }) };
    },
    onError: slug => errors.push(slug),
  });
  assert.equal((await load()).length, 4);
  assert.deepEqual(errors, ['gamma']);
  gammaDown = false;
  assert.equal((await load()).length, 5);
  assert.deepEqual(calls, ['beta', 'gamma', 'gamma'].map(s => `https://ypsilonmeister.github.io/${s}/data.json`));
});

test('loader: 通信失敗・壊れた応答でも例外にしない', async () => {
  for (const fetchFn of [async () => { throw new TypeError('offline'); }, async () => ({ ok: true, json: async () => ({}) })]) {
    const load = createCommonNodeLoader({ slugs: ['beta'], selfNodes: nodes('alpha'), fetchFn });
    assert.deepEqual(await load(), []);
  }
});

test('resolveCommonLinks: 共通ノードだけ / 手書きリンクの地図は除く', () => {
  const common = [pair('A', 'm1', 'X', 't'), pair('A', 'm2', 'Y', 't')];
  const names = { m1: { ja: '地図1', en: 'Map 1' } };
  assert.deepEqual(resolveCommonLinks(common, undefined, names, 'A', 'en'), [
    { url: 'https://ypsilonmeister.github.io/m1/#node=X', label: 'Map 1' },
    { url: 'https://ypsilonmeister.github.io/m2/#node=Y', label: 'm2' },
  ]);
  assert.deepEqual(resolveCommonLinks(common, { A: { map: 'm1', node: 'Z' } }, names, 'A', 'ja').map(l => l.label), ['m2']);
  assert.deepEqual(resolveCommonLinks(common, undefined, names, 'B', 'ja'), []);
});
