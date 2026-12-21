// 品質自動調整の計測。usage: [PLAYWRIGHT=<playwright の index.mjs>] node tools/perf/quality.mjs [p95|switch|all]
// tools/perf/fixture の合成地図と作業ツリーのエンジンを一時ディレクトリに組んで配信する。
//   p95    : ?quality=off と自動調整を交互に流し、回転中のフレーム時間 p95 を比べる
//   switch : 段階を順に固定し、空白・レイアウト・ラベル配置・グローを確かめる
// 環境変数: RUNS（既定3）、VIEWPORTS（例 360x800@2,1280x720@1）、SETTLE・MEASURE（秒）、CHROME、SOFTWARE=0（実機 GPU）
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { p95 } from '../../quality_auto.js';

const { chromium } = await import(process.env.PLAYWRIGHT ? pathToFileURL(process.env.PLAYWRIGHT).href : 'playwright');
const section = process.argv[2] || 'all';
const RUNS = Number(process.env.RUNS || 3);
const SETTLE = Number(process.env.SETTLE || 30);
const MEASURE = Number(process.env.MEASURE || 20);
const VIEWPORTS = (process.env.VIEWPORTS || '1280x720@2,1280x720@1,360x800@2,360x800@1')
  .split(',').map(v => v.match(/(\d+)x(\d+)@(\d+)/).slice(1).map(Number));

const perfDir = path.dirname(fileURLToPath(import.meta.url));
const engine = path.resolve(perfDir, '../..');
const fx = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-fx-'));
fs.cpSync(path.join(perfDir, 'fixture'), fx, { recursive: true });
fs.mkdirSync(path.join(fx, 'engine'));
for (const f of fs.readdirSync(engine)) {
  if (/\.(js|css)$/.test(f)) fs.copyFileSync(path.join(engine, f), path.join(fx, 'engine', f));
}
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const file = path.join(fx, path.normalize(new URL(req.url, 'http://x').pathname));
  fs.readFile(file, (err, body) => {
    res.writeHead(err ? 404 : 200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(err ? '' : body);
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/index.html?perf=1&engineDebug`;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const median = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: process.env.SOFTWARE === '0' ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
let failed = false;
const report = (ok, name, info) => {
  if (!ok) failed = true;
  console.log(`${ok ? 'OK ' : 'NG '} ${name} ${JSON.stringify(info)}`);
};

async function open(w, h, dpr, query, reduced = true) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: h }, deviceScaleFactor: dpr, reducedMotion: reduced ? 'reduce' : 'no-preference',
  });
  await ctx.addInitScript(() => { // 種固定の Math.random
    let a = 20;
    Math.random = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(base + query);
  await page.waitForFunction(() => window.__mapPerf?.snapshot()?.marks?.firstRender, null, { timeout: 120000 });
  return { ctx, page, errors };
}
const snap = page => page.evaluate(() => window.__mapPerf.snapshot());

async function measure(w, h, dpr, on) {
  const { ctx, page, errors } = await open(w, h, dpr, on ? '' : '&quality=off');
  await page.evaluate(() => window.__mapEngineDebug.spin(0.6));
  await sleep(SETTLE * 1000);
  const a = await snap(page);
  await sleep(MEASURE * 1000);
  const b = await snap(page);
  await ctx.close();
  const ms = b.quality.samples.filter(([t]) => t > a.t && t <= b.t).map(s => s[1]);
  return {
    p95: p95(ms), p50: median(ms), n: ms.length, tierAtStart: a.quality.tier, switches: b.quality.switches,
    physics: (b.counters.stepPhysics ?? 0) - (a.counters.stepPhysics ?? 0), errors,
  };
}

if (section === 'p95' || section === 'all') {
  for (const [w, h, dpr] of VIEWPORTS) {
    const name = `${w}x${h}@${dpr}`;
    const res = { off: [], on: [] };
    for (let run = 0; run < RUNS; run++) {
      for (const mode of ['off', 'on']) {
        const r = await measure(w, h, dpr, mode === 'on');
        console.error(name, mode, run, JSON.stringify(r));
        report(r.physics === 0 && r.errors.length === 0, `${name} ${mode} 物理停止・エラーなし`, { physics: r.physics, errors: r.errors });
        res[mode].push(r);
      }
    }
    const off = median(res.off.map(r => r.p95));
    const on = median(res.on.map(r => r.p95));
    const info = { off: res.off.map(r => Math.round(r.p95)), on: res.on.map(r => Math.round(r.p95)), ratio: +(on / off).toFixed(2) };
    report(on / off <= 0.6, `${name} p95(ON)/p95(OFF) <= 0.60`, info);
    report(res.on.every(r => r.tierAtStart === 3), `${name} 計測開始時に段階3`, { tiers: res.on.map(r => r.tierAtStart) });
    report(res.on.every(r => r.switches.every((s, i) => s.to > s.from && (i === 0 || s.t - r.switches[i - 1].t >= 2000))),
      `${name} 切り替え間隔 2 秒以上・上げなし`, { switches: res.on.map(r => r.switches.map(s => [Math.round(s.t), s.to])) });
  }
}

async function settled(page, timeout = 120000) {
  const t0 = Date.now();
  await sleep(500);
  while (Date.now() - t0 < timeout) {
    if (!(await snap(page)).scheduled) return true;
    await sleep(500);
  }
  return false;
}
// 背景色（最頻色）から離れた画素の割合
async function inkRatio(page) {
  const box = await page.locator('#stage canvas').boundingBox();
  const png = (await page.screenshot({ clip: box, timeout: 120000 })).toString('base64');
  return page.evaluate(async src => {
    const img = new Image();
    img.src = `data:image/png;base64,${src}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const freq = new Map();
    for (let i = 0; i < d.length; i += 4) {
      const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      freq.set(k, (freq.get(k) ?? 0) + 1);
    }
    const bg = [...freq].sort((x, y) => y[1] - x[1])[0][0];
    let ink = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (Math.abs(d[i] - (bg >> 16)) + Math.abs(d[i + 1] - ((bg >> 8) & 255)) + Math.abs(d[i + 2] - (bg & 255)) > 24) ink++;
    }
    return ink / (d.length / 4);
  }, png);
}
const layout = page => page.evaluate(() => ({
  rects: ['#stage canvas', 'header', '#controls', '#guidePanel'].map(s => {
    const r = document.querySelector(s).getBoundingClientRect();
    return [r.x, r.y, r.width, r.height];
  }),
  labels: window.__mapEngineDebug.stats().labels.rects,
}));
const state = page => page.evaluate(() => window.__mapEngineDebug.stats().quality);

if (section === 'switch' || section === 'all') {
  for (const [w, h, dpr] of VIEWPORTS) {
    const name = `${w}x${h}@${dpr}`;
    const { ctx, page, errors } = await open(w, h, dpr, '&quality=0');
    await page.click('#introExploreBtn');
    await settled(page);
    let prev = { ink: await inkRatio(page), layout: await layout(page) };
    for (const tier of [1, 2, 3, 0]) {
      await page.evaluate(n => window.__mapEngineDebug.setQualityTier(n), tier);
      await sleep(3000);
      await settled(page);
      const cur = { ink: await inkRatio(page), layout: await layout(page) };
      const q = await state(page);
      report(q.tier === tier && q.pixelRatio === Math.min(dpr, [2, 1.5, 1, 1][tier])
        && (tier === 3 ? q.glowsVisible === 0 : q.glowsVisible > 0 && q.glowQuality === 1)
        && cur.ink >= prev.ink * 0.5
        && JSON.stringify(cur.layout) === JSON.stringify(prev.layout),
      `${name} 段階${tier}へ切り替え`, {
        ...q, ink: [+prev.ink.toFixed(4), +cur.ink.toFixed(4)],
        sameRects: JSON.stringify(cur.layout.rects) === JSON.stringify(prev.layout.rects),
        sameLabels: JSON.stringify(cur.layout.labels) === JSON.stringify(prev.layout.labels),
        labels: Object.keys(cur.layout.labels).length,
      });
      prev = cur;
    }
    report(errors.length === 0, `${name} ページエラーなし`, { errors });
    await ctx.close();
  }
  // 動きを減らさない設定: グローのフェードが最後まで進む
  const { ctx, page } = await open(360, 800, 1, '&quality=0', false);
  for (const tier of [3, 0]) {
    await page.evaluate(n => window.__mapEngineDebug.setQualityTier(n), tier);
    const ok = await page.waitForFunction(n => {
      const q = window.__mapEngineDebug.stats().quality;
      return n === 3 ? q.glowQuality === 0 && q.glowsVisible === 0 : q.glowQuality === 1 && q.glowsVisible > 0;
    }, tier, { timeout: 60000 }).then(() => true, () => false);
    report(ok, `フェード（動きあり）段階${tier}`, await state(page));
  }
  await ctx.close();
}

await browser.close();
server.close();
fs.rmSync(fx, { recursive: true, force: true });
process.exitCode = failed ? 1 : 0;
