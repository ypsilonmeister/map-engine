// 線の証拠票（#24）の UI 確認。usage: [PLAYWRIGHT=<playwright の index.mjs>] node tools/perf/edge_card.mjs
// tools/perf/fixture の設定に 4 ノードの固定座標グラフを差し込み、実際のクリック／タップで確かめる。
// 環境変数: CHROME、SHOTS=<dir>（スクリーンショットの保存先）
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT ? pathToFileURL(process.env.PLAYWRIGHT).href : 'playwright');
const perfDir = path.dirname(fileURLToPath(import.meta.url));
const engine = path.resolve(perfDir, '../..');
const fx = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-card-fx-'));
fs.cpSync(path.join(perfDir, 'fixture'), fx, { recursive: true });
fs.mkdirSync(path.join(fx, 'engine'));
for (const f of fs.readdirSync(engine)) {
  if (/\.(js|css)$/.test(f)) fs.copyFileSync(path.join(engine, f), path.join(fx, 'engine', f));
}
const node = (id, x, y) => ({
  id, name: `ノード${id}`, name_en: `Node ${id}`, desc: '', desc_en: '', field: '理論', field_en: 'Theory',
  group: '理論', year: 1000, yearConf: '確定', x, y, z: 0,
});
fs.writeFileSync(path.join(fx, 'data.json'), JSON.stringify({
  nodes: [node('A', -30, 20), node('B', 30, 20), node('C', -30, -20), node('D', 30, -20)],
  edges: [
    { s: 'A', t: 'B', type: '系譜', basis: 'テスト用の根拠文。', basis_en: 'Test basis.', source: '資料1', year: 1000 },
    { s: 'C', t: 'D', type: '師弟', basis: '', basis_en: null, source: '', year: 1000 },
  ],
}));

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const file = path.join(fx, path.normalize(new URL(req.url, 'http://x').pathname));
  fs.readFile(file, (err, body) => {
    res.writeHead(err ? 404 : 200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(err ? '' : body);
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/index.html?engineDebug&quality=0`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
let failed = false;
const report = (ok, name, info = '') => {
  if (!ok) failed = true;
  console.log(`${ok ? 'OK ' : 'NG '} ${name} ${info === '' ? '' : JSON.stringify(info)}`);
};

for (const [w, h, dpr] of [[360, 800, 1], [360, 800, 2], [1280, 720, 1], [1280, 720, 2]]) {
  const touch = w < 720;
  const tag = `${w}x${h}@${dpr}${touch ? ' touch' : ''}`;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, hasTouch: touch });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(url);
  await page.waitForFunction(() => window.__mapEngineDebug?.stats().physicsFrozen, null, { timeout: 120000 });
  await page.click('#introExploreBtn');
  await sleep(4000); // 開花とカメラの移動を待つ
  const at = id => page.evaluate(i => window.__mapEngineDebug.nodeScreenRect(i), id);
  const tap = async (x, y) => {
    if (touch) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
    await sleep(600);
  };
  const between = async (a, b) => {
    const p = await at(a), q = await at(b);
    return [(p.x + q.x) / 2, (p.y + q.y) / 2];
  };
  const state = () => page.evaluate(() => {
    const card = document.getElementById('edgeCard');
    const r = card.getBoundingClientRect();
    return {
      card: !card.hidden, text: card.innerText, edge: window.__mapEngineDebug.selectedEdge(),
      detail: document.getElementById('detail').classList.contains('open'),
      inView: card.hidden || (r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight),
    };
  });
  const shot = async name => {
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}-${w}-${dpr}.png`) });
  };
  const [ax, ay] = await between('A', 'B');
  const [cx, cy] = await between('C', 'D');

  await tap(ax, ay);
  let s = await state();
  report(s.card && s.inView && ['ノードA → ノードB', '系譜', 'テスト用の根拠文。', '資料1'].every(v => s.text.includes(v)),
    `${tag} 線を選ぶと両端・種別・根拠文・出所が出る`, s);
  await shot('basis');
  await tap(cx, cy);
  s = await state();
  report(s.card && s.inView && s.text.includes('この関係には根拠文がありません') && !s.text.includes('出所'),
    `${tag} 根拠文のない線はその旨が出る`, s);
  await shot('nobasis');
  await tap(w / 2, (ay + cy) / 2);
  s = await state();
  report(!s.card && s.edge === null, `${tag} 何もない所で解除`, s);
  await tap(ax, ay);
  await page.click('#edgeCard .edge-card-close');
  report(!(await state()).card, `${tag} × で解除`);
  await tap(ax, ay);
  await page.keyboard.press('Escape');
  report(!(await state()).card, `${tag} Esc で解除`);

  const a = await at('A');
  await tap(a.x, a.y);
  s = await state();
  report(s.detail && !s.card && s.edge === null, `${tag} 球の中心はノードの選択`, s);
  await page.evaluate(() => window.__mapEngineDebug.clearSelection());
  await sleep(600);
  // 球の中心から線に沿って外へ: ノード → どちらも選ばない帯 → 線 の順に一度ずつ切り替わる
  const seq = [];
  for (let d = -2; d <= 24; d += 2) {
    await page.evaluate(() => window.__mapEngineDebug.clearSelection());
    await sleep(200);
    const n = await at('A');
    await tap(n.x + n.r + d, n.y);
    s = await state();
    seq.push(s.detail ? 'N' : s.card ? 'E' : '-');
  }
  report(/^N+-+E+$/.test(seq.join('')), `${tag} 球と線の境目は競合しない`, seq.join(''));
  await page.evaluate(() => window.__mapEngineDebug.clearSelection());
  await tap(ax, ay);
  await page.click('#langBtn');
  await sleep(500);
  s = await state();
  report(s.text.includes('Node A → Node B') && s.text.includes('Test basis.'), `${tag} 言語切替で札も切り替わる`, s);
  await page.evaluate(() => {
    const sel = document.getElementById('typeSel');
    sel.value = '師弟';
    sel.dispatchEvent(new Event('change'));
  });
  await sleep(500);
  s = await state();
  report(!s.card && s.edge === null, `${tag} 種別の絞り込みで線が消えたら札も閉じる`, s.edge);
  report(errors.length === 0, `${tag} ページのエラーなし`, errors);
  await ctx.close();
}
await browser.close();
server.close();
fs.rmSync(fx, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
