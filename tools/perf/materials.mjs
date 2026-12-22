// 材質プリセット（Issue #26）の実描画の確認。usage: [PLAYWRIGHT=<playwright の index.mjs>] node tools/perf/materials.mjs [same|color|p95|shot|all]
//   same  : 材質の指定なしが、比較元（BASE_REF、既定 origin/main）のエンジンと画素まで一致するか
//   color : 分野ごとのハブ（ハロー付き）を固定座標に並べ、球の画素の平均色の色差を standard と比べる
//   p95   : 合成地図を回転させたフレーム時間 p95（standard と各プリセット。合否にはしない）
//   shot  : 合成地図の画面を OUT_DIR（既定 一時ディレクトリ）へ保存する
// 環境変数: RUNS（既定3）、SETTLE・MEASURE（秒）、VIEWPORTS（例 360x800@2,1280x720@1）、CHROME、SOFTWARE=0（実機 GPU）
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MATERIAL_PRESETS } from '../../node_material.js';
import { p95 } from '../../quality_auto.js';
import { ciede2000, hexToLab } from '../../tests/fixtures/ciede2000.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT ? pathToFileURL(process.env.PLAYWRIGHT).href : 'playwright');
const section = process.argv[2] || 'all';
const RUNS = Number(process.env.RUNS || 3);
const SETTLE = Number(process.env.SETTLE || 10);
const MEASURE = Number(process.env.MEASURE || 15);
const VIEWPORTS = (process.env.VIEWPORTS || '1280x720@1,1280x720@2,360x800@1,360x800@2')
  .split(',').map(v => v.match(/(\d+)x(\d+)@(\d+)/).slice(1).map(Number));
const PRESETS = Object.keys(MATERIAL_PRESETS);

const perfDir = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(perfDir, '../..');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'materials-fx-'));
const OUT = process.env.OUT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'materials-shot-'));
fs.mkdirSync(OUT, { recursive: true });
const palettes = JSON.parse(fs.readFileSync(path.join(repo, 'tests/fixtures/palettes_2026-12-18.json')));
const fixtureData = JSON.parse(fs.readFileSync(path.join(perfDir, 'fixture/data.json')));

// name のディレクトリに合成地図とエンジンを組む。ref があればその版のエンジンを使う
function site(name, { data = fixtureData, material, config, ref } = {}) {
  const dir = path.join(root, name);
  fs.cpSync(path.join(perfDir, 'fixture'), dir, { recursive: true });
  const engine = path.join(dir, 'engine');
  fs.mkdirSync(engine);
  if (ref) {
    const tar = execFileSync('git', ['-C', repo, 'archive', ref], { maxBuffer: 1 << 28 });
    execFileSync('tar', ['-x', '-C', engine], { input: tar });
  } else {
    for (const f of fs.readdirSync(repo)) {
      if (/\.(js|css)$/.test(f)) fs.copyFileSync(path.join(repo, f), path.join(engine, f));
    }
  }
  const palette = material === undefined ? data.palette : { ...data.palette, material };
  fs.writeFileSync(path.join(dir, 'data.json'), JSON.stringify(palette ? { ...data, palette } : data));
  if (config) fs.writeFileSync(path.join(dir, 'config.js'), config(fs.readFileSync(path.join(dir, 'config.js'), 'utf8')));
  return name;
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const file = path.join(root, path.normalize(new URL(req.url, 'http://x').pathname));
  fs.readFile(file, (err, body) => {
    res.writeHead(err ? 404 : 200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(err ? '' : body);
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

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
const snap = page => page.evaluate(() => window.__mapPerf.snapshot());

async function open(name, w, h, dpr, query = '&quality=0') {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, reducedMotion: 'reduce' });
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
  await page.goto(`${base}/${name}/index.html?perf=1&engineDebug${query}`);
  await page.waitForFunction(() => window.__mapPerf?.snapshot()?.marks?.firstRender, null, { timeout: 120000 });
  return { ctx, page, errors };
}
async function settle(page, timeout = 180000) {
  await page.click('#introExploreBtn');
  const t0 = Date.now();
  await sleep(1000);
  while (Date.now() - t0 < timeout) {
    if (!(await snap(page)).scheduled) return true;
    await sleep(500);
  }
  return false;
}
// canvas に重なる DOM（ボタンや詳細シート）は隠し、描画画素だけを撮る
const shoot = page => page.locator('#stage canvas').screenshot({
  style: '#mapArea > :not(#stage) { visibility: hidden !important; }', timeout: 120000,
});

if (section === 'same' || section === 'all') {
  const ref = process.env.BASE_REF || 'origin/main';
  site('same-base', { ref });
  site('same-new');
  site('same-std', { material: 'standard' });
  for (const [w, h, dpr] of VIEWPORTS) {
    const shots = {};
    for (const name of ['same-base', 'same-new', 'same-std']) {
      const { ctx, page, errors } = await open(name, w, h, dpr);
      const settled = await settle(page);
      shots[name] = await shoot(page);
      report(settled && errors.length === 0, `${w}x${h}@${dpr} ${name} 静止・エラーなし`, { settled, errors });
      await ctx.close();
    }
    report(shots['same-base'].equals(shots['same-new']) && shots['same-base'].equals(shots['same-std']),
      `${w}x${h}@${dpr} 指定なし・standard が ${ref} と画素一致`, {});
  }
}

if (section === 'color' || section === 'all') {
  for (const [map, groups] of Object.entries(palettes)) {
    const names = Object.keys(groups);
    // 固定座標の格子。自己ループ3本で次数6にしてハロー付きのハブにする（長さ0の線は見えない）
    const nodes = names.map((group, i) => ({
      id: `M${i}`, name: `M${i}`, group, note: '', year: null, conf: null,
      x: ((i % 4) - 1.5) * 16, y: (i < 4 ? 8 : -8), z: 0,
    }));
    const edges = nodes.flatMap(n => Array.from({ length: 3 }, () => ({
      ...fixtureData.edges[0], s: n.id, t: n.id,
    })));
    const colors = Object.entries(groups).map(([g, hex]) => `'${g}': 0x${hex.slice(1)}`).join(', ');
    const config = src => src.replace(/GROUP_COLORS = \{[\s\S]*?\};/, `GROUP_COLORS = { ${colors} };`);
    const mean = {};
    const seen = {};
    for (const preset of PRESETS) {
      site(`color-${map}-${preset}`, { data: { nodes, edges }, material: preset, config });
      const { ctx, page } = await open(`color-${map}-${preset}`, 1280, 720, 1);
      const settled = await settle(page);
      seen[preset] = { settled, ...await page.evaluate(() => window.__mapEngineDebug.materials()) };
      const spots = await page.evaluate(ids => {
        const r = document.querySelector('#stage canvas').getBoundingClientRect();
        return ids.map(id => {
          const s = window.__mapEngineDebug.nodeScreenRect(id);
          return { x: s.x - r.left, y: s.y - r.top, r: s.r };
        });
      }, nodes.map(n => n.id));
      const png = await shoot(page);
      fs.writeFileSync(path.join(OUT, `color-${map}-${preset}.png`), png);
      mean[preset] = await page.evaluate(async ({ src, spots }) => {
        const img = new Image();
        img.src = `data:image/png;base64,${src}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width; c.height = img.height;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        return spots.map(({ x, y, r }) => {
          const sum = [0, 0, 0];
          let n = 0;
          const R = r * 0.8;
          for (let j = Math.floor(y - R); j <= y + R; j++) {
            for (let i = Math.floor(x - R); i <= x + R; i++) {
              if (Math.hypot(i - x, j - y) > R) continue;
              const d = g.getImageData(i, j, 1, 1).data;
              sum[0] += d[0]; sum[1] += d[1]; sum[2] += d[2]; n++;
            }
          }
          return { hex: '#' + sum.map(v => Math.round(v / n).toString(16).padStart(2, '0')).join(''), pixels: n };
        });
      }, { src: png.toString('base64'), spots });
      await ctx.close();
    }
    const pairs = names.flatMap((_, i) => names.slice(i + 1).map((__, k) => [i, i + 1 + k]));
    const dist = preset => pairs.map(([i, j]) => ciede2000(hexToLab(mean[preset][i].hex), hexToLab(mean[preset][j].hex)));
    const before = dist('standard');
    for (const preset of PRESETS) {
      const after = dist(preset);
      const bad = after.filter((v, k) => v < (before[k] >= 10 ? 10 : before[k] * 0.9)).length;
      report(seen[preset].settled && seen[preset].preset === preset && bad === 0, `${map} ${preset} #11 の色差`, {
        minDeltaE: +Math.min(...after).toFixed(1), standardMin: +Math.min(...before).toFixed(1),
        worstPairRatio: +Math.min(...after.map((v, k) => v / before[k])).toFixed(3), pairs: pairs.length, bad,
        minPixels: Math.min(...mean[preset].map(m => m.pixels)),
      });
    }
  }
}

if (section === 'p95' || section === 'all') {
  for (const preset of PRESETS) site(`p95-${preset}`, { material: preset });
  for (const [w, h, dpr] of VIEWPORTS) {
    const res = Object.fromEntries(PRESETS.map(p => [p, []]));
    for (let run = 0; run < RUNS; run++) {
      for (const preset of PRESETS) {
        const { ctx, page, errors } = await open(`p95-${preset}`, w, h, dpr, '&quality=off');
        await page.click('#introExploreBtn');
        await page.evaluate(() => window.__mapEngineDebug.spin(0.6));
        await sleep(SETTLE * 1000);
        const a = await snap(page);
        await sleep(MEASURE * 1000);
        const b = await snap(page);
        const ms = b.quality.samples.filter(([t]) => t > a.t && t <= b.t).map(s => s[1]);
        if (errors.length) report(false, `${preset} ページエラー`, { errors });
        res[preset].push({ p95: p95(ms), n: ms.length });
        await ctx.close();
      }
    }
    const std = median(res.standard.map(r => r.p95));
    for (const preset of PRESETS) {
      const v = median(res[preset].map(r => r.p95));
      console.log(`p95 ${w}x${h}@${dpr} ${preset} ${v.toFixed(1)}ms 比 ${(v / std).toFixed(2)} 各回 ${
        JSON.stringify(res[preset].map(r => Math.round(r.p95)))} n=${JSON.stringify(res[preset].map(r => r.n))}`);
    }
  }
}

if (section === 'shot' || section === 'all') {
  for (const preset of PRESETS) {
    site(`shot-${preset}`, { material: preset });
    for (const [w, h, dpr] of VIEWPORTS) {
      const { ctx, page, errors } = await open(`shot-${preset}`, w, h, dpr);
      const settled = await settle(page);
      await page.screenshot({ path: path.join(OUT, `shot-${preset}-${w}x${h}@${dpr}.png`), timeout: 120000 });
      report(settled && errors.length === 0, `shot ${preset} ${w}x${h}@${dpr}`, { errors });
      await ctx.close();
    }
  }
  console.log('screenshots:', OUT);
}

await browser.close();
server.close();
fs.rmSync(root, { recursive: true, force: true });
process.exitCode = failed ? 1 : 0;
