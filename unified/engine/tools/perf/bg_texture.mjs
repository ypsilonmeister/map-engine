// 背景質感の計測（Issue #12）。usage: [PLAYWRIGHT=<playwright の index.mjs>] node tools/perf/bg_texture.mjs [p95|contrast|memory|all]
// tools/perf/fixture（質感 ON の合成地図）と作業ツリーのエンジンを一時ディレクトリに組んで配信する。OFF は ?bgTexture=off。
//   p95      : 同じ固定入力（種固定の乱数・一定速度回転・?quality=off）で OFF/ON を交互に流し、フレーム時間 p95 の比を出す
//   contrast : 同じ静止状態の OFF/ON スクリーンショットの画素から、ラベルごとの文字と背景のコントラスト比を比べる（pixelMinRatio＝同一画素ごとの背景コントラスト低下率の最小値は報告のみで判定には使わない）
//   memory   : テクスチャの実ファイルサイズ・寸法・GPU 容量とテクスチャ数の増分
// 環境変数: RUNS（既定5）、SETTLE・MEASURE（秒）、VIEWPORTS（例 360x800@2,1280x720@1）、CHROME、SOFTWARE=0（実機 GPU）
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { p95 } from '../../quality_auto.js';

const { chromium } = await import(process.env.PLAYWRIGHT ? pathToFileURL(process.env.PLAYWRIGHT).href : 'playwright');
const section = process.argv[2] || 'all';
const RUNS = Number(process.env.RUNS || 5);
const SETTLE = Number(process.env.SETTLE || 10);
const MEASURE = Number(process.env.MEASURE || 20);
const VIEWPORTS = (process.env.VIEWPORTS || '1280x720@2,1280x720@1,360x800@2,360x800@1')
  .split(',').map(v => v.match(/(\d+)x(\d+)@(\d+)/).slice(1).map(Number));

const perfDir = path.dirname(fileURLToPath(import.meta.url));
const engine = path.resolve(perfDir, '../..');
const fx = fs.mkdtempSync(path.join(os.tmpdir(), 'bgtex-fx-'));
fs.cpSync(path.join(perfDir, 'fixture'), fx, { recursive: true });
fs.mkdirSync(path.join(fx, 'engine'));
for (const f of fs.readdirSync(engine)) {
  if (/\.(js|css)$/.test(f)) fs.copyFileSync(path.join(engine, f), path.join(fx, 'engine', f));
}
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const file = path.join(fx, path.normalize(new URL(req.url, 'http://x').pathname));
  fs.readFile(file, (err, body) => {
    res.writeHead(err ? 404 : 200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(err ? '' : body);
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/index.html?perf=1&engineDebug&quality=off`;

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

async function open(w, h, dpr, on, reduced) {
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
  page.on('console', m => { if (m.type() === 'warning' && /BACKGROUND_TEXTURE/.test(m.text())) errors.push(m.text()); });
  await page.goto(base + (on ? '' : '&bgTexture=off'));
  await page.waitForFunction(() => window.__mapPerf?.snapshot()?.marks?.firstRender, null, { timeout: 120000 });
  if (on) await page.waitForFunction(() => window.__mapEngineDebug.bgTexture().loaded, null, { timeout: 30000 });
  return { ctx, page, errors };
}
const snap = page => page.evaluate(() => window.__mapPerf.snapshot());

async function measure(w, h, dpr, on) {
  const { ctx, page, errors } = await open(w, h, dpr, on, true);
  await page.evaluate(() => window.__mapEngineDebug.spin(0.6));
  await sleep(SETTLE * 1000);
  const a = await snap(page);
  await sleep(MEASURE * 1000);
  const b = await snap(page);
  const bg = await page.evaluate(() => window.__mapEngineDebug.bgTexture());
  await ctx.close();
  const ms = b.quality.samples.filter(([t]) => t > a.t && t <= b.t).map(s => s[1]);
  return { p95: p95(ms), p50: median(ms), n: ms.length, bg, errors };
}

if (section === 'p95' || section === 'all') {
  for (const [w, h, dpr] of VIEWPORTS) {
    const name = `${w}x${h}@${dpr}`;
    const res = { off: [], on: [] };
    for (let run = 0; run < RUNS; run++) {
      for (const mode of ['off', 'on']) {
        const r = await measure(w, h, dpr, mode === 'on');
        console.error(name, mode, run, JSON.stringify(r));
        report(r.errors.length === 0 && r.bg.loaded === (mode === 'on'), `${name} ${mode} エラーなし・質感の有無`, { bg: r.bg, errors: r.errors });
        res[mode].push(r);
      }
    }
    const off = median(res.off.map(r => r.p95));
    const on = median(res.on.map(r => r.p95));
    report(on / off <= 1.05, `${name} p95(ON)/p95(OFF) <= 1.05`, {
      off: res.off.map(r => +r.p95.toFixed(1)), on: res.on.map(r => +r.p95.toFixed(1)),
      medianOff: +off.toFixed(1), medianOn: +on.toFixed(1), ratio: +(on / off).toFixed(3),
      samples: [res.off[0].n, res.on[0].n],
    });
  }
}

const lum = (r, g, b) => {
  const f = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
// スクリーンショット（PNG の base64）から RGBA を取り出す
const decode = (page, b64) => page.evaluate(async src => {
  const img = new Image();
  img.src = `data:image/png;base64,${src}`;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  return { w: img.width, h: img.height, data: Array.from(g.getImageData(0, 0, c.width, c.height).data) };
}, b64);

async function shot(w, h, dpr, on) {
  const { ctx, page, errors } = await open(w, h, dpr, on, true);
  await page.click('#introExploreBtn');
  const t0 = Date.now();
  await sleep(1000);
  while (Date.now() - t0 < 120000 && (await snap(page)).scheduled) await sleep(500);
  const box = await page.locator('#stage canvas').boundingBox();
  const labels = await page.evaluate(() => window.__mapEngineDebug.stats().labels.rects);
  const canvasPng = (await page.screenshot({ clip: box, timeout: 120000 })).toString('base64');
  const img = await decode(page, canvasPng);
  await ctx.close();
  return { img, labels, box, errors };
}

// ラベルごとに、文字（矩形内で最も明るい画素）と背景（矩形内で文字の半分未満の明るさの画素のうち最も明るい点）の
// コントラスト比を OFF/ON で求める。背景の候補は OFF 画像の画素で決め、ON では同じ位置を見る（最悪点＝最も明るい背景）。
function contrastOf(off, on, labels, scale) {
  const out = [];
  for (const [id, r] of Object.entries(labels)) {
    const x0 = Math.max(0, Math.floor(r.left * scale)), y0 = Math.max(0, Math.floor(r.top * scale));
    const x1 = Math.min(off.w, Math.ceil(r.right * scale)), y1 = Math.min(off.h, Math.ceil(r.bottom * scale));
    let lt = 0;
    const px = [];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * off.w + x) * 4;
      const l = lum(off.data[i], off.data[i + 1], off.data[i + 2]);
      px.push([i, l]);
      if (l > lt) lt = l;
    }
    if (lt <= 0) continue;
    let bgOff = 0, bgOn = 0, n = 0, pixMin = Infinity;
    for (const [i, l] of px) {
      if (l >= lt / 2) continue;
      n++;
      const lo = lum(on.data[i], on.data[i + 1], on.data[i + 2]);
      bgOff = Math.max(bgOff, l);
      bgOn = Math.max(bgOn, lo);
      pixMin = Math.min(pixMin, (l + 0.05) / (lo + 0.05)); // 同一画素の背景コントラストの ON/OFF 比
    }
    if (!n) continue;
    const crOff = (lt + 0.05) / (bgOff + 0.05), crOn = (lt + 0.05) / (bgOn + 0.05);
    out.push({ id, crOff, crOn, ratio: crOn / crOff, pixMin });
  }
  return out;
}

if (section === 'contrast' || section === 'all') {
  for (const [w, h, dpr] of VIEWPORTS) {
    const name = `${w}x${h}@${dpr}`;
    const off = await shot(w, h, dpr, false);
    const on = await shot(w, h, dpr, true);
    const rows = contrastOf(off.img, on.img, off.labels, off.img.w / off.box.width);
    const worst = rows.reduce((m, r) => (r.ratio < m.ratio ? r : m), rows[0] ?? { id: null, ratio: NaN });
    const pixelMinRatio = Math.min(...rows.map(r => r.pixMin));
    const minOff = Math.min(...rows.map(r => r.crOff)), minOn = Math.min(...rows.map(r => r.crOn));
    let diff = 0;
    for (let i = 0; i < off.img.data.length; i += 4) {
      if (off.img.data[i] !== on.img.data[i] || off.img.data[i + 1] !== on.img.data[i + 1] || off.img.data[i + 2] !== on.img.data[i + 2]) diff++;
    }
    report(rows.length > 0 && worst.ratio >= 0.95 && minOn / minOff >= 0.95 && !off.errors.length && !on.errors.length,
      `${name} コントラスト比 ON/OFF >= 0.95`, {
        labels: rows.length, worstLabel: worst.id, worstRatio: +worst.ratio.toFixed(4),
        minCrOff: +minOff.toFixed(3), minCrOn: +minOn.toFixed(3), minRatio: +(minOn / minOff).toFixed(4), pixelMinRatio: +pixelMinRatio.toFixed(4),
        changedPixelRatio: +(diff / (off.img.data.length / 4)).toFixed(3), errors: [...off.errors, ...on.errors],
      });
  }
}

if (section === 'memory' || section === 'all') {
  const file = path.join(fx, 'bg_texture.png');
  const { ctx, page, errors } = await open(1280, 720, 1, true, true);
  const on = await page.evaluate(() => ({ bg: window.__mapEngineDebug.bgTexture(), textures: window.__mapEngineDebug.stats().textures }));
  await ctx.close();
  const o2 = await open(1280, 720, 1, false, true);
  const off = await o2.page.evaluate(() => window.__mapEngineDebug.stats().textures);
  await o2.ctx.close();
  const bytes = fs.statSync(file).size;
  report(bytes <= 512 * 1024 && on.bg.gpuBytes <= 4 * 1024 * 1024 && on.textures - off === 0 && !errors.length,
    'テクスチャ容量', { fileBytes: bytes, width: on.bg.width, height: on.bg.height, gpuBytes: on.bg.gpuBytes, texturesOff: off, texturesOn: on.textures, opacity: on.bg.opacity });
}

await browser.close();
server.close();
fs.rmSync(fx, { recursive: true, force: true });
process.exitCode = failed ? 1 : 0;
