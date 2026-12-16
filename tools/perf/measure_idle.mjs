// 静止時の処理回数を測る。usage: MAP_BASE_URL=http://localhost:8000 node measure_idle.mjs <base|new> <map> [runs] [reduced]
// <MAP_BASE_URL>/<base|new>/<map>/ に、engine/ を比較元（baseline-counters.patch 適用）／変更版に差し替えた地図を置いて配信する。
import { chromium } from 'playwright';
const [version, map, runsArg = '3', reducedArg = ''] = process.argv.slice(2);
const runs = Number(runsArg);
const reduced = reducedArg === 'reduced';
const EXE = process.env.CHROME || undefined; // 例: ~/.cache/ms-playwright/chromium-1217/chrome-linux64/chrome
const url = `${process.env.MAP_BASE_URL || 'http://localhost:8000'}/${version}/${map}/index.html?perf=1`;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const diff = (a, b) => {
  const out = {};
  for (const k of new Set([...Object.keys(a.counters), ...Object.keys(b.counters)])) {
    out[k] = (b.counters[k] ?? 0) - (a.counters[k] ?? 0);
  }
  return out;
};

const browser = await chromium.launch({
  executablePath: EXE,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const results = [];
for (let run = 0; run < runs; run++) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const t0 = Date.now();
  await page.goto(url);
  await page.waitForFunction(() => window.__mapPerf?.snapshot()?.marks?.firstRender, null, { timeout: 60000 });
  // 収束待ち（変更版: 凍結して予約なし。比較元: 同じ経過時間）
  let frozenAt = null;
  const deadline = Date.now() + Number(process.env.DEADLINE || 240000);
  let snap;
  while (Date.now() < deadline) {
    snap = await page.evaluate(() => window.__mapPerf.snapshot());
    if (version === 'base') { if (Date.now() - t0 > (Number(process.env.BASE_WAIT) || 30000)) break; }
    else if (snap.physicsFrozen && !snap.scheduled && !snap.autoRotate) { frozenAt = Date.now() - t0; break; }
    await sleep(500);
  }
  const s1 = await page.evaluate(() => window.__mapPerf.snapshot());
  await sleep(10000);
  const s2 = await page.evaluate(() => window.__mapPerf.snapshot());
  results.push({
    run,
    firstRenderMs: s1.marks.firstRender?.[0],
    freezeMarksMs: s1.marks.freeze ?? null,
    idleStableAtWallMs: frozenAt,
    countersAtS1: s1.counters,
    idle10s: diff(s1, s2),
    scheduled: s2.scheduled,
    lastSpeeds: (s1.speeds ?? []).slice(-3),
    errors,
  });
  await ctx.close();
}
await browser.close();
console.log(JSON.stringify({ version, map, reduced, results }, null, 1));
