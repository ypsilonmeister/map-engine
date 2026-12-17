// 光点フローの OFF/ON 計測。usage: [PLAYWRIGHT=<playwright の index.mjs>] node tools/perf/flow.mjs
// tools/perf/fixture の地図を data.json だけ fixture_flow/（500 ノード・600 辺）に差し替えて配信し、
// ?edgeFlow=off と既定（ON）を交互に開いて、N000 選択・一定回転中の rAF 間隔の p95 を比べる。
// 環境変数: RUNS（既定3）、VIEWPORTS、SETTLE・MEASURE（秒）、CHROME、SOFTWARE=0（実機 GPU）
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { p95 } from '../../quality_auto.js';

const { chromium } = await import(process.env.PLAYWRIGHT ? pathToFileURL(process.env.PLAYWRIGHT).href : 'playwright');
const RUNS = Number(process.env.RUNS || 3);
const SETTLE = Number(process.env.SETTLE || 5);
const MEASURE = Number(process.env.MEASURE || 20);
const VIEWPORTS = (process.env.VIEWPORTS || '360x800@1,360x800@2,1280x720@1,1280x720@2')
  .split(',').map(v => v.match(/(\d+)x(\d+)@(\d+)/).slice(1).map(Number));
const EXPECTED_COUNT = 72; // N000 の 24 辺の粒数の下限

const perfDir = path.dirname(fileURLToPath(import.meta.url));
const engine = path.resolve(perfDir, '../..');
const fx = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-fx-'));
fs.cpSync(path.join(perfDir, 'fixture'), fx, { recursive: true });
fs.copyFileSync(path.join(perfDir, 'fixture_flow/data.json'), path.join(fx, 'data.json'));
fs.mkdirSync(path.join(fx, 'engine'));
for (const f of fs.readdirSync(engine)) {
  if (/\.(js|css)$/.test(f)) fs.copyFileSync(path.join(engine, f), path.join(fx, 'engine', f));
}
const data = JSON.parse(fs.readFileSync(path.join(fx, 'data.json'), 'utf8'));
const hubDegree = data.edges.filter(e => e.s === 'N000' || e.t === 'N000').length;
const size = { nodes: data.nodes.length, edges: data.edges.length, hubDegree };
if (!(size.nodes >= 492 && size.edges >= 580 && hubDegree >= 24)) {
  console.log(`NG  固定入力の規模 ${JSON.stringify(size)}`);
  process.exit(1);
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
const base = `http://127.0.0.1:${server.address().port}/index.html?perf=1&engineDebug&quality=0`;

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

async function measure(w, h, dpr, on) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: h }, deviceScaleFactor: dpr, reducedMotion: 'no-preference',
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
  await page.goto(`${base}${on ? '' : '&edgeFlow=off'}`);
  await page.waitForFunction(() => window.__mapPerf?.snapshot()?.physicsFrozen, null, { timeout: 600000, polling: 500 });
  await page.evaluate(() => {
    window.__mapEngineDebug.select('N000');
    window.__mapEngineDebug.spin(0.3);
  });
  await sleep(SETTLE * 1000);
  const probe = () => page.evaluate(() => {
    const flow = window.__mapEngineDebug.edgeFlow();
    return {
      t: window.__mapPerf.snapshot().t, active: flow.active, count: flow.count,
      hub: flow.edges.every(e => e.s === 'N000' || e.t === 'N000'),
      epoch: window.__mapEngineDebug.epochPulse() !== null,
      guide: !document.getElementById('guidePanel').hidden,
      selected: document.querySelector('#detail').textContent.includes('N000'),
    };
  });
  const before = await probe();
  await sleep(MEASURE * 1000);
  const after = await probe();
  const snap = await page.evaluate(() => window.__mapPerf.snapshot());
  await ctx.close();
  const ms = snap.quality.samples.filter(([t]) => t > before.t && t <= after.t).map(s => s[1]);
  const valid = errors.length === 0 && ms.length > 0 && [before, after].every(p => !p.epoch && !p.guide && p.selected
    && (on ? p.active && p.hub && p.count >= EXPECTED_COUNT : !p.active && p.count === 0));
  return { p95: p95(ms), n: ms.length, count: [before.count, after.count], valid, errors };
}

console.log(`固定入力 ${JSON.stringify(size)}`);
for (const [w, h, dpr] of VIEWPORTS) {
  const name = `${w}x${h}@${dpr}`;
  const res = { off: [], on: [] };
  for (let run = 0; run < RUNS; run++) {
    for (const mode of ['off', 'on']) {
      const r = await measure(w, h, dpr, mode === 'on');
      console.error(name, mode, run, JSON.stringify(r));
      report(r.valid, `${name} ${mode} 計測の有効性`, { n: r.n, count: r.count, errors: r.errors });
      res[mode].push(r);
    }
  }
  const off = median(res.off.map(r => r.p95));
  const on = median(res.on.map(r => r.p95));
  report([...res.off, ...res.on].every(r => r.valid) && on / off <= 1.10, `${name} p95(ON)/p95(OFF) <= 1.10`, {
    off: res.off.map(r => +r.p95.toFixed(1)), on: res.on.map(r => +r.p95.toFixed(1)), ratio: +(on / off).toFixed(3),
  });
}

await browser.close();
server.close();
fs.rmSync(fx, { recursive: true, force: true });
process.exitCode = failed ? 1 : 0;
