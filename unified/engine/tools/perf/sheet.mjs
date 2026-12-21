// ボトムシート詳細の検証。usage: [PLAYWRIGHT=<playwright の index.mjs>] node tools/perf/sheet.mjs
// tools/perf/fixture の合成地図と作業ツリーのエンジンを一時ディレクトリに組んで配信する。
// 環境変数: CHROME、OUT_DIR（既定 out）、BASE_ENGINE（比較元エンジンの場所。PC 幅の比較に使う）、SOFTWARE=0（実機 GPU）
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT ? pathToFileURL(process.env.PLAYWRIGHT).href : 'playwright');
const perfDir = path.dirname(fileURLToPath(import.meta.url));
const OUT = process.env.OUT_DIR || 'out';
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

async function serve(engine) {
  const fx = fs.mkdtempSync(path.join(os.tmpdir(), 'sheet-fx-'));
  fs.cpSync(path.join(perfDir, 'fixture'), fx, { recursive: true });
  fs.mkdirSync(path.join(fx, 'engine'));
  for (const f of fs.readdirSync(engine)) {
    if (/\.(js|css)$/.test(f)) fs.copyFileSync(path.join(engine, f), path.join(fx, 'engine', f));
  }
  // fixture の stories.js は地図のデータと合わずガイドが無効になるので、実在する辺1本の話に差し替える
  const map = JSON.parse(fs.readFileSync(path.join(fx, 'data.json')));
  const edge = map.edges.find(e => map.edges.filter(o => (o.s === e.s && o.t === e.t) || (o.s === e.t && o.t === e.s)).length === 1);
  const story = { id: 'S1', title: '検証', nodeIds: [edge.s, edge.t], edgeTypes: [edge.type], text: ['一つ目。', '二つ目。'], focus: [[0, 1]] };
  fs.writeFileSync(path.join(fx, 'stories.js'), `export { findEdgesBetween, validateStories } from './engine/stories_lib.js';
export const STORIES = ${JSON.stringify([story])};
`);
  const server = http.createServer((req, res) => {
    const file = path.join(fx, path.normalize(new URL(req.url, 'http://x').pathname));
    fs.readFile(file, (err, body) => {
      res.writeHead(err ? 404 : 200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
      res.end(err ? '' : body);
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${server.address().port}/index.html?perf=1&engineDebug&quality=0`;
}
const url = await serve(path.resolve(perfDir, '../..'));
const data = JSON.parse(fs.readFileSync(path.join(perfDir, 'fixture/data.json')));
const ids = data.nodes.map(n => n.id);

const sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = false;
const report = (ok, name, info = {}) => {
  if (!ok) failed = true;
  console.log(`${ok ? 'OK ' : 'NG '} ${name} ${JSON.stringify(info)}`);
};
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: process.env.SOFTWARE === '0' ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

async function open(width, height, dpr, { reduced = true, target = url } = {}) {
  const ctx = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: dpr, hasTouch: width <= 720,
    reducedMotion: reduced ? 'reduce' : 'no-preference',
  });
  await ctx.addInitScript(() => { // 種固定の Math.random
    let a = 17;
    Math.random = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  });
  await ctx.route('**/*wikipedia.org/**', route => route.abort());
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(target);
  await page.waitForFunction(() => window.__mapPerf?.snapshot()?.marks?.firstRender, null, { timeout: 120000 });
  await page.click('#introExploreBtn');
  return { ctx, page, errors };
}
const frames = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
async function settle(page) {
  await frames(page);
  await page.waitForFunction(() => {
    const s = window.__mapPerf.snapshot();
    return s.physicsFrozen && !s.scheduled;
  }, null, { timeout: 600000, polling: 300 });
  await sleep(400); // シートの CSS 遷移
}
const view = page => page.evaluate(() => window.__mapEngineDebug.viewOffset());
const geom = (page, id) => page.evaluate(i => {
  const d = document.getElementById('detail');
  return {
    rect: window.__mapEngineDebug.nodeScreenRect(i),
    sheetTop: window.__mapEngineDebug.sheetTop(),
    domTop: d.getBoundingClientRect().top,
    height: d.getBoundingClientRect().height,
    stage: d.dataset.sheet,
    open: d.classList.contains('open'),
    ovBottom: document.getElementById('overviewBtn').getBoundingClientRect().bottom,
  };
}, id);
async function checkVisible(page, id, name) {
  const g = await geom(page, id);
  report(g.rect.y + g.rect.r < g.domTop && g.rect.y - g.rect.r > g.ovBottom, `${name}: 球がシートより上`, {
    stage: g.stage, y: Math.round(g.rect.y), r: Math.round(g.rect.r), top: Math.round(g.domTop),
  });
  report(Math.abs(g.sheetTop - g.domTop) <= 1, `${name}: 計算上の上端が実測と一致`, { calc: g.sheetTop, dom: g.domTop });
  return g;
}
// 画面上で実際にタップできる球（その点の最前面がキャンバス）を、希望の高さに近い順に選ぶ
async function tapNode(page, wantY, list = ids) {
  const found = await page.evaluate(([list, wy]) => list
    .map(id => ({ id, ...window.__mapEngineDebug.nodeScreenPos(id) })) // 比較元にもある API
    .filter(p => p.x > 20 && p.x < innerWidth - 20 && document.elementFromPoint(p.x, p.y)?.tagName === 'CANVAS')
    .sort((a, b) => Math.abs(a.y - wy) - Math.abs(b.y - wy)).slice(0, 20), [list, wantY]);
  for (const p of found) {
    await page.mouse.click(p.x, p.y);
    const name = data.nodes.find(n => n.id === p.id).name;
    const title = await page.evaluate(() => document.querySelector('#detail.open h2')?.textContent);
    if (title === name) return p;
    if (title) await page.click('#detailClose');
    await settle(page);
  }
  throw new Error('タップできる球がない');
}
const closeSheet = async page => { await page.click('#detailClose'); await settle(page); };
async function swipe(page, selector, dy) {
  const b = await page.locator(selector).boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 4; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + dy * i / 4 }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
const stageOf = page => page.evaluate(() => {
  const d = document.getElementById('detail');
  return d.classList.contains('open') ? d.dataset.sheet : 'closed';
});

async function mobile(dpr, reduced) {
  const tag = `360x800@${dpr}${reduced ? ' reduced' : ''}`;
  const { ctx, page, errors } = await open(360, 800, dpr, { reduced });
  await settle(page);
  for (const [label, wantY] of [['下端', 740], ['中央', 500], ['上寄り', 300]]) {
    const p = await tapNode(page, wantY);
    const early = (await view(page)).target;
    await settle(page);
    const late = (await view(page)).target;
    report(Math.abs(early - late) < 1, `${tag} ${label}: 開く遷移中の目標が遷移後と同じ`, { tapY: Math.round(p.y), early, late });
    for (const stage of ['peek', 'normal', 'full']) {
      if (stage !== 'peek') { await page.click('.sheet-handle'); await settle(page); }
      const g = await checkVisible(page, p.id, `${tag} ${label} ${stage}`);
      report(g.stage === stage, `${tag} ${label}: 段階 ${stage}`, { stage: g.stage });
      if (stage === 'peek') {
        const h2 = await page.evaluate(() => {
          const h = document.querySelector('#detail h2');
          return { lines: h.getClientRects().length, h: h.scrollHeight };
        });
        report(h2.lines === 1 && h2.h <= 45 && g.height <= 64, `${tag} ${label}: 縮小段は1行`, { ...h2, sheet: g.height });
      }
      if (stage === 'full') {
        report(g.domTop - g.ovBottom >= 111, `${tag} ${label}: 全文段の上の帯`, { band: g.domTop - g.ovBottom });
        await page.evaluate(() => { document.getElementById('detail').scrollTop = 9999; });
        const bar = await page.evaluate(() => document.getElementById('detailClose').getBoundingClientRect().top);
        report(bar >= g.domTop - 1 && bar < g.domTop + 20, `${tag} ${label}: スクロール後も × が見える`, { bar });
        await page.evaluate(() => { document.getElementById('detail').scrollTop = 0; });
      }
      if (label === '下端') await page.screenshot({ path: `${OUT}/sheet-360-${stage}@${dpr}${reduced ? '-reduced' : ''}.png` });
    }
    await closeSheet(page);
    const v = await view(page);
    report(await stageOf(page) === 'closed' && v.cur.y === 0, `${tag} ${label}: × 1回で閉じてオフセット 0`, { offset: v.cur.y });
  }
  // タップ・スワイプ
  await tapNode(page, 700);
  await settle(page);
  for (const [selector, dy, want] of [['#detail h2', -60, 'normal'], ['.sheet-handle', -60, 'full'],
    ['.sheet-handle', 60, 'normal'], ['.sheet-handle', 60, 'peek'], ['.sheet-handle', -60, 'normal'],
    ['.sheet-handle', 60, 'peek'], ['.sheet-handle', 60, 'closed']]) {
    await swipe(page, selector, dy);
    await settle(page);
    const got = await stageOf(page);
    report(got === want, `${tag} ${selector} を ${dy < 0 ? '上' : '下'}へスワイプ`, { got, want });
  }
  await tapNode(page, 700);
  await settle(page);
  await page.tap('#detail h2');
  report(await stageOf(page) === 'normal', `${tag} 名前のタップで通常段`);
  await page.focus('.sheet-handle');
  await page.keyboard.press('Enter');
  report(await stageOf(page) === 'full', `${tag} キーボードでハンドル操作`);
  report(errors.length === 0, `${tag} ページ例外なし`, { errors });
  await ctx.close();
}

async function moving() {
  // 凍結前の選択（通常の動き）
  const { ctx, page, errors } = await open(360, 800, 1, { reduced: false });
  await frames(page);
  const before = await page.evaluate(() => window.__mapPerf.snapshot().physicsFrozen);
  await page.evaluate(() => {
    window.__ys = [];
    const rec = () => { window.__ys.push(window.__mapEngineDebug.viewOffset().cur.y); requestAnimationFrame(rec); };
    requestAnimationFrame(rec);
  });
  const p = await tapNode(page, 740);
  await page.click('.sheet-handle');
  report(before === false, '凍結前に選択', { frozenBeforeTap: before });
  await page.evaluate(() => new Promise(r => {
    const wait = () => (window.__mapPerf.snapshot().physicsFrozen ? r() : setTimeout(wait, 300));
    wait();
  }));
  await sleep(3000);
  const ys = await page.evaluate(() => window.__ys);
  const steps = ys.slice(1).map((y, i) => Math.abs(y - ys[i]));
  // 0 へ戻ってから跳び直す動きがないこと（40px を超える変化は低 fps の追従でも起きるので件数を出す）
  const firstNonZero = ys.findIndex(y => y !== 0);
  const droppedToZero = firstNonZero >= 0 && ys.slice(firstNonZero).includes(0);
  report(!droppedToZero, '凍結までオフセットが 0 へ落ちない', {
    frames: ys.length, offsetFrames: ys.filter(y => y !== 0).length, maxStep: Math.round(Math.max(...steps)), over40: steps.filter(s => s > 40).length,
  });
  await checkVisible(page, p.id, '凍結前に選択 normal');
  // 年代スライダー
  await page.evaluate(() => {
    const s = document.getElementById('timeSlider');
    for (const v of [s.max - 100, s.max]) { s.value = v; s.dispatchEvent(new Event('input', { bubbles: true })); }
  });
  await sleep(1000);
  await settle(page);
  await checkVisible(page, p.id, '年代スライダー後');
  report(errors.length === 0, '凍結前の選択: ページ例外なし', { errors });
  await ctx.close();
}

async function reducedOverviewAndDrag() {
  const { ctx, page, errors } = await open(360, 800, 1);
  await settle(page);
  const p = await tapNode(page, 740);
  await settle(page);
  await page.click('.sheet-handle');
  await settle(page);
  // シート表示中のドラッグ
  const oy = (await view(page)).cur.y;
  const other = await page.evaluate(([list, skip]) => list.filter(id => id !== skip)
    .map(id => ({ id, ...window.__mapEngineDebug.nodeScreenRect(id) }))
    .find(n => n.x > 60 && n.x < 300 && n.y > 180 && n.y < window.__mapEngineDebug.sheetTop() - 80
      && document.elementFromPoint(n.x, n.y)?.tagName === 'CANVAS'), [ids, p.id]);
  await page.mouse.move(other.x, other.y);
  await page.mouse.down();
  await page.mouse.move(other.x + 30, other.y, { steps: 6 });
  await page.mouse.move(other.x + 30, other.y, { steps: 10 }); // ノードは1回の move で 55% 寄る
  await frames(page);
  const drag = await page.evaluate(() => window.__mapEngineDebug.dragState());
  const held = await page.evaluate(i => window.__mapEngineDebug.nodeScreenRect(i), drag.dragId ?? other.id);
  const oyDrag = (await view(page)).cur.y;
  report(oy !== 0 && Math.abs(oyDrag - oy) < 0.5, 'ドラッグ確定でオフセットを保つ', { before: oy, after: oyDrag });
  report(drag.moved && Math.hypot(held.x - other.x - 30, held.y - other.y) <= 3, 'ドラッグ中の球が指の下', {
    dx: held.x - other.x - 30, dy: held.y - other.y,
  });
  await page.mouse.up();
  await settle(page);
  // reduced の即時移動
  await page.click('#overviewBtn');
  await settle(page);
  const v = await view(page);
  report(v.cur.y === v.target && !v.manual, '全体へ戻る: オフセットが目標と一致', v);
  await checkVisible(page, p.id, '全体へ戻る');
  // ガイドの開始と終了
  await page.click('#guideBtn');
  await settle(page);
  report((await view(page)).current === 0, 'ガイド開始でシートのオフセット 0');
  await page.click('#guideExit');
  await settle(page);
  await checkVisible(page, p.id, 'ガイド終了後');
  // 静止と PC 幅への切替
  const a = await page.evaluate(() => window.__mapPerf.snapshot());
  await sleep(3000);
  const b = await page.evaluate(() => window.__mapPerf.snapshot());
  report(a.counters.render === b.counters.render && !b.scheduled, 'シート表示中も静止時は描画しない');
  await page.setViewportSize({ width: 1280, height: 720 });
  await settle(page);
  report((await view(page)).cur.y === 0, 'PC 幅へ切り替えるとオフセット 0');
  report(errors.length === 0, 'ドラッグ等: ページ例外なし', { errors });
  await ctx.close();
}

async function desktop(dpr) {
  const tag = `1280x720@${dpr}`;
  const capture = async (target, list) => {
    const { ctx, page, errors } = await open(1280, 720, dpr, { target });
    await settle(page);
    const picked = await tapNode(page, 500, list);
    await page.mouse.move(0, 0);
    await settle(page);
    const out = await page.evaluate(() => {
      const d = document.getElementById('detail');
      const s = getComputedStyle(d);
      const c = getComputedStyle(document.getElementById('detailClose'));
      return {
        rect: d.getBoundingClientRect().toJSON(),
        style: [s.position, s.right, s.top, s.width, s.maxHeight, s.paddingTop, s.display, c.float, c.marginTop],
        scrollHeight: d.scrollHeight,
      };
    });
    out.offset = await page.evaluate(() => window.__mapEngineDebug.viewOffset?.().cur ?? null);
    out.shot = await page.locator('#detail').screenshot({ path: `${OUT}/sheet-1280@${dpr}${target === url ? '' : '-base'}.png` });
    await ctx.close();
    return { ...out, id: picked.id, errors };
  };
  const now = await capture(url);
  report(now.offset.x === 0 && now.offset.y === 0 && now.errors.length === 0, `${tag} オフセットなし`, now.offset);
  if (!baseUrl) return;
  const base = await capture(baseUrl, [now.id]);
  const same = k => JSON.stringify(now[k]) === JSON.stringify(base[k]);
  report(same('rect') && same('style') && same('scrollHeight'), `${tag} 配置と style が比較元と一致`, { now: now.rect, base: base.rect });
  report(now.shot.equals(base.shot), `${tag} パネルの画像が比較元と一致`, { node: now.id });
}
const baseUrl = process.env.BASE_ENGINE ? await serve(path.resolve(process.env.BASE_ENGINE)) : null;

const want = (process.env.SECTIONS || 'mobile,moving,other,desktop').split(',');
if (want.includes('mobile')) for (const dpr of [1, 2]) await mobile(dpr, true);
if (want.includes('mobile')) await mobile(1, false);
if (want.includes('moving')) await moving();
if (want.includes('other')) await reducedOverviewAndDrag();
if (want.includes('desktop')) for (const dpr of [1, 2]) await desktop(dpr);
await browser.close();
process.exit(failed ? 1 : 0);
