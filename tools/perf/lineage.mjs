// 系譜の道（#10）の UI 確認。usage: [PLAYWRIGHT=<playwright の index.mjs>] node tools/perf/lineage.mjs
// tools/perf/fixture を一時ディレクトリへコピーし、engine/ にこのブランチの *.js と *.css を置いて配信する。
// 360x800 と 1280x720 × DPR 1/2 で、ボタン・描き出し・Esc／選択解除での解除・reduced-motion を確かめる。
// 環境変数: CHROME、SOFTWARE=0（実機 GPU）、SHOTS=<dir>（スクリーンショットの保存先）
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT ? pathToFileURL(process.env.PLAYWRIGHT).href : 'playwright');
const VIEWPORTS = [[360, 800, 1], [360, 800, 2], [1280, 720, 1], [1280, 720, 2]];
const perfDir = path.dirname(fileURLToPath(import.meta.url));
const engine = path.resolve(perfDir, '../..');
const fx = fs.mkdtempSync(path.join(os.tmpdir(), 'lineage-fx-'));
fs.cpSync(path.join(perfDir, 'fixture'), fx, { recursive: true });
fs.mkdirSync(path.join(fx, 'engine'));
for (const f of fs.readdirSync(engine)) {
  if (/\.(js|css)$/.test(f)) fs.copyFileSync(path.join(engine, f), path.join(fx, 'engine', f));
}
const data = JSON.parse(fs.readFileSync(path.join(fx, 'data.json'), 'utf8'));
const TYPES = new Set(['系譜', '師弟']);
const cnt = new Map();
for (const e of data.edges) {
  if (!TYPES.has(e.type)) continue;
  for (const id of [e.s, e.t]) cnt.set(id, (cnt.get(id) ?? 0) + 1);
}
const withLineage = [...cnt].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
const without = data.nodes.find(n => !cnt.has(n.id) && data.edges.some(e => e.s === n.id || e.t === n.id)).id;

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const file = path.join(fx, path.normalize(new URL(req.url, 'http://x').pathname));
  fs.readFile(file, (err, body) => {
    res.writeHead(err ? 404 : 200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(err ? '' : body);
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/index.html?perf=1&engineDebug&quality=0`;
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

async function open(w, h, dpr, reduced) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: h }, deviceScaleFactor: dpr, reducedMotion: reduced ? 'reduce' : 'no-preference',
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Story validation failed')) errors.push(m.text()); }); // fixture のストーリーは既知の警告
  await page.goto(base);
  await page.waitForFunction(() => window.__mapPerf?.snapshot()?.physicsFrozen, null, { timeout: 600000, polling: 500 });
  await sleep(2500); // カメラの移動を待つ
  return { ctx, page, errors };
}
const dbg = (page, fn, arg) => page.evaluate(([f, a]) => window.__mapEngineDebug[f](a), [fn, arg]);
// 操作の前の frameNo を控え、操作のあとに描画フレームが 1 つ進むまで待つ
const afterFrame = async (page, action) => {
  const f = await dbg(page, 'frameNo');
  await action();
  await page.waitForFunction(n => window.__mapEngineDebug.frameNo() > n, f, { polling: 16 });
};
const shown = page => page.evaluate(() => Object.keys(window.__mapEngineDebug.stats().labels.rects).sort());
const sameSet = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

for (const [w, h, dpr] of VIEWPORTS) {
  const tag = `${w}x${h}@${dpr}`;
  const { ctx, page, errors } = await open(w, h, dpr, false);
  // 1. ボタン
  await dbg(page, 'select', without);
  await sleep(300);
  report(await page.locator('#lineageBtn').count() === 0, `${tag} 系譜の辺が無いノードではボタンが出ない`);
  await dbg(page, 'select', withLineage);
  await sleep(1500);
  const btn = page.locator('#lineageBtn');
  report(await btn.count() === 1 && await btn.getAttribute('aria-pressed') === 'false', `${tag} ボタンが出ている`);
  const before = await shown(page);
  // 2. 描き出し
  await btn.scrollIntoViewIfNeeded();
  await btn.click();
  const mids = [];
  for (let i = 0; i < 6; i++) {
    await sleep(350);
    const l = await dbg(page, 'lineage');
    if (l) mids.push(l);
    if (i === 2 && process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `lineage-mid-${tag}.png`) });
  }
  const first = mids[0];
  report(Boolean(first) && first.duration <= 2.5 && await btn.getAttribute('aria-pressed') === 'true', `${tag} 描き出しが始まる`,
    first && { duration: first.duration, nodes: Object.keys(first.nodes).length, edges: first.edges.length });
  const lastEmph = mids.map(l => l.edges.map(e => e.emphasis));
  const changed = lastEmph[0].some((v, i) => v !== lastEmph.at(-1)[i]);
  report(changed, `${tag} 辺の明るさが時間とともに変わる`);
  await sleep(1000);
  // 最後の 1 枚を描いた直後の予約が残っていないか（数フレーム以内に止まること）
  await page.waitForFunction(() => !window.__mapPerf.snapshot().scheduled, null, { timeout: 1500, polling: 16 }).catch(() => {});
  const done = await dbg(page, 'lineage');
  const snap = await page.evaluate(() => window.__mapPerf.snapshot());
  report(done.elapsed === done.duration && done.levels.every(v => v === 1) && snap.scheduled === false,
    `${tag} 2.6 秒後に描ききって予約が止まる`, { elapsed: done.elapsed, scheduled: snap.scheduled });
  const c0 = (await page.evaluate(() => window.__mapPerf.snapshot())).counters?.['dirty.lineage'];
  await sleep(500);
  const c1 = (await page.evaluate(() => window.__mapPerf.snapshot())).counters?.['dirty.lineage'];
  report(c0 === c1, `${tag} 描ききった後に dirty.lineage が増えない`, { c0, c1 });
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `lineage-done-${tag}.png`) });
  // 長いフレーム（650ms の主スレッド停止）があっても、実時間で duration + 余裕のうちに描ききる
  {
    await page.keyboard.press('Escape');
    await sleep(300);
    const wall = await page.evaluate(async () => {
      const t0 = performance.now();
      window.__mapEngineDebug.setLineage(true);
      await new Promise(r => setTimeout(r, 100));
      const stall = performance.now() + 650;
      while (performance.now() < stall) { /* 主スレッドを止める */ }
      for (;;) {
        const l = window.__mapEngineDebug.lineage();
        if (l && l.elapsed === l.duration) return { sec: (performance.now() - t0) / 1000, duration: l.duration };
        if (performance.now() - t0 > 8000) return { sec: Infinity, duration: l?.duration };
        await new Promise(r => setTimeout(r, 16));
      }
    });
    report(wall.sec <= wall.duration + 0.6, `${tag} 長いフレームがあっても実時間で描ききる`, wall);
  }
  // 3. 減光と光点フローが止まる
  const flow = await dbg(page, 'edgeFlow');
  report(flow.count === 0, `${tag} 光点フローが止まっている`);
  // 4. Esc で解除
  await afterFrame(page, () => page.keyboard.press('Escape'));
  const lvl = await dbg(page, 'focusLevel');
  const afterEsc = await shown(page);
  const st = await dbg(page, 'stats');
  report(await dbg(page, 'lineage') === null && lvl === 1, `${tag} Esc で即座に解除され近傍ハイライトは level 1`, { lvl });
  report(st.labels.pending === 0 && sameSet(afterEsc, before), `${tag} Esc 後のラベルが系譜前の集合に戻る`,
    { pending: st.labels.pending, before, afterEsc });
  // 5. 選択の解除での解除
  await page.locator('#lineageBtn').click();
  await sleep(2700);
  const pre = await shown(page); void pre;
  await afterFrame(page, () => dbg(page, 'clearSelection'));
  const st2 = await dbg(page, 'stats');
  report(await dbg(page, 'lineage') === null && st2.labels.pending === 0, `${tag} 選択の解除で系譜が消えラベルが確定する`);
  report(await page.locator('#lineageBtn').count() === 0, `${tag} 解除後にボタンが残らない`);
  report(errors.length === 0, `${tag} エラー無し`, errors);
  await ctx.close();
}

// 7. reduced-motion
{
  const { ctx, page, errors } = await open(1280, 720, 1, true);
  await dbg(page, 'select', withLineage);
  await sleep(500);
  await afterFrame(page, () => page.locator('#lineageBtn').click());
  const l = await dbg(page, 'lineage');
  const snap = await page.evaluate(() => window.__mapPerf.snapshot());
  report(Boolean(l) && l.levels.every(v => v === 1) && l.elapsed === l.duration, 'reduced-motion: 押した最初のフレームで全段が 1');
  report(errors.length === 0, 'reduced-motion: エラー無し', errors);
  void snap;
  await ctx.close();
}

await browser.close();
server.close();
console.log(failed ? 'FAILED' : 'ALL OK');
process.exit(failed ? 1 : 0);
