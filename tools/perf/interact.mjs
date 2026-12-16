// 操作シナリオ（変更版のみ）。usage: MAP_BASE_URL=http://localhost:8000 MAP_ROOT=<配信ルート> [SECTIONS=display,drag,...] node interact.mjs <map>
// 変更版で、凍結後の各操作が物理・描画を正しく再開し、再び静止するかを確かめる。
import { chromium } from 'playwright';
import fs from 'node:fs';
const [map, flag = ''] = process.argv.slice(2);
const SECTIONS = (process.env.SECTIONS || 'display,drag,time,play,guide,runtime,reduced,f4').split(',');
const want = s => SECTIONS.includes(s);
const EXE = process.env.CHROME || undefined;
const base = `${process.env.MAP_BASE_URL || 'http://localhost:8000'}/new/${map}`;
const url = `${base}/index.html?perf=1&engineDebug`;
const data = JSON.parse(fs.readFileSync(`${process.env.MAP_ROOT || '.'}/new/${map}/data.json`));
const deg = new Map();
for (const e of data.edges) { deg.set(e.s, (deg.get(e.s) ?? 0) + 1); deg.set(e.t, (deg.get(e.t) ?? 0) + 1); }
const byDeg = [...deg.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const log = (name, ok, info = {}) => { results.push({ name, ok, ...info }); console.error(`${ok ? 'OK ' : 'NG '} ${name} ${JSON.stringify(info)}`); };
const diff = (a, b) => {
  const out = {};
  for (const k of new Set([...Object.keys(a.counters), ...Object.keys(b.counters)])) {
    const d = (b.counters[k] ?? 0) - (a.counters[k] ?? 0);
    if (d) out[k] = Math.round(d);
  }
  return out;
};
const snap = page => page.evaluate(() => window.__mapPerf.snapshot());
async function waitFrozen(page, timeout = 900000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await snap(page);
    if (s.physicsFrozen && !s.scheduled && !s.autoRotate) return Date.now() - t0;
    await sleep(500);
  }
  return null;
}
async function idleCheck(page, name, ms = 10000) {
  const a = await snap(page);
  await sleep(ms);
  const b = await snap(page);
  const d = diff(a, b);
  log(`${name}: 静止 ${ms / 1000}s の差分ゼロ・予約なし`, Object.keys(d).length === 0 && !b.scheduled, { diff: d });
}
async function act(page, name, fn, { expectPhysics, settleMs = 1500 }) {
  const a = await snap(page);
  await fn();
  await sleep(settleMs);
  const b = await snap(page);
  const d = diff(a, b);
  const physOk = expectPhysics ? (d.stepPhysics ?? 0) > 0 : !d.stepPhysics;
  log(`${name}: ${expectPhysics ? '物理再開' : '物理は停止のまま'}・描画あり`, physOk && (d.render ?? 0) > 0, { diff: d });
  const tf = await waitFrozen(page);
  log(`${name}: 再静止`, tf !== null, { waitMs: tf });
  return d;
}
async function visibleNode(page, skip = []) {
  for (const id of byDeg) {
    if (skip.includes(id)) continue;
    const s = await page.evaluate(i => window.__mapEngineDebug.nodeScreenPos(i), id);
    if (!(s && s.x > 300 && s.x < 1000 && s.y > 150 && s.y < 650)) continue;
    // UI の下に隠れていない（その点の最前面がキャンバス）ことを確かめる
    const onCanvas = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName === 'CANVAS', [s.x, s.y]);
    if (onCanvas) return { id, ...s };
  }
  return null;
}

const browser = await chromium.launch({
  executablePath: EXE,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const errors = [];
async function newPage(reduced) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()); });
  page.on('dialog', d => d.dismiss());
  return { ctx, page };
}

if (['display','drag','time','play','guide','runtime'].some(want)) {
  const { ctx, page } = await newPage(false);
  await page.goto(url);
  await page.waitForFunction(() => window.__mapPerf, null, { timeout: 60000 });
  const tf = await waitFrozen(page);
  log('初回収束', tf !== null, { waitMs: tf });
  await page.screenshot({ path: `${process.env.OUT_DIR || '.'}/${map}-new-frozen.png` });
  await idleCheck(page, '初回');

  if (want('display')) {
  // 導入を閉じる（表示のみ）
  await act(page, '導入を閉じる', async () => { await page.click('#introExploreBtn'); }, { expectPhysics: false });
  // 表示のみの操作（物理は起こさない）
  const stage = await page.locator('#stage').boundingBox();
  const ex = stage.x + 40, ey = stage.y + stage.height - 60;
  await act(page, 'カメラ回転（空白ドラッグ）', async () => {
    await page.mouse.move(ex, ey); await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(ex + i * 15, ey - i * 4);
    await page.mouse.up();
  }, { expectPhysics: false });
  await act(page, '拡大縮小（ホイール）', async () => {
    await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
    await page.mouse.wheel(0, -200);
  }, { expectPhysics: false });
  let node = await visibleNode(page);
  await act(page, 'ホバー', async () => { await page.mouse.move(node.x, node.y, { steps: 3 }); }, { expectPhysics: false });
  await act(page, 'ホバー離脱', async () => { await page.mouse.move(ex, ey, { steps: 3 }); }, { expectPhysics: false });
  await act(page, '検索', async () => { await page.fill('#searchBox', 'a'); }, { expectPhysics: false });
  await act(page, '検索解除', async () => { await page.fill('#searchBox', ''); }, { expectPhysics: false });
  node = await visibleNode(page);
  await act(page, 'ノード選択（クリック）', async () => { await page.mouse.click(node.x, node.y); }, { expectPhysics: false });
  const detailOpen = await page.evaluate(() => document.getElementById('detail').classList.contains('open'));
  log('選択で詳細が開く', detailOpen);
  await act(page, '選択解除（空白クリック）', async () => { await page.mouse.click(ex, ey); }, { expectPhysics: false });
  const types = await page.$$eval('#typeSel option', os => os.map(o => o.value));
  await act(page, '種別絞り込み', async () => { await page.selectOption('#typeSel', types[1]); }, { expectPhysics: false });
  await act(page, '種別解除', async () => { await page.selectOption('#typeSel', types[0]); }, { expectPhysics: false });
  await act(page, '言語切替（英）', async () => { await page.click('#langBtn'); }, { expectPhysics: false });
  await act(page, '言語切替（日）', async () => { await page.click('#langBtn'); }, { expectPhysics: false });
  await idleCheck(page, '表示のみの操作の後');
  } else { await page.click('#introExploreBtn'); }
  const stage2 = await page.locator('#stage').boundingBox();
  const ex2 = stage2.x + 40, ey2 = stage2.y + stage2.height - 60;
  let node;

  if (want('drag')) {
  const ex = ex2, ey = ey2;
  // ドラッグ
  node = await visibleNode(page);
  const before = await page.evaluate(i => (p => p && [p.x, p.y, p.z])(window.__mapEngineDebug.nodeWorldPos(i)), node.id);
  let midDrag = null;
  await act(page, 'ノードドラッグ', async () => {
    await page.mouse.move(node.x, node.y); await page.mouse.down();
    for (let i = 1; i <= 10; i++) { await page.mouse.move(node.x + i * 8, node.y + i * 3); await sleep(30); }
    midDrag = await page.evaluate(i => (p => p && [p.x, p.y, p.z])(window.__mapEngineDebug.nodeWorldPos(i)), node.id);
    await page.mouse.up();
  }, { expectPhysics: true });
  const after = midDrag;
  log('ドラッグ中にノードが移動（離す直前）', Math.hypot(after[0] - before[0], after[1] - before[1], after[2] - before[2]) > 1, { before, after });
  await idleCheck(page, 'ドラッグ後');

  // クリックだけでは物理を起こさない（5px 以下）
  node = await visibleNode(page);
  {
    const a = await snap(page);
    await page.mouse.move(node.x, node.y); await page.mouse.down(); await page.mouse.move(node.x + 2, node.y + 1); await page.mouse.up();
    await sleep(1500);
    const b = await snap(page);
    log('5px 以下の押下では物理を起こさない', !diff(a, b).stepPhysics, { diff: diff(a, b) });
    await page.mouse.click(ex, ey); await waitFrozen(page);
  }

  // ドラッグ中のキャンセル：投げずに解除し、以後のポインタ移動に追従しない
  node = await visibleNode(page);
  await page.mouse.move(node.x, node.y); await page.mouse.down();
  for (let i = 1; i <= 5; i++) { await page.mouse.move(node.x + i * 8, node.y); await sleep(30); }
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 })));
  const atCancel = await page.evaluate(i => (p => p && [p.x, p.y, p.z])(window.__mapEngineDebug.nodeWorldPos(i)), node.id);
  for (let i = 6; i <= 12; i++) { await page.mouse.move(node.x + i * 8, node.y + 30); await sleep(30); }
  await page.mouse.up();
  await page.mouse.move(ex, ey); await page.mouse.down(); await page.mouse.move(ex + 30, ey); await page.mouse.up();
  const tfc = await waitFrozen(page);
  const atEnd = await page.evaluate(i => (p => p && [p.x, p.y, p.z])(window.__mapEngineDebug.nodeWorldPos(i)), node.id);
  const drift = Math.hypot(atEnd[0] - atCancel[0], atEnd[1] - atCancel[1], atEnd[2] - atCancel[2]);
  log('キャンセル後は球が追従せず再静止', tfc !== null && drift < 15, { drift: drift.toFixed(2), waitMs: tfc });
  await idleCheck(page, 'キャンセル後');
  }

  const sl = await page.$eval('#timeSlider', s => ({ min: Number(s.min), max: Number(s.max) }));
  if (want('time')) {
  // 年代：戻す・進める
  const mid = Math.round((sl.min + sl.max) / 2);
  const count = () => page.$eval('#countLabel', e => e.textContent);
  const c0 = await count();
  await act(page, '年代を戻す', async () => {
    await page.$eval('#timeSlider', (s, v) => { s.value = v; s.dispatchEvent(new Event('input')); }, mid);
  }, { expectPhysics: true });
  const c1 = await count();
  await act(page, '年代を進める（出現）', async () => {
    await page.$eval('#timeSlider', (s, v) => { s.value = v; s.dispatchEvent(new Event('input')); }, sl.max);
  }, { expectPhysics: true });
  const c2 = await count();
  log('年代でノード数が増減', c1 !== c0 && c2 === c0, { c0, c1, c2 });
  await idleCheck(page, '年代操作後');
  }
  if (want('play')) {

  // 自動再生して一時停止（エポックカードは閉じる）
  await page.check('#epochOffChk').catch(() => {});
  await act(page, '自動再生→一時停止', async () => {
    await page.click('#playBtn');
    await sleep(4000);
    if (await page.evaluate(() => document.getElementById('epochDialog').open)) await page.keyboard.press('Escape');
    await page.click('#playBtn');
  }, { expectPhysics: true });
  const playing = await page.$eval('#playBtn .play-icon', e => e.textContent);
  log('一時停止状態', playing === '▶', { playing });
  await page.$eval('#timeSlider', (s, v) => { s.value = v; s.dispatchEvent(new Event('input')); }, sl.max);
  await waitFrozen(page);
  await idleCheck(page, '再生後');
  }
  if (want('guide')) {

  // ガイド
  await act(page, 'ガイド開始', async () => { await page.click('#guideBtn'); }, { expectPhysics: true, settleMs: 2500 });
  await page.screenshot({ path: `${process.env.OUT_DIR || '.'}/${map}-new-guide.png` });
  {
    // 物理停止後も自動送り待ちの時計だけが進み、描画はしない（最終ステップなら1つ戻して時計を動かす）
    const atLast0 = await page.$eval('#guideNext', b => b.disabled);
    if (atLast0) { await page.click('#guidePrev'); await sleep(2500); }
    const a = await snap(page); await sleep(3000); const b = await snap(page);
    const d = diff(a, b);
    const step0 = await page.$eval('#guideStepMeta', e => e.textContent);
    log('ガイド再生中・凍結後: 時計のみ（描画なし）', (d.frame ?? 0) > 0 && !d.render && !d.stepPhysics, { diff: d, step0 });
  }
  const tagVisible = await page.evaluate(() => !document.getElementById('edgeTag').hidden);
  log('ガイド: 辺タグ表示', tagVisible);
  if (!(await page.$eval('#guideNext', b => b.disabled))) {
    await act(page, 'ガイド次へ', async () => { await page.click('#guideNext'); }, { expectPhysics: false });
  } else {
    await act(page, 'ガイド前へ', async () => { await page.click('#guidePrev'); }, { expectPhysics: false });
  }
  const stepMeta = await page.$eval('#guideStepMeta', e => e.textContent);
  await act(page, 'ガイド一時停止', async () => { await page.click('#guidePause'); }, { expectPhysics: false });
  await idleCheck(page, 'ガイド一時停止中', 5000);
  await act(page, 'ガイド全景', async () => { await page.click('#overviewBtn'); }, { expectPhysics: false });
  await act(page, 'ガイド再開', async () => { await page.click('#guidePause'); }, { expectPhysics: false });
  await act(page, 'ガイド言語切替', async () => { await page.click('#langBtn'); }, { expectPhysics: false });
  await page.click('#langBtn'); await waitFrozen(page, 5000);
  // 最終ステップへ
  for (let i = 0; i < 40; i++) {
    if (await page.$eval('#guideNext', b => b.disabled)) break;
    await page.click('#guideNext'); await sleep(200);
  }
  await waitFrozen(page);
  await idleCheck(page, 'ガイド最終ステップ（時計停止）', 5000);
  await act(page, 'ガイド終了（Esc）', async () => { await page.keyboard.press('Escape'); }, { expectPhysics: true });
  const afterExit = await snap(page);
  log('ガイド終了後も自動回転は戻らない', afterExit.autoRotate === false && afterExit.frozenOnce === true);
  await idleCheck(page, 'ガイド終了後');
  log('ステップ送り表示', /\d+ \/ \d+/.test(stepMeta), { stepMeta });
  }
  if (want('runtime')) {

  // 実行中に動きを減らす設定を有効化→解除
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => window.__mapPerf.snapshot().reducedMotion, null, { timeout: 30000 });
  await sleep(1000);
  const r1 = await snap(page);
  log('実行中に動きを減らす: 凍結のまま', r1.physicsFrozen && r1.reducedMotion);
  node = await visibleNode(page);
  {
    const a = await snap(page);
    await page.mouse.move(node.x, node.y); await page.mouse.down();
    for (let i = 1; i <= 6; i++) { await page.mouse.move(node.x + i * 8, node.y); await sleep(30); }
    await page.mouse.up(); await sleep(1500);
    const b = await snap(page); const d = diff(a, b);
    log('動きを減らす: 手動移動は同期のみ（物理なし）', (d.syncPositions ?? 0) > 0 && !d.stepPhysics && !b.scheduled, { diff: d });
  }
  await act(page, '動きを減らすを解除→再収束', async () => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.waitForFunction(() => !window.__mapPerf.snapshot().reducedMotion, null, { timeout: 30000 });
  }, { expectPhysics: true });
  }
  await ctx.close();
}

// 動きを減らす設定でロード
if (want('reduced')) {
  const { ctx, page } = await newPage(true);
  const t0 = Date.now();
  await page.goto(url);
  await page.waitForFunction(() => window.__mapPerf, null, { timeout: 60000 });
  await page.waitForFunction(() => window.__mapPerf?.snapshot()?.marks?.firstRender, null, { timeout: 60000 });
  const s = await snap(page);
  log('動きを減らす: 初回描画まで物理ゼロ', !s.counters.stepPhysics, { firstRenderMs: s.marks.firstRender[0], wallMs: Date.now() - t0, counters: s.counters });
  await sleep(1500);
  await page.screenshot({ path: `${process.env.OUT_DIR || '.'}/${map}-new-reduced.png` });
  await idleCheck(page, '動きを減らす: 初回描画後', 5000);
  await act(page, '動きを減らす: 年代を戻す', async () => {
    const sl = await page.$eval('#timeSlider', s => ({ min: Number(s.min), max: Number(s.max) }));
    await page.$eval('#timeSlider', (s, v) => { s.value = v; s.dispatchEvent(new Event('input')); }, Math.round((sl.min + sl.max) / 2));
  }, { expectPhysics: false });
  await act(page, '動きを減らす: ガイド開始（停止状態）', async () => { await page.click('#guideBtn'); }, { expectPhysics: false });
  await page.screenshot({ path: `${process.env.OUT_DIR || '.'}/${map}-new-reduced-guide.png` });
  const paused = await page.$eval('#guidePause', b => b.textContent.trim());
  const stepBefore = await page.$eval('#guideStepMeta', e => e.textContent);
  {
    // 停止状態なら自動送りの時計は回らない（予約なし・フレームが増えない）
    const a = await snap(page); await sleep(3000); const b = await snap(page);
    const d = diff(a, b);
    const stepAfter = await page.$eval('#guideStepMeta', e => e.textContent);
    log('動きを減らす: ガイドは停止状態で開始', /^(再開|Resume)$/.test(paused) && !d.frame && !b.scheduled && stepBefore === stepAfter,
      { pauseBtn: paused, diff: d, stepBefore, stepAfter });
  }
  await ctx.close();
}

// 起動直後（未収束）に動きを減らすを有効化 → 静止配置に置換（F4）
if (want('f4')) {
  const { ctx, page } = await newPage(false);
  await page.goto(url);
  await page.waitForFunction(() => window.__mapPerf, null, { timeout: 60000 });
  await page.waitForFunction(() => window.__mapPerf?.snapshot()?.marks?.firstRender, null, { timeout: 60000 });
  await sleep(1000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // 物理と SwiftShader で主スレッドが詰まると change イベントの到着が 1〜2 秒遅れるので、反映を待つ
  await page.waitForFunction(() => window.__mapPerf.snapshot().reducedMotion, null, { timeout: 30000 });
  await sleep(1000);
  const s = await snap(page);
  const id = byDeg[0];
  const p = await page.evaluate(i => (p => p && [p.x, p.y, p.z])(window.__mapEngineDebug.nodeWorldPos(i)), id);
  log('未収束で動きを減らす: 凍結・静止配置へ置換', s.physicsFrozen && !s.scheduled && Math.hypot(...p) > 5, { pos: p });
  await page.screenshot({ path: `${process.env.OUT_DIR || '.'}/${map}-new-reduced-midway.png` });
  await ctx.close();
}

await browser.close();
log('ページエラーなし', errors.length === 0, { errors: errors.slice(0, 5) });
fs.writeFileSync(`${process.env.OUT_DIR || '.'}/interact-${map}-${SECTIONS.join("_")}.json`, JSON.stringify({ map, results, errors }, null, 1));
