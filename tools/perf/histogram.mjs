// 年代ヒストグラム（#8）の確認。usage: [PLAYWRIGHT=<playwright の index.mjs>] node tools/perf/histogram.mjs
// tools/perf/fixture を配信し、寸法・当たり判定・移動・非表示と復帰・ON/OFF の p95 を確かめる。
// 環境変数: SECTIONS=layout,move,hide,perf（timing は移動時間だけを測る）、VIEWPORTS、CHROME、SOFTWARE=0（SwiftShader を指定しない）
// QUALITY=0〜3 は描画品質の固定段階（既定 0。GPU の無い環境で移動時間を見るときに下げる）。
// 静止を待つ区間は、選択中に描画を続ける光点を ?edgeFlow=off で止める。
// MAP_DIR=<地図リポジトリのルート> を付けると、その地図でのスモークだけを行う。
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { p95 } from '../../quality_auto.js';
import { histBinCount } from '../../year_hist.js';

const { chromium } = await import(process.env.PLAYWRIGHT ? pathToFileURL(process.env.PLAYWRIGHT).href : 'playwright');
const SECTIONS = (process.env.SECTIONS || 'layout,move,hide,perf').split(',');
const VIEWPORTS = (process.env.VIEWPORTS || '360x800@1,360x800@2,1280x720@1,1280x720@2')
  .split(',').map(v => v.match(/(\d+)x(\d+)@(\d+)/).slice(1).map(Number));

const perfDir = path.dirname(fileURLToPath(import.meta.url));
const engine = path.resolve(perfDir, '../..');
const fx = fs.mkdtempSync(path.join(os.tmpdir(), 'hist-fx-'));
const mapDir = process.env.MAP_DIR;
fs.cpSync(mapDir || path.join(perfDir, 'fixture'), fx, {
  recursive: true, filter: src => !['engine', '.git'].includes(path.basename(src)),
});
fs.mkdirSync(path.join(fx, 'engine'));
for (const f of fs.readdirSync(engine)) {
  if (/\.(js|css)$/.test(f)) fs.copyFileSync(path.join(engine, f), path.join(fx, 'engine', f));
}
const data = JSON.parse(fs.readFileSync(path.join(fx, 'data.json'), 'utf8'));
const dated = data.nodes.filter(n => n.year != null).length;
const degree = new Map();
for (const e of data.edges) for (const id of [e.s, e.t]) degree.set(id, (degree.get(id) ?? 0) + 1);
const byDegree = [...degree].sort((a, b) => b[1] - a[1]).map(([id]) => id);

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const file = path.join(fx, path.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  fs.readFile(file, (err, body) => {
    res.writeHead(err ? 404 : 200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(err ? '' : body);
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const QUALITY = process.env.QUALITY || '0';
const base = `http://127.0.0.1:${server.address().port}/index.html?perf=1&engineDebug&quality=${QUALITY}`;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: process.env.SOFTWARE === '0' ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
let failed = 0, passed = 0;
const report = (ok, name, info = {}) => {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'OK ' : 'NG '} ${name} ${JSON.stringify(info)}`);
};
const errors = [];

async function open([w, h, dpr], { reduced = false, query = '&edgeFlow=off', explore = true, freeze = true } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: h }, deviceScaleFactor: dpr, hasTouch: true,
    reducedMotion: reduced ? 'reduce' : 'no-preference',
  });
  await ctx.route(/wikipedia\.org/, r => r.abort());
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(base + query);
  await page.waitForFunction(() => window.__mapEngineDebug && window.__mapPerf?.snapshot().marks.firstRender, null, { timeout: 120000 });
  if (explore) await page.click('#introExploreBtn');
  if (freeze) await still(page);
  return { ctx, page };
}
const still = page => page.waitForFunction(() => {
  const s = window.__mapPerf.snapshot();
  return s.physicsFrozen && !s.scheduled;
}, null, { timeout: 900000, polling: 300 });
const hist = page => page.evaluate(() => window.__mapEngineDebug.yearHist());
const stats = page => page.evaluate(() => window.__mapEngineDebug.stats());
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const filledBins = h => h.bins.map((b, i) => ({ ...b, i })).filter(b => b.count);
const binPoint = (h, i) => ({ x: h.rect.x + 8 + (i + 0.5) * h.binWidth, y: h.rect.y + h.rect.height / 2 });
const arrived = page => page.waitForFunction(() => window.__mapEngineDebug.yearHist().lastJump?.frameEnd != null, null, { timeout: 60000 });
const sameSet = (a, b) => a?.length === b.length && b.every(id => a.includes(id));
const setSlider = (page, v) => page.$eval('#timeSlider', (s, value) => {
  s.value = value;
  s.dispatchEvent(new Event('input'));
}, v);

// 押して、開始フレーム（エンジン側と rAF 側）・完了時間・重心を確かめる
async function press(page, name, i, how, { still: atRest = true } = {}) {
  const p = binPoint(await hist(page), i);
  await page.evaluate(() => {
    window.__probe = new Promise(resolve => window.addEventListener('pointerdown', () => {
      const seen = [];
      const tick = () => {
        seen.push(window.__mapEngineDebug.stats().camera);
        if (seen.length < 2) requestAnimationFrame(tick);
        else resolve(seen);
      };
      requestAnimationFrame(tick);
    }, { capture: true, once: true }));
  });
  if (how === 'tap') await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
  const seen = await page.evaluate(() => window.__probe);
  await arrived(page);
  const h = await hist(page);
  const j = h.lastJump;
  const info = {
    bin: j.bin, frames: j.frameMoved - j.frameDown, ms: Math.round(j.tEnd - j.tDown),
    error: +dist(j.targetAtEnd, j.centroidAtEnd).toExponential(1), framesToEnd: j.frameEnd - j.frameDown,
  };
  report(j.bin === i && j.frameMoved !== null && info.frames <= 1
    && seen.some(c => dist(c, j.camBefore) > 1e-6), `${name} 開始 1 フレーム以内`, info);
  report(info.ms <= 1000, `${name} 完了 1.0 秒以内`, info);
  let ok = info.error < 1e-3;
  if (atRest) {
    const c = await page.evaluate(ids => ids.map(id => window.__mapEngineDebug.nodeWorldPos(id))
      .reduce((s, p, _, a) => [s[0] + p.x / a.length, s[1] + p.y / a.length, s[2] + p.z / a.length], [0, 0, 0]),
    h.bins[i].ids);
    ok = ok && dist((await stats(page)).target, c) < 1e-3;
  }
  report(ok, `${name} 移動先は重心`, info);
  report(sameSet(h.lit, h.bins[i].ids), `${name} 強調はビンのノード`, { lit: h.lit?.length, count: h.bins[i].count });
  return h;
}

async function timing(vp) {
  const name = `${vp.join('x')} q${QUALITY}`;
  const { ctx, page } = await open(vp);
  const filled = filledBins(await hist(page));
  for (const how of ['tap', 'click']) {
    for (const i of [filled[0].i, filled[filled.length >> 1].i, filled.at(-1).i]) {
      await still(page);
      await press(page, `${name} ${how} bin${i}`, i, how);
    }
  }
  await ctx.close();
}

async function layout(vp) {
  const name = vp.join('x');
  const { ctx, page } = await open(vp);
  const h = await hist(page);
  report(h.visible && h.rect.height <= 48 && h.rect.height >= 44 && h.binWidth >= 4, `${name} 帯の寸法`,
    { height: h.rect.height, binWidth: +h.binWidth.toFixed(2), bins: h.binCount });
  report(h.bins.reduce((s, b) => s + b.count, 0) === dated, `${name} 合計 = 年を持つノード数`, { dated });
  const blocked = await page.evaluate(top => {
    const out = [];
    for (let x = 1; x < innerWidth; x += 4) {
      const el = document.elementFromPoint(x, top - 1);
      if (!(el?.tagName === 'CANVAS' && el.closest('#stage'))) out.push(x);
    }
    return out;
  }, h.rect.y);
  report(blocked.length === 0, `${name} 帯の上端 -1px は地図に届く`, { blocked: blocked.slice(0, 5) });

  // 帯のすぐ上にノードを置く（右ドラッグの平行移動）→ 上端 -1px のタップで選べる
  let tapped = null;
  for (const id of byDegree.slice(0, 12)) {
    for (let k = 0; k < 6; k++) {
      const s = await page.evaluate(i => window.__mapEngineDebug.nodeScreenPos(i), id);
      const dy = h.rect.y - 3 - s.y, dx = vp[0] / 2 - s.x;
      if (Math.abs(dy) < 1.5 && Math.abs(dx) < 20) break;
      const from = { x: 6, y: Math.round(h.rect.y / 2) };
      await page.mouse.move(from.x, from.y);
      await page.mouse.down({ button: 'right' });
      await page.mouse.move(from.x + dx, from.y + dy, { steps: 2 });
      await page.mouse.up({ button: 'right' });
      await still(page);
    }
    const s = await page.evaluate(i => window.__mapEngineDebug.nodeScreenPos(i), id);
    const gap = h.rect.y - s.y;
    if (!(gap >= 1 && gap <= 6 && s.x > 0 && s.x < vp[0])) continue;
    const before = JSON.stringify((await hist(page)).lastJump);
    await page.touchscreen.tap(s.x, h.rect.y - 1);
    await still(page);
    const after = await hist(page);
    if (after.selectedId !== id) {
      await page.evaluate(() => window.__mapEngineDebug.clearSelection());
      await still(page);
      continue;
    }
    tapped = { id, gap: +gap.toFixed(1), same: JSON.stringify(after.lastJump) === before };
    break;
  }
  report(Boolean(tapped?.same), `${name} 帯の上端 -1px のタップがノードに届く`, tapped ?? {});

  await page.evaluate(id => window.__mapEngineDebug.select(id), byDegree[0]);
  await page.waitForFunction(() => !document.querySelector('#detail .wiki-loading'), null, { timeout: 30000 });
  await still(page);
  const panel = () => page.$eval('#detail', d => ({
    bottom: d.getBoundingClientRect().bottom, scroll: d.scrollHeight, client: d.clientHeight,
    maxHeight: getComputedStyle(d).maxHeight,
  }));
  if (vp[0] > 720) {
    const d = await panel();
    const band = await hist(page);
    report(d.bottom <= band.rect.y - 12 + 0.5 && d.scroll > d.client, `${name} 詳細パネルは帯に重ならず内部でスクロール`, d);
    const covered = await page.evaluate(points => points.filter(([x, y]) => !document.elementFromPoint(x, y)?.closest('#yearHist')),
      filledBins(band).flatMap(b => {
        const p = binPoint(band, b.i);
        return p.x > vp[0] - 300 ? [[p.x, p.y], [p.x, band.rect.y + 2]] : [];
      }));
    report(covered.length === 0, `${name} 右側のビンは覆われない`, { covered: covered.slice(0, 3) });
    const last = filledBins(band).at(-1).i;
    const after = await press(page, `${name} 右端ビン`, last, 'tap');
    report(after.selectedId === null, `${name} 帯の操作で選択を解除`);
    await page.evaluate(id => window.__mapEngineDebug.select(id), byDegree[0]);
    await page.$eval('#playBtn', b => b.click());
    const hidden = await panel();
    report(hidden.maxHeight === 'calc(100% - 24px)', `${name} 帯が隠れるとパネルの高さは元に戻る`, hidden);
  } else {
    const d = await panel();
    report(Math.abs(parseFloat(d.maxHeight) - vp[1] * 0.44) < 1, `${name} シートの max-height は変えない`, d);
  }
  await ctx.close();
}

async function move(vp) {
  const name = vp.join('x');
  const { ctx, page } = await open(vp);
  let h = await hist(page);
  const filled = filledBins(h);
  const picks = [filled[0].i, filled[filled.length >> 1].i, filled.at(-1).i];
  for (const how of ['tap', 'click']) {
    for (const i of picks) {
      await still(page);
      await press(page, `${name} ${how} bin${i}`, i, how);
    }
  }

  // ドラッグ（左端 → 右端を約 1 秒）
  await still(page);
  const y = h.rect.y + 24;
  await page.mouse.move(h.rect.x + 1, y);
  await page.mouse.down();
  const seen = new Set();
  for (let k = 1; k <= 20; k++) {
    await page.mouse.move(h.rect.x + 1 + (h.rect.width - 2) * k / 20, y);
    seen.add((await hist(page)).lastJump.bin);
    await sleep(50);
  }
  await page.mouse.up();
  await arrived(page);
  h = await hist(page);
  report(seen.size > 3 && h.lastJump.bin === filled.at(-1).i && sameSet(h.lit, filled.at(-1).ids)
    && dist(h.lastJump.targetAtEnd, h.lastJump.centroidAtEnd) < 1e-3, `${name} ドラッグ`, { bins: seen.size, last: h.lastJump.bin });

  // キーボードと解除
  await page.focus('#yearHist');
  await page.keyboard.press('Home');
  const home = (await hist(page)).lastJump.bin;
  await page.keyboard.press('ArrowRight');
  const right = (await hist(page)).lastJump.bin;
  await page.keyboard.press('Escape');
  report(home === filled[0].i && right === filled[1].i && (await hist(page)).lit === null, `${name} キーボード`, { home, right });
  await page.keyboard.press('End');
  await page.click('#overviewBtn');
  report((await hist(page)).lit === null, `${name} 全体へ戻るで解除`);

  // 年スライダーを戻す
  await setSlider(page, filled[1].yearMax);
  await still(page);
  h = await press(page, `${name} 年の復元`, filled.at(-1).i, 'tap', { still: false });
  report(h.lastJump.restoredYear && h.currentYear === Number(await page.$eval('#timeSlider', s => s.max))
    && h.spawning === 0 && h.bins[filled.at(-1).i].ids.every(id => !h.hidden.includes(id)),
  `${name} スライダーが最大に戻り出現演出なし`, { year: h.currentYear, spawning: h.spawning });

  // 年の空白のためだけでは戻さない
  await still(page);
  const gap = filledBins(await hist(page)).find(b => b.yearHi > b.yearMax + 1 && b.i < filled.at(-1).i);
  if (gap) {
    await setSlider(page, gap.yearMax);
    await still(page);
    h = await press(page, `${name} 年の空白`, gap.i, 'click', { still: false });
    report(!h.lastJump.restoredYear && h.currentYear === gap.yearMax, `${name} 不要な復元をしない`, { year: h.currentYear });
    await setSlider(page, await page.$eval('#timeSlider', s => s.max));
  } else if (!mapDir) {
    report(false, `${name} 年の空白を持つビンが固定入力に無い`);
  }

  // 物理稼働中
  await still(page);
  await page.click('#overviewBtn');
  await still(page);
  for (const id of byDegree) {
    const s = await page.evaluate(i => window.__mapEngineDebug.nodeScreenPos(i), id);
    const free = await page.evaluate(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest('#stage')), [s.x, s.y]);
    if (!free) continue;
    await page.mouse.move(s.x, s.y);
    await page.mouse.down();
    await page.mouse.move(s.x + 40, s.y - 30, { steps: 4 });
    await page.mouse.up();
    break;
  }
  const running = await page.evaluate(() => !window.__mapPerf.snapshot().physicsFrozen);
  report(running, `${name} ドラッグで物理が起きている`);
  await press(page, `${name} 物理稼働中`, picks[1], 'tap', { still: false });
  await ctx.close();

  // 起動直後の収束中でも全景へ引き戻されない
  const early = await open(vp, { freeze: false });
  const mode = (await stats(early.page)).cameraMode;
  report(mode === 'auto-provisional', `${name} 収束中の前提`, { mode });
  const band = await hist(early.page);
  const p = binPoint(band, filledBins(band)[0].i);
  await early.page.touchscreen.tap(p.x, p.y);
  await arrived(early.page);
  const end = (await hist(early.page)).lastJump;
  await sleep(2000);
  await still(early.page);
  await early.page.setViewportSize({ width: vp[0] - 20, height: vp[1] - 40 });
  await sleep(1000);
  const s = await stats(early.page);
  const auto = await early.page.evaluate(() => window.__mapPerf.snapshot().autoRotate);
  report(dist(end.targetAtEnd, end.centroidAtEnd) < 1e-3 && dist(s.target, end.targetAtEnd) < 1e-6
    && s.cameraMode === 'manual' && !auto, `${name} 凍結とリサイズの後も注視点は不変`, { mode: s.cameraMode, auto });
  await early.ctx.close();

  const calm = await open(vp, { reduced: true });
  const cb = await hist(calm.page);
  const cp = binPoint(cb, filledBins(cb).at(-1).i);
  await calm.page.touchscreen.tap(cp.x, cp.y);
  await arrived(calm.page);
  const j = (await hist(calm.page)).lastJump;
  report(j.reduced && j.frameMoved === j.frameEnd && j.frameEnd <= j.frameDown + 1
    && dist(j.targetAtEnd, j.centroidAtEnd) < 1e-3, `${name} 動きを減らす設定は即時`, { frames: j.frameEnd - j.frameDown });
  await calm.ctx.close();
}

// 終了操作の後、最初の rAF から帯が出ていることを見る
const watch = page => page.evaluate(() => {
  window.__late = 0;
  window.__watch = true;
  const tick = () => {
    const ended = document.querySelector('#playBtn .play-icon').textContent === '▶'
      && !document.getElementById('epochDialog').open;
    const el = document.getElementById('yearHist');
    if (ended && (el.hidden || el.inert)) window.__late++;
    if (window.__watch) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
async function restored(page, name) {
  await sleep(300);
  const late = await page.evaluate(() => { window.__watch = false; return window.__late; });
  const h = await hist(page);
  report(h.visible && !h.inert && late === 0, name, { late });
}

// 固定入力のストーリーは照合に通らないので、ガイド中の非表示は本番地図のスモークで見る
async function smokeGuide(page, name) {
  if (await page.$eval('#guideBtn', b => b.disabled)) return report(false, `${name} ガイドを開始できない`);
  await page.click('#guideBtn');
  const during = await hist(page);
  await page.click('#guideExit');
  report(!during.visible && during.inert && (await hist(page)).visible, `${name} ガイド中は非表示・終了で復帰`);
}

async function hide(vp) {
  const name = vp.join('x');
  const { ctx, page } = await open(vp);
  const max = Number(await page.$eval('#timeSlider', s => s.max));
  const band = await hist(page);
  const play = () => page.$eval('#playBtn', b => b.click());
  const epochsOff = off => page.$eval('#epochOffChk', (c, v) => { c.checked = v; }, off);
  const goneAt = async label => {
    const h = await hist(page);
    const before = JSON.stringify(h.lastJump);
    const under = await page.evaluate(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest('#yearHist')),
      [vp[0] / 2, band.rect.y + 24]);
    report(!h.visible && h.inert && !under && JSON.stringify((await hist(page)).lastJump) === before, label);
  };

  await epochsOff(true);
  await setSlider(page, Number(await page.$eval('#timeSlider', s => s.min)));
  await watch(page);
  await play();
  await goneAt(`${name} 再生中は非表示・入力無効`);
  await page.touchscreen.tap(vp[0] / 2, band.rect.y + 24);
  report((await hist(page)).lastJump === null, `${name} 再生中のタップは帯に届かない`);
  await page.waitForFunction(() => document.querySelector('#playBtn .play-icon').textContent === '▶', null, { timeout: 120000 });
  await restored(page, `${name} 最後まで再生して復帰`);

  await setSlider(page, Number(await page.$eval('#timeSlider', s => s.min)));
  await watch(page);
  await play();
  await goneAt(`${name} 再生中（⏸ の経路）`);
  await play();
  await restored(page, `${name} ⏸ で復帰`);

  await epochsOff(false);
  await setSlider(page, max);
  await play();
  await page.waitForFunction(() => document.getElementById('epochDialog').open, null, { timeout: 120000 });
  await goneAt(`${name} エポック表示中は非表示`);
  await play();
  await goneAt(`${name} 停止してもダイアログが開いていれば非表示`);
  await watch(page);
  // close イベントが次のカードを開くので、少し待ってから開閉を見る
  for (let k = 0; k < 40 && await page.$eval('#epochDialog', d => d.open); k++) {
    await page.click('#epochAction');
    await sleep(300);
  }
  await restored(page, `${name} つづける → キュー空で復帰`);

  // 非表示中のリサイズ
  for (const [w, h] of [[360, 800], [1280, 720]]) {
    await epochsOff(true);
    await setSlider(page, Number(await page.$eval('#timeSlider', s => s.min)));
    await play();
    await page.setViewportSize({ width: w, height: h });
    await sleep(500);
    await play();
    const after = await hist(page);
    const years = new Set(data.nodes.map(n => n.year).filter(y => y != null)).size;
    report(after.binCount === histBinCount(w - 16, years) && Math.abs(after.binWidth - (w - 16) / after.binCount) < 1e-6,
      `${name} 非表示中に ${w} 幅へ変えてもビンが作り直される`, { bins: after.binCount });
  }
  await ctx.close();

  const fresh = await open(vp, { explore: false, freeze: false });
  report(!(await hist(fresh.page)).visible, `${name} 導入表示中は非表示`);
  await fresh.ctx.close();
}

async function measure(vp, on) {
  // 性能は既定の構成（光点あり）で比べる
  const { ctx, page } = await open(vp, { query: on ? '' : '&yearHist=off' });
  const idle = () => page.evaluate(() => window.__mapPerf.snapshot().counters.render);
  const r0 = await idle();
  await sleep(3000);
  const idleRenders = (await idle()) - r0;
  const from = await page.evaluate(() => window.__mapPerf.snapshot().t);
  await page.evaluate(() => window.__mapEngineDebug.spin(0.3));
  await sleep(4000);
  await page.evaluate(id => window.__mapEngineDebug.select(id), byDegree[0]);
  await sleep(2000);
  await page.evaluate(() => window.__mapEngineDebug.clearSelection());
  const y = vp[1] - 24;
  await page.mouse.move(10, y);
  await page.mouse.down();
  for (let k = 1; k <= 20; k++) {
    await page.mouse.move(10 + (vp[0] - 20) * k / 20, y);
    await sleep(50);
  }
  await page.mouse.up();
  await sleep(4000);
  const snap = await page.evaluate(() => window.__mapPerf.snapshot());
  await ctx.close();
  const ms = snap.quality.samples.filter(([t]) => t > from).map(s => s[1]);
  return { p95: p95(ms), n: ms.length, idleRenders };
}
async function perf(vp) {
  const name = vp.join('x');
  const res = { off: [], on: [] };
  for (let run = 0; run < 3; run++) {
    for (const mode of ['off', 'on']) {
      const r = await measure(vp, mode === 'on');
      console.error(name, mode, run, JSON.stringify(r)); // 1回が長いので途中経過を出す
      res[mode].push(r);
    }
  }
  const median = a => [...a].sort((x, y) => x - y)[a.length >> 1];
  const off = median(res.off.map(r => r.p95)), on = median(res.on.map(r => r.p95));
  report(on / off <= 1.10 && res.on.every(r => r.n > 0 && r.idleRenders === 0), `${name} p95(ON)/p95(OFF) <= 1.10・静止中は描画なし`, {
    off: res.off.map(r => +r.p95.toFixed(1)), on: res.on.map(r => +r.p95.toFixed(1)), ratio: +(on / off).toFixed(3),
    idle: res.on.map(r => r.idleRenders),
  });
}

async function smoke(vp) {
  const name = `${path.basename(path.resolve(mapDir))} ${vp.join('x')}`;
  const { ctx, page } = await open(vp);
  const h = await hist(page);
  report(h.visible && h.bins.reduce((s, b) => s + b.count, 0) === dated, `${name} 帯が出て合計一致`, { dated, bins: h.binCount });
  const filled = filledBins(h);
  await press(page, name, filled[filled.length >> 1].i, 'tap');
  await smokeGuide(page, name);
  await ctx.close();
}

for (const vp of VIEWPORTS) {
  if (mapDir) await smoke(vp);
  else for (const [key, run] of Object.entries({ layout, move, hide, perf, timing })) {
    if (!SECTIONS.includes(key)) continue;
    try {
      await run(vp);
    } catch (err) {
      report(false, `${vp.join('x')} ${key} が中断`, { error: String(err).slice(0, 400) });
    }
  }
}
report(errors.length === 0, 'ページエラーなし', { errors: errors.slice(0, 5) });
console.log(`passed ${passed} / failed ${failed}`);
await browser.close();
server.close();
fs.rmSync(fx, { recursive: true, force: true });
process.exitCode = failed ? 1 : 0;
