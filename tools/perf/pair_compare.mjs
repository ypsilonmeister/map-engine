// 二点の照合台（#23）の UI 確認。usage: [PLAYWRIGHT=<playwright の index.mjs>] node tools/perf/pair_compare.mjs
// tools/perf/fixture（または MAP=<地図のディレクトリ>）を一時ディレクトリへコピーし、engine/ にこのブランチの *.js と *.css を置いて配信する。
// 360x800 と 1280x720 × DPR 1/2 で、開始・相手のタップ・直接の関係あり／なし／共通隣接・Esc と通常選択への復帰を確かめる。
// 環境変数: CHROME、SOFTWARE=0（実機 GPU）、SHOTS=<dir>
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { comparePair } from '../../pair_compare.js';

const { chromium } = await import(process.env.PLAYWRIGHT ? pathToFileURL(process.env.PLAYWRIGHT).href : 'playwright');
const VIEWPORTS = [[360, 800, 1], [360, 800, 2], [1280, 720, 1], [1280, 720, 2]];
const perfDir = path.dirname(fileURLToPath(import.meta.url));
const engine = path.resolve(perfDir, '../..');
const fx = fs.mkdtempSync(path.join(os.tmpdir(), 'pair-fx-'));
fs.cpSync(process.env.MAP || path.join(perfDir, 'fixture'), fx, {
  recursive: true, filter: src => !['engine', '.git'].includes(path.basename(src)),
});
fs.mkdirSync(path.join(fx, 'engine'));
for (const f of fs.readdirSync(engine)) {
  if (/\.(js|css)$/.test(f)) fs.copyFileSync(path.join(engine, f), path.join(fx, 'engine', f));
}
const { edges, nodes } = JSON.parse(fs.readFileSync(path.join(fx, 'data.json'), 'utf8'));

// 起点 a と、直接の辺あり direct／辺も共通隣接もない none／共通隣接だけ shared の相手候補を実データから選ぶ
const CANDIDATES = 12;
let pick = null;
// 相手の球が手前の球に隠れても候補が尽きないように、次数の多いノードから起点を探す
const degree = id => edges.filter(e => e.s === id || e.t === id).length;
for (const { id: a } of [...nodes].sort((x, y) => degree(y.id) - degree(x.id))) {
  const list = { direct: [], none: [], shared: [] };
  for (const { id } of nodes) {
    if (id === a) continue;
    const r = comparePair(edges, a, id);
    list[r.direct.length ? 'direct' : r.common.length ? 'shared' : 'none'].push(id);
  }
  if (Object.values(list).every(l => l.length)) { pick = { a, ...list }; break; }
}
if (!pick) throw new Error('no suitable nodes in data.json');
const nameOf = id => nodes.find(n => n.id === id).name;

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const name = path.normalize(new URL(req.url, 'http://x').pathname);
  const file = path.join(fx, name === '/' ? 'index.html' : name);
  fs.readFile(file, (err, body) => {
    res.writeHead(err ? 404 : 200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(err ? '' : body);
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/index.html?engineDebug&quality=0`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: process.env.SOFTWARE === '0' ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
let failed = false;
const report = (ok, name, info = '') => {
  if (!ok) failed = true;
  console.log(`${ok ? 'OK ' : 'NG '} ${name} ${info === '' ? '' : JSON.stringify(info)}`);
};

for (const [w, h, dpr] of VIEWPORTS) {
  const tag = `${w}x${h}@${dpr}`;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, reducedMotion: 'reduce', locale: 'ja-JP' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(base);
  await page.waitForFunction(() => window.__mapEngineDebug);
  await page.click('#introExploreBtn');
  await sleep(1500);

  const panel = () => page.locator('#detail').innerText();
  // 相手は実際のポインタで選ぶ。パネルや他の球に隠れるため、球の位置へ canvas の click イベントを送る
  const tap = async point => {
    await page.evaluate(({ x, y }) => {
      const c = document.querySelector('#stage canvas');
      const init = { clientX: x, clientY: y, bubbles: true, isPrimary: true, pointerId: 1, pointerType: 'mouse' };
      c.dispatchEvent(new PointerEvent('pointerdown', init));
      window.dispatchEvent(new PointerEvent('pointerup', init));
      c.dispatchEvent(new MouseEvent('click', init));
    }, point);
    await sleep(300);
  };
  const tapNode = async id => tap(await page.evaluate(i => window.__mapEngineDebug.nodeScreenPos(i), id));
  const startFrom = async id => {
    await page.evaluate(i => window.__mapEngineDebug.select(i), id);
    // スマホは縮小段だとボタンが隠れるので、シートを広げてから押す
    if (w <= 720) await page.click('#detail .sheet-handle');
    await page.click('#compareBtn');
    await sleep(500);
  };
  // 手前に重なる球が拾われることがあるので、狙った相手が拾えるまで候補を替える
  const check = async kind => {
    await startFrom(pick.a);
    report((await panel()).includes('相手の球をタップ'), `${tag} ${kind} waiting`);
    await tap({ x: 2, y: await page.evaluate(() => document.querySelector('#stage canvas').getBoundingClientRect().top + 2) });
    report((await panel()).includes('相手の球をタップ'), `${tag} ${kind} empty tap keeps waiting`);
    let hit = null;
    for (const target of pick[kind].slice(0, CANDIDATES)) {
      await tapNode(target);
      const title = await page.locator('#detail h2').textContent();
      if (title === `${nameOf(pick.a)} と ${nameOf(target)}`) { hit = target; break; }
      if (await page.locator('#compareAgain').count()) {
        if (w <= 720 && await page.locator('#detail[data-sheet="peek"]').count()) await page.click('#detail .sheet-handle');
        await page.click('#compareAgain');
        await sleep(300);
      }
    }
    if (!hit) { report(false, `${tag} ${kind} result (no target could be tapped)`); return null; }
    const text = await panel();
    const { direct, common } = comparePair(edges, pick.a, hit);
    const ok = (direct.length ? text.includes(`直接の関係（${direct.length}件）`) : text.includes('直接の関係なし'))
      && (common.length ? text.includes(`共通の隣接ノード（${common.length}件）`) : !text.includes('共通の隣接'));
    report(ok, `${tag} ${kind} result`, ok ? '' : { hit, text: text.slice(0, 200) });
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${kind}-${w}x${h}-${dpr}.png`) });
    return hit;
  };

  const directHit = await check('direct');
  await check('none');
  await check('shared');

  await page.keyboard.press('Escape');
  await sleep(300);
  report(await page.locator('#compareBtn').count() === 1, `${tag} Esc returns to detail of origin`);
  if (directHit) {
    await startFrom(pick.a);
    await tapNode(directHit);
    await tapNode(directHit);
    report(await page.locator('#compareBtn').count() === 1, `${tag} tap after result is a normal selection`);
  }
  report(errors.length === 0, `${tag} no page errors`, errors.length ? errors : '');
  await ctx.close();
}
await browser.close();
server.close();
fs.rmSync(fx, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
