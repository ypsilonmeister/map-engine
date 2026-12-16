import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LABEL, isMajor, labelEmphasis, labelOpacity } from './label_opacity.js';
import { GROUP_COLORS, EDGE_STYLES, hexColor, applyPalette } from './map_style.js';
import * as CONFIG from '../config.js';
import { presentGroups, spiralPoints } from './layout.js';
import { resolveStartStory, resolveIntroHighlight } from './start_config.js';
import { EDGE_DEFAULT, EDGE_DIMMED } from '../config.js';
import { STORIES, findEdgesBetween, validateStories } from '../stories.js';
import * as Guide from './guide.js';
import {
  START_YEAR,
  PROLOGUE_TICKS,
  formatYear,
  timeLabelText,
  epochTimeline,
  playStartYear,
  nextPlayYear,
  epochsBetween,
  epochCardView,
} from './epoch.js';
import { getLang, onLangChange } from './lang.js';
import {
  FREEZE,
  coolingHeat,
  updateCalm,
  needsAnotherFrame,
  createFrameScheduler,
  staticLayout,
  reducedPlacement,
  writeSegment,
  createPerf,
} from './physics_freeze.js';
import {
  t,
  typeLabel,
  groupDisplayName,
  confLabel,
  nodeText,
  edgeBasis,
  localizeStories,
} from './i18n.js';

const MAX_PIXEL_RATIO = 2;
const data = await (await fetch('data.json')).json();
applyPalette(data.palette);
let lang = getLang();
let stories = localizeStories(STORIES, lang);
const byId = new Map(data.nodes.map(n => [n.id, n]));
const epochs = epochTimeline(data.nodes);
const degree = new Map(data.nodes.map(n => [n.id, 0]));
for (const e of data.edges) { degree.set(e.s, degree.get(e.s) + 1); degree.set(e.t, degree.get(e.t) + 1); }

// ---- ストーリー照合（読込時） ----
const storyErrors = validateStories(STORIES, data);
const storiesValid = storyErrors.length === 0;
if (!storiesValid) {
  console.error('Story validation failed:', storyErrors);
}

const startStoryId = resolveStartStory(STORIES, storiesValid, CONFIG.START_STORY);
const introHighlightId = resolveIntroHighlight({
  stories: STORIES, storiesValid, startStoryId,
  configured: CONFIG.INTRO_HIGHLIGHT_NODE,
  hasNode: id => byId.has(id),
});

// ---- DOM 参照 ----
const controlsEl = document.getElementById('controls');
const mapArea = document.getElementById('mapArea');
const stage = document.getElementById('stage');
const guideBtn = document.getElementById('guideBtn');
const aboutBtn = document.getElementById('aboutBtn');
const aboutDialog = document.getElementById('aboutDialog');
const epochOffChk = document.getElementById('epochOffChk');
const epochDialog = document.getElementById('epochDialog');
const epochBody = epochDialog.querySelector('.epoch-body');
const epochCountEl = document.getElementById('epochCount');
const epochYearEl = document.getElementById('epochYear');
const epochTitleEl = document.getElementById('epochTitle');
const epochTextEl = document.getElementById('epochText');
const epochNobelEl = document.getElementById('epochNobel');
const epochActionBtn = document.getElementById('epochAction');
const overviewBtn = document.getElementById('overviewBtn');
const guideErrorEl = document.getElementById('guideError');
const edgeTagEl = document.getElementById('edgeTag');
const introEl = document.getElementById('intro');
const introStartBtn = document.getElementById('introStartBtn');
const introExploreBtn = document.getElementById('introExploreBtn');
const guidePanel = document.getElementById('guidePanel');
const guideHeading = document.getElementById('guideHeading');
const guideStepMeta = document.getElementById('guideStepMeta');
const guidePair = document.getElementById('guidePair');
const guideTypeBadge = document.getElementById('guideTypeBadge');
const guideText = document.getElementById('guideText');
const guideBasis = document.getElementById('guideBasis');
const guidePrev = document.getElementById('guidePrev');
const guidePause = document.getElementById('guidePause');
const guideNext = document.getElementById('guideNext');
const guideExit = document.getElementById('guideExit');
const guideLive = document.getElementById('guideLive');
// 旧 index.html に固定のタブが残っていても、現在のストーリーだけを表示する。
const storyContainer = document.querySelector('.guide-stories');
for (const tab of storyContainer.querySelectorAll('.story-tab')) tab.remove();
const storyTabs = [];
for (const story of Array.isArray(stories) ? stories : []) {
  if (typeof story?.id !== 'string' || !story.id.trim()) continue;
  const tab = document.createElement('button');
  tab.type = 'button';
  tab.className = 'story-tab';
  tab.dataset.story = story.id;
  tab.setAttribute('aria-pressed', 'false');
  tab.textContent = story.id;
  storyContainer.insertBefore(tab, guideStepMeta);
  storyTabs.push(tab);
}
const settingsBtn = document.getElementById('settingsBtn');

// 読込・照合完了に応じて開始ボタンを有効化／エラー表示
introExploreBtn.disabled = false;
if (storiesValid) {
  guideBtn.disabled = false;
  introStartBtn.disabled = false;
  guideErrorEl.hidden = true;
} else {
  guideBtn.disabled = true;
  introStartBtn.disabled = true;
  guideErrorEl.hidden = false;
}

// ---- 動きを減らす設定 ----
const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
let reducedMotion = reducedQuery.matches;
// 動きを減らす設定では最初から静止配置で凍結する。通常時は収束判定で凍結する。
let physicsFrozen = reducedMotion;
let frozenOnce = false; // 通常時に一度でも収束凍結したか（自動回転の終了にだけ使う）
// 物理の対象として凍結を経たノード（出現で原点付近に戻すと外す）。動きを減らす設定へ切り替えたとき、
// ここにないノードはまだ広がっていないので置き直す。起動直後は空（全ノードが未収束）。
const settledIds = new Set();
let calmTime = 0;       // 最大速度が閾値以下で続いた物理時間
let sinceWake = 0;      // 最後に物理を起こしてからの物理時間（冷却に使う）

// 計測用カウンタ（?perf=1 のときだけ有効。window.__mapPerf.snapshot() で取得）
const perf = createPerf(new URLSearchParams(location.search).get('perf') === '1', () => performance.now());

// 描画予約（requestAnimationFrame を高々1件）。初回の resize()/setupSlider() より先に用意する。
let frame = () => false;
const scheduler = createFrameScheduler({
  requestFrame: cb => requestAnimationFrame(cb),
  cancelFrame: h => cancelAnimationFrame(h),
  isHidden: () => document.hidden,
});
scheduler.setFrame((dt, take) => frame(dt, take));
function invalidate() { scheduler.invalidate(); }

// ---- レイアウト: 分野クラスタ中心は引き戻しの目標として球面上に置く ----
const groupNames = presentGroups(Object.keys(GROUP_COLORS), data.nodes);
const groupCenter = new Map();
const centers = spiralPoints(groupNames.length);
groupNames.forEach((g, i) => {
  if (GROUP_COLORS[g] == null || CONFIG.GROUP_LABELS[g] == null) {
    console.warn('Missing group color or label:', g);
  }
  const { x, y, z } = centers[i];
  groupCenter.set(g, new THREE.Vector3(x, y, z).multiplyScalar(52));
});
function computeStaticLayout() {
  return staticLayout(data.nodes, groupCenter);
}
const pos = new Map();
{
  // 動きを減らす設定では、同期の1,200ステップの代わりに O(N) の分野別静止配置で始める
  const t0 = performance.now();
  const initial = reducedMotion ? computeStaticLayout() : null;
  if (initial) {
    perf.count('layoutMs', performance.now() - t0);
    for (const id of initial.keys()) settledIds.add(id); // 静止配置は広がった配置として扱う
  }
  for (const n of data.nodes) {
    const p = initial?.get(n.id);
    pos.set(n.id, p
      ? new THREE.Vector3(p.x, p.y, p.z)
      : new THREE.Vector3().randomDirection().multiplyScalar(Math.random() * 3));
  }
}
const vel = new Map(data.nodes.map(n => [n.id, new THREE.Vector3()]));

// ---- シーン ----
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
stage.appendChild(renderer.domElement);
// WebGL コンテキストが復旧したら（休止中でも）入力なしで描き直す。物理は起こさない。
renderer.domElement.addEventListener('webglcontextrestored', () => {
  perf.mark('contextRestored');
  invalidate();
});
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070a14);
scene.fog = new THREE.FogExp2(0x070a14, 0.0013);
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 4000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.autoRotate = !reducedMotion;
const AUTO_ROTATE_SPEED = 0.55;
const AUTO_ROTATE_FADE_SEC = 0.8;
controls.autoRotateSpeed = AUTO_ROTATE_SPEED;
// 自動回転は最初の収束凍結で（速度を落としてから）終了し、以後は復活させない
let autoRotateFade = null; // { elapsed }
function autoRotateAllowed(wanted) {
  return Boolean(wanted && !reducedMotion && !frozenOnce);
}

// 主役の辺（Line2 を1本だけ使い回す）
const guideLineGeo = new LineGeometry();
guideLineGeo.setPositions([0, 0, 0, 1, 0, 0]);
const guideLineMat = new LineMaterial({
  color: EDGE_STYLES[EDGE_DEFAULT].color,
  linewidth: 4,
  transparent: true,
  opacity: 1,
  dashed: false,
  dashSize: 1,
  gapSize: 1,
  dashScale: 1,
  blending: THREE.NormalBlending,
  resolution: new THREE.Vector2(Math.max(stage.clientWidth, 1), Math.max(stage.clientHeight, 1)),
});
const guideLine = new Line2(guideLineGeo, guideLineMat);
guideLine.computeLineDistances(); // 距離属性バッファを初回に1度だけ確保
guideLine.frustumCulled = false;
guideLine.renderOrder = 1;
guideLine.visible = false;
scene.add(guideLine);
let guideLineType = null;

// ライティング（立体感）
scene.add(new THREE.AmbientLight(0x8899bb, 0.55));
const keyLight = new THREE.DirectionalLight(0xffffff, 1.6);
keyLight.position.set(80, 120, 60);
scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0x6ea8ff, 0.7);
rimLight.position.set(-90, -40, -80);
scene.add(rimLight);

// 星空
{
  const starCount = 1600;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(500 + Math.random() * 900);
    starPos.set([v.x, v.y, v.z], i * 3);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
    color: 0xcdd8ff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.75, fog: false,
  }));
  scene.add(stars);
}

function createLabelTexture(text) {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  ctx.font = '28px sans-serif';
  c.width = Math.ceil(ctx.measureText(text).width) + 16;
  c.height = 40;
  const g = c.getContext('2d');
  g.font = '28px sans-serif';
  g.fillStyle = '#e8eaf2';
  g.textBaseline = 'middle';
  g.shadowColor = 'rgba(0,0,0,0.85)';
  g.shadowBlur = 6;
  g.fillText(text, 8, 21);
  return { tex: new THREE.CanvasTexture(c), width: c.width / 14, height: c.height / 14 };
}

function makeLabel(text) {
  const { tex, width, height } = createLabelTexture(text);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.95, depthWrite: false }));
  sp.scale.set(width, height, 1);
  return sp;
}

function setLabelText(sprite, text) {
  const { tex, width, height } = createLabelTexture(text);
  const prev = sprite.material.map;
  sprite.material.map = tex;
  sprite.material.needsUpdate = true;
  if (prev) prev.dispose();
  sprite.scale.set(width, height, 1);
}

function makeGlowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.16)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
const glowTex = makeGlowTexture();

// ノード
const nodeObjs = new Map();
const sphereGeo = new THREE.SphereGeometry(1, 26, 18);
for (const n of data.nodes) {
  const deg = degree.get(n.id) ?? 0;
  const baseR = 1.0 + Math.sqrt(deg) * 0.5;
  const color = GROUP_COLORS[n.group] ?? 0xffffff;
  const grp = new THREE.Group();
  grp.position.copy(pos.get(n.id));
  const mat = new THREE.MeshStandardMaterial({
    color, roughness: 0.32, metalness: 0.15,
    emissive: color, emissiveIntensity: 0.22, transparent: true, opacity: 0,
  });
  const m = new THREE.Mesh(sphereGeo, mat);
  m.scale.setScalar(0.0001);
  m.userData.node = n;
  grp.add(m);
  const label = makeLabel(nodeText(lang, n).name);
  label.position.set(0, baseR + 1.5, 0);
  label.material.opacity = 0;
  grp.add(label);
  let glow = null;
  if (deg >= 6) {
    glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    glow.scale.setScalar(baseR * 6.5);
    grp.add(glow);
  }
  grp.visible = false;
  scene.add(grp);
  nodeObjs.set(n.id, {
    group: grp, mesh: m, label, glow, baseR, deg, major: isMajor(deg, n.group),
    appear: 0, timeVisible: false, dim: 1, spawnLeft: 0, searchHit: false,
  });
}

const edgeObjs = [];
for (const e of data.edges) {
  const st = EDGE_STYLES[e.type] ?? EDGE_STYLES[EDGE_DEFAULT];
  const geo = new THREE.BufferGeometry().setFromPoints([pos.get(e.s), pos.get(e.t)]);
  const opts = { color: st.color, transparent: true, opacity: 0 };
  const mat = st.dash
    ? new THREE.LineDashedMaterial({ ...opts, dashSize: st.dash[0], gapSize: st.dash[1] })
    : new THREE.LineBasicMaterial(opts);
  const line = new THREE.Line(geo, mat);
  if (st.dash) {
    // 距離属性は生成時に1度だけ確保し、以後は writeSegment で直接書き換える
    line.computeLineDistances();
    perf.count('computeLineDistances');
    perf.count('lineDistanceAlloc');
  }
  line.userData.edge = e;
  line.visible = false;
  scene.add(line);
  edgeObjs.push({ line, appear: 0, timeVisible: false, dim: 1 });
}

// ---- 凡例 ----
const legend = document.getElementById('legend');
function renderLegend() {
  legend.innerHTML = '';
  for (const g of groupNames) {
    const col = GROUP_COLORS[g] ?? 0xffffff;
    const s = document.createElement('span');
    s.className = 'chip';
    s.innerHTML = `<span class="sw" style="background:${hexColor(col)}"></span>${escHtml(groupDisplayName(lang, g))}`;
    legend.appendChild(s);
  }
  for (const [typeKey, st] of Object.entries(EDGE_STYLES)) {
    const s = document.createElement('span');
    s.className = 'chip';
    const cls = st.lineStyle === 'dotted' ? 'ln dot' : (st.lineStyle === 'dashed' ? 'ln dash' : 'ln');
    s.innerHTML = `<span class="${cls}" style="border-top-color:${hexColor(st.color)}"></span>${escHtml(typeLabel(lang, typeKey))}`;
    legend.appendChild(s);
  }
}
renderLegend();

// ---- 時間・モード・フィルタ・選択 ----
const slider = document.getElementById('timeSlider');
const timeLabel = document.getElementById('timeLabel');
const typeSel = document.getElementById('typeSel');
const searchBox = document.getElementById('searchBox');
const countLabel = document.getElementById('countLabel');
const detail = document.getElementById('detail');
const playBtn = document.getElementById('playBtn');
const playIconEl = playBtn.querySelector('.play-icon');
const playTextEl = playBtn.querySelector('.play-text');
let playing = false;
let selectedId = null;
let simStarted = false;
let prologueYear = null;
const epochQueue = [];
let epochBatchTotal = 0;

function renderDetailDefault() {
  detail.innerHTML = `<h2>${escHtml(t(lang, 'detailDefaultTitle'))}</h2><p>${escHtml(t(lang, 'detailDefaultBody'))}</p>`;
}

function currentYear() {
  return prologueYear ?? Number(slider.value);
}
function setPlayYear(y) {
  const min = Number(slider.min);
  if (y < min) {
    prologueYear = y;
    slider.value = min;
  } else {
    prologueYear = null;
    slider.value = y;
  }
}

function updatePlayBtnUI() {
  playIconEl.textContent = playing ? '⏸' : '▶';
  playTextEl.textContent = t(lang, playing ? 'pauseText' : 'playText');
  playBtn.setAttribute('aria-label', t(lang, playing ? 'pauseAria' : 'playAria'));
}

function setupSlider() {
  prologueYear = null;
  const years = data.nodes.map(n => n.year).filter(y => y !== null && y !== undefined);
  slider.min = Math.min(...years); slider.max = Math.max(...years); slider.step = 1; slider.value = slider.max;
  applyTime();
}
function nodeVisible(n) {
  return n.year === null || n.year <= currentYear();
}
function edgeVisible(e) {
  if (typeSel.value && e.type !== typeSel.value) return false;
  if (!nodeVisible(byId.get(e.s)) || !nodeVisible(byId.get(e.t))) return false;
  return e.year === null || e.year <= currentYear();
}
function neighborSet(id) {
  const set = new Set([id]);
  for (const e of data.edges) {
    if (e.s === id) set.add(e.t);
    if (e.t === id) set.add(e.s);
  }
  return set;
}
function applyTime({ suppressSpawn = false } = {}) {
  const q = searchBox.value.trim().toLowerCase();
  const nbrs = selectedId ? neighborSet(selectedId) : null;
  let shown = 0;
  let visibilityChanged = false;
  for (const n of data.nodes) {
    const o = nodeObjs.get(n.id);
    const wasVisible = o.timeVisible;
    o.timeVisible = nodeVisible(n);
    if (o.timeVisible !== wasVisible) visibilityChanged = true;
    if (o.timeVisible && !wasVisible && simStarted && !suppressSpawn && !reducedMotion && !guideState.active) {
      spawnNode(n);
      o.spawnLeft = LABEL.spawnHold;
    }
    if (o.timeVisible) shown++;
    else o.spawnLeft = 0;
    const hit = !q || nodeText(lang, n).name.toLowerCase().includes(q) || n.id.toLowerCase().includes(q);
    o.searchHit = q !== '' && hit;
    let dim = hit ? 1 : 0.18;
    if (nbrs) dim = nbrs.has(n.id) ? 1 : 0.1;
    o.dim = dim;
  }
  for (const rec of edgeObjs) {
    const e = rec.line.userData.edge;
    rec.timeVisible = edgeVisible(e);
    let dim = 1;
    if (selectedId) dim = (e.s === selectedId || e.t === selectedId) ? 1.5 : 0.06;
    rec.dim = dim;
  }
  const labelText = timeLabelText(currentYear(), lang);
  timeLabel.textContent = labelText;
  slider.setAttribute('aria-valuetext', labelText);
  countLabel.textContent = t(lang, 'countLabel', shown, data.nodes.length);
  // 物理の対象（timeVisible）が増減したときだけ物理を起こす。検索・種別・選択は再描画のみ。
  if (visibilityChanged && simStarted) wakePhysics();
  simStarted = true;
  invalidate();
}

// ---- 導入 (#intro) ----
let introOpen = true;
let introElapsed = 0;
let introHighlightActive = reducedMotion;

if (reducedMotion) {
  introEl.classList.add('intro-compact', 'intro-ready');
}

function dismissIntro() {
  if (!introOpen) return;
  introOpen = false;
  introHighlightActive = false;
  introEl.hidden = true;
  invalidate();
}

introExploreBtn.addEventListener('click', dismissIntro);
introStartBtn.addEventListener('click', () => {
  dismissIntro();
  startGuide(startStoryId, introStartBtn);
});

slider.addEventListener('input', () => { dismissIntro(); prologueYear = null; applyTime(); });
typeSel.addEventListener('change', () => { dismissIntro(); applyTime(); });
searchBox.addEventListener('input', () => { dismissIntro(); applyTime(); });

function showNextEpoch() {
  const n = epochQueue[0];
  if (!n) return;
  const nt = nodeText(lang, n);
  epochYearEl.textContent = formatYear(n.year, lang);
  epochTitleEl.textContent = nt.name;
  epochTextEl.textContent = nt.epoch ?? '';
  if (nt.nobel) {
    epochNobelEl.textContent = `🏅 ${nt.nobel}`;
    epochNobelEl.hidden = false;
  } else {
    epochNobelEl.textContent = '';
    epochNobelEl.hidden = true;
  }
  const { counter, actionLabel } = epochCardView(epochQueue.length, epochBatchTotal, lang);
  epochCountEl.textContent = counter;
  epochCountEl.hidden = !counter;
  epochActionBtn.textContent = actionLabel;
  if (!epochDialog.open) epochDialog.showModal();
  if (epochBody) epochBody.scrollTop = 0;
}

epochDialog.addEventListener('close', () => {
  epochDialog.returnValue = '';
  epochQueue.shift();
  if (epochQueue.length > 0) {
    showNextEpoch();
  } else {
    epochBatchTotal = 0;
  }
});

playBtn.addEventListener('click', () => {
  dismissIntro();
  playing = !playing;
  updatePlayBtnUI();
  if (!playing) return;
  const min = Number(slider.min);
  const max = Number(slider.max);
  const start = playStartYear(currentYear(), { min, max });
  setPlayYear(start);
  if (start === START_YEAR) {
    tickCount = 0;
    applyTime();
  }
});
let tickCount = 0;
setInterval(() => {
  if (!playing || guideState.active || epochQueue.length > 0 || aboutDialog.open) return;
  tickCount++;
  const min = Number(slider.min);
  const max = Number(slider.max);
  const prev = currentYear();
  if (prev < min && tickCount % PROLOGUE_TICKS !== 0) return;
  const next = nextPlayYear(prev, epochs, { min, max });
  setPlayYear(next);
  if (next >= max) {
    playing = false;
    updatePlayBtnUI();
  }
  applyTime();
  if (!epochOffChk.checked) {
    const hits = epochsBetween(epochs, prev, next);
    if (hits.length > 0) {
      epochQueue.push(...hits);
      epochBatchTotal = epochQueue.length;
      showNextEpoch();
    }
  }
}, 60);

// モバイル「表示設定」開閉
settingsBtn.addEventListener('click', () => {
  const open = controlsEl.classList.toggle('settings-open');
  settingsBtn.setAttribute('aria-expanded', String(open));
});

// ---- ダイアログ共通（説明・エポック） ----
aboutBtn.addEventListener('click', () => {
  if (!aboutDialog.open) aboutDialog.showModal();
});
function installLightDismissFallback(dlg) {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const isOutside = (e) => {
    const r = dlg.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let pressedOutside = false;
  dlg.addEventListener('pointerdown', e => { pressedOutside = isOutside(e); });
  dlg.addEventListener('pointerup', e => {
    if (pressedOutside && isOutside(e)) dlg.close();
    pressedOutside = false;
  });
}
installLightDismissFallback(aboutDialog);
installLightDismissFallback(epochDialog);

// ---- ガイド再生状態 & カメラ補間 ----
let guideState = Guide.createGuideState({ reduced: reducedMotion });
let savedBeforeGuide = null; // { camPos, target, autoRotate }
let guideReturnFocusEl = null;
let camAnim = null; // { type: 'focus'|'overview'|'restore', elapsed, duration, startPos, startTarget, endPos, endTarget, startOffset, endOffset, restoreAutoRotate }
let curViewOffset = { x: 0, y: 0 };
let guideTrackFocus = false;
const prevFocusMid = new THREE.Vector3();

function applyViewOffset(ox, oy) {
  curViewOffset.x = ox;
  curViewOffset.y = oy;
  const W = Math.max(stage.clientWidth, 1);
  const H = Math.max(stage.clientHeight, 1);
  if (Math.abs(ox) < 0.01 && Math.abs(oy) < 0.01) {
    camera.clearViewOffset();
  } else {
    camera.setViewOffset(W, H, ox, oy, W, H);
  }
}

function clearViewOffsetNow() {
  curViewOffset.x = 0;
  curViewOffset.y = 0;
  camera.clearViewOffset();
}

function measureFocusInset() {
  const mapRect = mapArea.getBoundingClientRect();
  const inset = { top: 10, right: 10, bottom: 10, left: 10 };
  if (mapRect.width <= 0 || mapRect.height <= 0) return inset;

  const ovRect = overviewBtn.getBoundingClientRect();
  if (ovRect.height > 0) {
    inset.top = Math.max(inset.top, ovRect.bottom - mapRect.top + 6);
  }

  if (!guidePanel.hidden && !guideState.overview) {
    const pr = guidePanel.getBoundingClientRect();
    if (pr.width > 0 && pr.height > 0) {
      // 右サイドパネルか下シートかを実際の配置から判定する（横向き狭幅も含む）
      if (pr.left - mapRect.left > mapRect.width * 0.25) {
        inset.right = Math.max(inset.right, mapRect.right - pr.left + 8);
      } else {
        inset.bottom = Math.max(inset.bottom, mapRect.bottom - pr.top + 8);
      }
    }
  }
  return inset;
}

function getActiveStoryAndStep() {
  if (!guideState.active) return null;
  const story = Guide.getStory(stories, guideState.storyId);
  if (!story) return null;
  const idA = story.nodeIds[guideState.step];
  const idB = story.nodeIds[guideState.step + 1];
  const edge = findEdgesBetween(data.edges, idA, idB)[0] ?? null;
  return { story, step: guideState.step, idA, idB, edge };
}

function nodeExtent(id) {
  const o = nodeObjs.get(id);
  const boost = 1.35;
  const r = o.baseR * boost;
  return {
    r,
    labelHalfW: o.label.scale.x / 2,
    labelY: r + 1.5,
    labelHalfH: o.label.scale.y / 2,
  };
}

function computeStepCamera(refCamPos = camera.position) {
  const cur = getActiveStoryAndStep();
  if (!cur) return null;
  const W = Math.max(stage.clientWidth, 1);
  const H = Math.max(stage.clientHeight, 1);
  const inset = measureFocusInset();
  const res = Guide.computeFocusCamera({
    posA: pos.get(cur.idA),
    posB: pos.get(cur.idB),
    extentA: nodeExtent(cur.idA),
    extentB: nodeExtent(cur.idB),
    currentCamPos: refCamPos,
    viewport: { width: W, height: H, fovY: camera.fov, inset },
  });
  return {
    position: new THREE.Vector3(res.position.x, res.position.y, res.position.z),
    target: new THREE.Vector3(res.target.x, res.target.y, res.target.z),
    viewOffset: res.viewOffset,
  };
}

function moveCameraTo(goal, { type, instant = false, restoreAutoRotate = false } = {}) {
  const endOff = goal.viewOffset ? { x: goal.viewOffset.x, y: goal.viewOffset.y } : { x: 0, y: 0 };
  if (instant || reducedMotion) {
    camAnim = null;
    camera.position.copy(goal.position);
    controls.target.copy(goal.target);
    if (endOff.x === 0 && endOff.y === 0) clearViewOffsetNow();
    else applyViewOffset(endOff.x, endOff.y);
    if (type === 'restore') controls.autoRotate = autoRotateAllowed(restoreAutoRotate);
    controls.update();
    invalidate();
    return;
  }
  camAnim = {
    type,
    elapsed: 0,
    duration: Guide.GUIDE_CAMERA_DURATION,
    startPos: camera.position.clone(),
    startTarget: controls.target.clone(),
    endPos: goal.position.clone(),
    endTarget: goal.target.clone(),
    startOffset: { x: curViewOffset.x, y: curViewOffset.y },
    endOffset: endOff,
    restoreAutoRotate,
  };
  invalidate();
}

function focusCurrentStep({ instant = false } = {}) {
  const cur = getActiveStoryAndStep();
  if (!cur) return;
  const goal = computeStepCamera(camera.position);
  if (!goal) return;
  prevFocusMid.copy(goal.target);
  guideTrackFocus = true;
  moveCameraTo(goal, { type: 'focus', instant });
}

function moveCameraToOverview({ instant = false } = {}) {
  const W = Math.max(stage.clientWidth, 1);
  const H = Math.max(stage.clientHeight, 1);
  const positions = [...pos.values()];
  const ov = Guide.computeOverviewCamera({
    positions,
    viewport: { width: W, height: H, fovY: camera.fov },
  });
  guideTrackFocus = false;
  clearViewOffsetNow();
  moveCameraTo({
    position: new THREE.Vector3(ov.position.x, ov.position.y, ov.position.z),
    target: new THREE.Vector3(ov.target.x, ov.target.y, ov.target.z),
    viewOffset: { x: 0, y: 0 },
  }, { type: 'overview', instant });
}

function styleEdgeBadge(el, type) {
  const st = EDGE_STYLES[type] ?? EDGE_STYLES[EDGE_DEFAULT];
  el.textContent = typeLabel(lang, type);
  el.style.borderColor = hexColor(st.color);
  el.style.borderStyle = st.lineStyle;
  el.style.color = type === EDGE_DIMMED ? '#cfd6ea' : '#f4f6fc';
  el.style.boxShadow = 'none';
}

function announceStep() {
  const cur = getActiveStoryAndStep();
  if (!cur || guideState.overview) return;
  const total = Guide.storyStepCount(cur.story);
  const nameA = nodeText(lang, byId.get(cur.idA)).name || cur.idA;
  const nameB = nodeText(lang, byId.get(cur.idB)).name || cur.idB;
  const type = cur.edge?.type ?? cur.story.edgeTypes[cur.step];
  guideLive.textContent = t(lang, 'guideAnnounce', cur.step + 1, total, typeLabel(lang, type), nameA, nameB);
}

function renderGuideUI() {
  invalidate();
  const active = guideState.active;
  document.body.classList.toggle('guide-active', active);
  controlsEl.inert = active;
  guidePanel.hidden = !active;
  if (!active) {
    guidePanel.classList.remove('overview');
    edgeTagEl.hidden = true;
    guideLine.visible = false;
    return;
  }

  const cur = getActiveStoryAndStep();
  if (!cur) return;
  const { story, step, idA, idB, edge } = cur;
  const total = Guide.storyStepCount(story);

  guidePanel.classList.toggle('overview', guideState.overview);

  for (const tab of storyTabs) {
    const isSel = tab.dataset.story === story.id;
    tab.setAttribute('aria-pressed', String(isSel));
  }

  guideStepMeta.textContent = `${step + 1} / ${total}`;
  guideHeading.textContent = `${story.id}: ${story.title}`;

  const nameA = nodeText(lang, byId.get(idA)).name || idA;
  const nameB = nodeText(lang, byId.get(idB)).name || idB;
  guidePair.textContent = `${nameA} — ${nameB}`;

  const type = edge?.type ?? story.edgeTypes[step];
  styleEdgeBadge(guideTypeBadge, type);
  styleEdgeBadge(edgeTagEl, type);

  const focusSet = new Set(story.focus[step] ?? []);
  guideText.innerHTML = story.text
    .map((sent, idx) => `<span class="guide-sent${focusSet.has(idx) ? ' is-focus' : ''}">${escHtml(sent)}</span>`)
    .join(lang === 'en' ? ' ' : '');

  const basis = edgeBasis(lang, edge);
  guideBasis.textContent = basis ? t(lang, 'guideBasis', basis) : '';

  guidePrev.disabled = step <= 0;
  guideNext.disabled = step >= total - 1;
  if (guideState.overview) {
    guidePause.textContent = t(lang, 'guideResume');
  } else {
    guidePause.textContent = guideState.paused ? t(lang, 'guideResume') : t(lang, 'guidePause');
  }

  if (lang === 'en' && !guideState.overview) {
    const guideBodyEl = guidePanel.querySelector('.guide-body');
    const firstFocus = guideText.querySelector('.is-focus');
    if (guideBodyEl && firstFocus) {
      guideBodyEl.scrollTop = Math.max(0, firstFocus.offsetTop - guideBodyEl.offsetTop - 8);
    }
  }

  if (guideState.overview) {
    edgeTagEl.hidden = true;
    guideLine.visible = false;
  }
}

function startGuide(storyId, triggerEl) {
  if (!storiesValid || !startStoryId) return;
  dismissIntro();

  if (!guideState.active) {
    // 復元移動中に再開された場合は、復元を即座に完了させてから保存する
    if (camAnim && camAnim.type === 'restore') {
      camera.position.copy(camAnim.endPos);
      controls.target.copy(camAnim.endTarget);
      controls.autoRotate = autoRotateAllowed(camAnim.restoreAutoRotate);
      clearViewOffsetNow();
      camAnim = null;
      controls.update();
    }
    savedBeforeGuide = {
      camPos: camera.position.clone(),
      target: controls.target.clone(),
      autoRotate: controls.autoRotate,
      settingsOpen: controlsEl.classList.contains('settings-open'),
    };
    controlsEl.classList.remove('settings-open');
    settingsBtn.setAttribute('aria-expanded', 'false');
    guideReturnFocusEl = triggerEl ?? guideBtn;
    controls.autoRotate = false;
    autoRotateFade = null;
  }

  const wasActive = guideState.active;
  guideState = Guide.start(guideState, stories, storyId);
  // ガイド中は全ノードが物理の対象になるため、開始時に再開する
  if (!wasActive && guideState.active) wakePhysics();
  renderGuideUI();
  announceStep();
  focusCurrentStep();
  guideHeading.focus();
}

function selectGuideStory(storyId) {
  if (!storiesValid) return;
  if (!guideState.active) {
    startGuide(storyId, guideBtn);
    return;
  }
  guideState = Guide.select(guideState, stories, storyId);
  renderGuideUI();
  announceStep();
  focusCurrentStep();
}

function onGuidePrev() {
  if (!guideState.active) return;
  const prevState = guideState;
  guideState = Guide.prev(guideState, stories);
  if (guideState === prevState) return;
  renderGuideUI();
  announceStep();
  focusCurrentStep();
}

function onGuideNext() {
  if (!guideState.active) return;
  const prevState = guideState;
  guideState = Guide.next(guideState, stories);
  if (guideState === prevState) return;
  renderGuideUI();
  announceStep();
  focusCurrentStep();
}

function onGuideTogglePause() {
  if (!guideState.active) return;
  const wasOverview = guideState.overview;
  guideState = Guide.togglePause(guideState);
  renderGuideUI();
  if (wasOverview && !guideState.overview) {
    announceStep();
    focusCurrentStep();
  }
}

function onOverviewClick() {
  dismissIntro();
  if (guideState.active) {
    guideState = Guide.showOverview(guideState);
    renderGuideUI();
    moveCameraToOverview();
  } else {
    controls.autoRotate = false;
    autoRotateFade = null;
    moveCameraToOverview();
  }
}

function exitGuide() {
  if (!guideState.active) return;
  guideState = Guide.exit(guideState);
  guideTrackFocus = false;
  clearViewOffsetNow();
  renderGuideUI();
  applyTime({ suppressSpawn: true });
  wakePhysics(); // 物理の対象を通常（年代で表示中のノード）に戻す

  if (savedBeforeGuide) {
    const snap = savedBeforeGuide;
    savedBeforeGuide = null;
    controlsEl.classList.toggle('settings-open', Boolean(snap.settingsOpen));
    settingsBtn.setAttribute('aria-expanded', String(Boolean(snap.settingsOpen)));
    moveCameraTo({
      position: snap.camPos,
      target: snap.target,
      viewOffset: { x: 0, y: 0 },
    }, { type: 'restore', restoreAutoRotate: snap.autoRotate });
  }

  // 終了時のフォーカス復帰
  const target = guideReturnFocusEl;
  guideReturnFocusEl = null;
  if (target && !target.hidden && !target.disabled && target.offsetParent !== null) {
    target.focus();
  } else if (!guideBtn.disabled) {
    guideBtn.focus();
  }
}

guideBtn.addEventListener('click', () => {
  if (!storiesValid) return;
  if (guideState.active) {
    if (guideState.overview) {
      const activeTab = guidePanel.querySelector('.story-tab[aria-pressed="true"]');
      if (activeTab) activeTab.focus();
    } else {
      guideHeading.focus();
    }
    return;
  }
  startGuide(startStoryId, guideBtn);
});
overviewBtn.addEventListener('click', onOverviewClick);
for (const tab of storyTabs) {
  tab.addEventListener('click', () => selectGuideStory(tab.dataset.story));
}
guidePrev.addEventListener('click', onGuidePrev);
guidePause.addEventListener('click', onGuideTogglePause);
guideNext.addEventListener('click', onGuideNext);
guideExit.addEventListener('click', exitGuide);

// キーボード操作（ガイド中のみ）
window.addEventListener('keydown', ev => {
  if (!guideState.active) return;
  if (aboutDialog.open || epochDialog.open) return;
  const tgt = ev.target;
  if (tgt instanceof Element && tgt.closest('input, textarea, select, [contenteditable="true"]')) return;

  if (ev.key === 'ArrowLeft') {
    ev.preventDefault();
    onGuidePrev();
  } else if (ev.key === 'ArrowRight') {
    ev.preventDefault();
    onGuideNext();
  } else if (ev.key === ' ') {
    if (tgt instanceof Element && tgt.closest('button, a')) return;
    ev.preventDefault();
    onGuideTogglePause();
  } else if (ev.key === 'Escape') {
    ev.preventDefault();
    exitGuide();
  }
});

// カメラ手動操作の検知
controls.addEventListener('start', () => {
  controls.autoRotate = false;
  autoRotateFade = null;
  if (camAnim) {
    camAnim = null;
  }
  if (guideState.active && !guideState.overview) {
    guideTrackFocus = false;
    if (!guideState.paused) {
      guideState = Guide.pause(guideState);
      renderGuideUI();
    }
  }
});

// カメラ操作（OrbitControls の変化）は再描画のみ。辺の座標には触れない。
controls.addEventListener('change', invalidate);

// リサイズ・パネルサイズ変化
function resize() {
  invalidate();
  const w = Math.max(stage.clientWidth, 1);
  const h = Math.max(stage.clientHeight, 1);
  renderer.setSize(w, h);
  camera.aspect = w / h;
  guideLineMat.resolution.set(w, h);
  if (guideState.active && !guideState.overview) {
    const goal = computeStepCamera(camAnim?.endPos ?? camera.position);
    if (goal) {
      if (camAnim && camAnim.type === 'focus') {
        camAnim.endPos.copy(goal.position);
        camAnim.endTarget.copy(goal.target);
        camAnim.endOffset = { x: goal.viewOffset.x, y: goal.viewOffset.y };
        applyViewOffset(curViewOffset.x, curViewOffset.y);
      } else if (guideTrackFocus) {
        camera.position.copy(goal.position);
        controls.target.copy(goal.target);
        prevFocusMid.copy(goal.target);
        applyViewOffset(goal.viewOffset.x, goal.viewOffset.y);
      } else {
        applyViewOffset(goal.viewOffset.x, goal.viewOffset.y);
      }
    } else {
      camera.updateProjectionMatrix();
    }
  } else {
    clearViewOffsetNow();
    camera.updateProjectionMatrix();
  }
}
new ResizeObserver(resize).observe(stage);
new ResizeObserver(() => {
  if (guideState.active && !guideState.overview) resize();
}).observe(guidePanel);
resize();

// ---- Wikipedia要約 ----
const wikiCache = new Map();
let wikiSeq = 0;

function escHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}
function wikiHost(reqLang) {
  return reqLang === 'en' ? 'en.wikipedia.org' : 'ja.wikipedia.org';
}
function wikiSearchUrl(name, reqLang = lang) {
  return `https://${wikiHost(reqLang)}/w/index.php?search=${encodeURIComponent(name)}`;
}
function renderWiki(section, n, result, reqLang = lang) {
  const nt = nodeText(reqLang, n);
  if (result.status === 'found') {
    let extract = result.extract;
    if (extract.length > 320) extract = extract.slice(0, 320) + '…';
    const thumb = result.thumb
      ? `<img class="wiki-thumb" src="${escHtml(result.thumb)}" alt="">` : '';
    section.innerHTML = `<div class="wiki-head">Wikipedia</div>${thumb}
      <p class="wiki-extract">${escHtml(extract)}</p>
      <p class="wiki-links"><a href="${escHtml(result.url)}">${escHtml(t(reqLang, 'wikiRead'))}</a></p>`;
  } else if (result.status === 'notfound') {
    section.innerHTML = `<div class="wiki-head">Wikipedia</div>
      <p class="wiki-none">${escHtml(t(reqLang, 'wikiNotFound'))}</p>
      <p class="wiki-links"><a href="${escHtml(wikiSearchUrl(nt.name, reqLang))}">${escHtml(t(reqLang, 'wikiSearchLink', nt.name))}</a></p>`;
  } else {
    section.innerHTML = `<div class="wiki-head">Wikipedia</div>
      <p class="wiki-none">${escHtml(t(reqLang, 'wikiError'))}</p>
      <p class="wiki-links"><a href="${escHtml(wikiSearchUrl(nt.name, reqLang))}">${escHtml(t(reqLang, 'wikiSearchLink', nt.name))}</a></p>`;
  }
}
async function fetchWikiByTitle(title, reqLang = 'ja') {
  const host = wikiHost(reqLang);
  const api = `https://${host}/api/rest_v1/page/summary/`
    + encodeURIComponent(title.replace(/ /g, '_'));
  const res = await fetch(api);
  if (reqLang === 'en' && res.status === 404) return { status: 'notfound' };
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const json = await res.json();
  if (json && json.extract) {
    return {
      status: 'found', extract: json.extract,
      url: json.content_urls && json.content_urls.desktop
        ? json.content_urls.desktop.page
        : `https://${host}/wiki/` + encodeURIComponent(title.replace(/ /g, '_')),
      thumb: json.thumbnail ? json.thumbnail.source : null,
    };
  }
  return { status: 'notfound' };
}
// 検索の最上位が別記事でも表示してしまう事故（磔理論→死刑等）を防ぐ。
// ノード名から種別接尾辞と括弧類を落とした形と、記事題名が一致するときだけ採用する。
function wikiTitleMatches(nodeName, pageTitle) {
  const norm = (v) => String(v || '')
    .replace(/（[^）]*）$/, '')
    .replace(/[『』「」]/g, '')
    .replace(/[\s_]/g, '')
    .toLowerCase();
  const core = norm(nodeName);
  return core.length > 0 && core === norm(pageTitle);
}

async function fetchWikiBySearch(n) {
  const api = 'https://ja.wikipedia.org/w/api.php?action=query&generator=search'
    + '&gsrsearch=' + encodeURIComponent(n.name)
    + '&gsrlimit=1&prop=extracts|pageimages|info&inprop=url&exintro=1&explaintext=1'
    + '&exsentences=3&piprop=thumbnail&pithumbsize=200&format=json&origin=*';
  const res = await fetch(api);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const json = await res.json();
  const pages = json && json.query && json.query.pages
    ? Object.values(json.query.pages).sort((a, b) => (a.index ?? 99) - (b.index ?? 99)) : [];
  const page = pages[0];
  if (page && page.extract && wikiTitleMatches(n.name, page.title)) {
    return {
      status: 'found', extract: page.extract, url: page.fullurl,
      thumb: page.thumbnail ? page.thumbnail.source : null,
    };
  }
  return { status: 'notfound' };
}
async function loadWiki(n) {
  const seq = ++wikiSeq;
  const reqLang = lang;
  const cacheKey = `${reqLang}:${n.id}`;
  const section = document.getElementById('wikiSection');
  if (!section) return;
  const cached = wikiCache.get(cacheKey);
  if (cached) { renderWiki(section, n, cached, reqLang); return; }
  section.innerHTML = `<p class="wiki-loading">${escHtml(t(reqLang, 'wikiLoading'))}</p>`;
  let result;
  try {
    if (reqLang === 'en') {
      result = n.wiki_en ? await fetchWikiByTitle(n.wiki_en, 'en') : { status: 'notfound' };
    } else if (n.wiki) {
      try {
        result = await fetchWikiByTitle(n.wiki, 'ja');
      } catch {
        result = await fetchWikiBySearch(n);
      }
    } else {
      result = await fetchWikiBySearch(n);
    }
  } catch {
    result = { status: 'error' };
  }
  if (result.status !== 'error') wikiCache.set(cacheKey, result);
  if (seq !== wikiSeq || selectedId !== n.id || lang !== reqLang) return;
  const el = document.getElementById('wikiSection');
  if (el) renderWiki(el, n, result, reqLang);
}

// ---- クリックで詳細＋選択ハイライト ----
const ray = new THREE.Raycaster();
let downX = 0, downY = 0;
renderer.domElement.addEventListener('pointerdown', ev => {
  dismissIntro();
  if (ev.isPrimary) {
    downX = ev.clientX; downY = ev.clientY;
  }
});
renderer.domElement.addEventListener('wheel', dismissIntro, { passive: true });

function pickNode(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  const p = new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1,
                              -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(p, camera);
  const hits = ray.intersectObjects(
    [...nodeObjs.values()].filter(o => o.appear > 0.3 && o.group.visible).map(o => o.mesh));
  return hits.length ? hits[0].object.userData.node : null;
}
function renderDetail(n) {
  const nt = nodeText(lang, n);
  const rel = data.edges.filter(e => e.s === n.id || e.t === n.id)
    .map(e => {
      const other = byId.get(e.s === n.id ? e.t : e.s);
      const otherName = nodeText(lang, other).name;
      const basis = edgeBasis(lang, e);
      return `<li>${escHtml(t(lang, 'detailRelItem', typeLabel(lang, e.type), otherName, basis))}</li>`;
    }).join('');
  const yearLabel = formatYear(n.year, lang);
  const conf = n.yearConf ? confLabel(lang, n.yearConf) : '';
  detail.innerHTML = `<button id="detailClose" class="close-btn" aria-label="${escHtml(t(lang, 'closeBtn'))}">×</button>
    <h2>${escHtml(nt.name)}</h2>
    <p>${escHtml(nt.desc)}</p>
    ${nt.epoch ? `<p class="epoch">📖 ${escHtml(nt.epoch)}</p>` : ''}
    ${nt.nobel ? `<p class="nobel">🏅 ${escHtml(nt.nobel)}</p>` : ''}
    <p>${escHtml(t(lang, 'detailFieldLine', nt.field, groupDisplayName(lang, n.group)))}<br>
    ${escHtml(t(lang, 'detailYearLine', yearLabel, conf))}<br>${escHtml(t(lang, 'detailSourceLine', nt.source, n.id))}</p>
    <p>${escHtml(t(lang, 'detailRelHeading', Boolean(rel)))}</p><ul>${rel}</ul>
    <div id="wikiSection" class="wiki"></div>`;
  detail.classList.add('open');
  document.getElementById('detailClose').addEventListener('click', clearSelection);
}
function clearSelection() {
  selectedId = null;
  wikiSeq++;
  renderDetailDefault();
  detail.classList.remove('open');
  applyTime();
}
renderer.domElement.addEventListener('click', ev => {
  if (guideState.active) return; // ガイド中は選択・解除とも無効
  if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 5) return;
  const picked = pickNode(ev);
  if (!picked) { clearSelection(); return; }
  const n = picked;
  selectedId = n.id;
  renderDetail(n);
  loadWiki(n);
  applyTime();
});

// ---- ホバー ----
let hoverPointer = null;
let pointerButtons = 0;
let hoveredId = null;
// ホバーは移動・離脱・解除のたびに再描画を要求する（判定は描画フレーム内）
renderer.domElement.addEventListener('pointermove', ev => {
  if (ev.pointerType === 'touch') { hoverPointer = null; return; }
  hoverPointer = { clientX: ev.clientX, clientY: ev.clientY };
  pointerButtons = ev.buttons;
  if (!guideState.active) invalidate();
});
renderer.domElement.addEventListener('pointerdown', ev => {
  if (ev.pointerType === 'touch') hoverPointer = null;
  else pointerButtons = ev.buttons;
  invalidate();
});
window.addEventListener('pointerup', ev => { pointerButtons = ev.buttons; invalidate(); });
renderer.domElement.addEventListener('pointerleave', () => { hoverPointer = null; invalidate(); });
renderer.domElement.addEventListener('pointercancel', () => { hoverPointer = null; pointerButtons = 0; invalidate(); });

updatePlayBtnUI();
setupSlider();

onLangChange(nextLang => {
  lang = nextLang;
  stories = localizeStories(STORIES, lang);
  for (const n of data.nodes) {
    const o = nodeObjs.get(n.id);
    if (o) setLabelText(o.label, nodeText(lang, n).name);
  }
  renderLegend();
  updatePlayBtnUI();
  applyTime({ suppressSpawn: true }); // ラベル差し替えの再描画もここで要求される
  if (selectedId && byId.has(selectedId)) {
    const n = byId.get(selectedId);
    renderDetail(n);
    loadWiki(n);
  } else {
    renderDetailDefault();
  }
  if (guideState.active) {
    guideState = { ...guideState, elapsed: 0 };
    renderGuideUI();
    resize();
    if (guideState.overview) {
      guideLive.textContent = '';
    } else {
      announceStep();
    }
  } else {
    guideLive.textContent = '';
  }
});

// ---- 物理シミュレーション ----
const PHYS = {
  repulsion: 1500,
  cutoff: 80,
  springK: 2.4,
  restLen: 15,
  groupPull: 0.35,
  centerPull: 0.05,
  damping: 0.55,
  maxSpeed: 70,
};
const force = new Map(data.nodes.map(n => [n.id, new THREE.Vector3()]));
function physActive(n) {
  if (guideState.active) return true;
  const o = nodeObjs.get(n.id);
  return o.timeVisible || o.appear > 0.02;
}

// 座標（pos）を書き換えたノード。syncPositions はここに載ったノードだけを見る。
const movedIds = new Set();
function markMoved(id) { movedIds.add(id); }

// 収束凍結：全速度をゼロにして物理を止める。最後の移動分は当該フレームで同期・描画される。
function freezePhysics() {
  for (const v of vel.values()) v.set(0, 0, 0);
  for (const n of data.nodes) if (physActive(n)) settledIds.add(n.id);
  physicsFrozen = true;
  calmTime = 0;
  perf.mark('freeze');
  if (!reducedMotion && !frozenOnce) {
    frozenOnce = true;
    // 通常起動の自動回転は最初の凍結で終える（急に止めず、速度を落としてから止める）
    if (controls.autoRotate) autoRotateFade = { elapsed: 0 };
  }
}
// 物理の再開：連続時間をリセットし、通常時のみ凍結を解除してフレームを要求する。
// 出現やリリースで設定した速度は消さない。
function wakePhysics() {
  calmTime = 0;
  sinceWake = 0;
  if (!reducedMotion && physicsFrozen) {
    physicsFrozen = false;
    perf.mark('wake');
  }
  invalidate();
}

function spawnNode(n) {
  const p = pos.get(n.id);
  const off = new THREE.Vector3().randomDirection().multiplyScalar(Math.random() * 3);
  p.copy(off);
  markMoved(n.id);
  settledIds.delete(n.id);
  const dir = off.length() > 0.5 ? off.clone().normalize() : new THREE.Vector3().randomDirection();
  dir.add(new THREE.Vector3().randomDirection().multiplyScalar(0.6)).normalize();
  vel.get(n.id).copy(dir.multiplyScalar(18 + Math.random() * 14));
  for (const m of data.nodes) {
    if (m.id === n.id || !physActive(m)) continue;
    const q = pos.get(m.id);
    const d = q.clone().sub(p);
    const len = d.length();
    if (len > 0.01 && len < 26) vel.get(m.id).add(d.normalize().multiplyScalar((26 - len) * 0.55));
  }
}
let dragId = null;
const activeNodes = [];
// 1サブステップ積分し、対象ノードの速度制限後の最大速度を返す（対象ゼロなら 0）。
// heat は冷却係数（1 = 通常）。力に掛け、下がった分だけ減衰を強める。
function stepPhysics(dt, heat = 1) {
  perf.count('stepPhysics');
  const nodes = data.nodes;
  activeNodes.length = 0;
  for (const n of nodes) {
    force.get(n.id).set(0, 0, 0);
    if (physActive(n)) activeNodes.push(n);
  }
  for (let i = 0; i < activeNodes.length; i++) {
    const a = activeNodes[i];
    const pa = pos.get(a.id);
    const fa = force.get(a.id);
    for (let j = i + 1; j < activeNodes.length; j++) {
      const b = activeNodes[j];
      const pb = pos.get(b.id);
      const dx = pa.x - pb.x, dy = pa.y - pb.y, dz = pa.z - pb.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > PHYS.cutoff * PHYS.cutoff || d2 < 1e-6) continue;
      const s = (PHYS.repulsion / Math.max(d2, 9)) / Math.sqrt(d2);
      const fb = force.get(b.id);
      fa.x += dx * s; fa.y += dy * s; fa.z += dz * s;
      fb.x -= dx * s; fb.y -= dy * s; fb.z -= dz * s;
    }
  }
  for (const e of data.edges) {
    if (!physActive(byId.get(e.s)) || !physActive(byId.get(e.t))) continue;
    const pa = pos.get(e.s), pb = pos.get(e.t);
    const dx = pb.x - pa.x, dy = pb.y - pa.y, dz = pb.z - pa.z;
    const d = Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz), 0.01);
    const f = PHYS.springK * (d - PHYS.restLen) / d;
    const fa = force.get(e.s), fb = force.get(e.t);
    fa.x += dx * f; fa.y += dy * f; fa.z += dz * f;
    fb.x -= dx * f; fb.y -= dy * f; fb.z -= dz * f;
  }
  const dampF = Math.exp(-(PHYS.damping + (1 - heat) * FREEZE.coolExtraDamping) * dt);
  const fScale = dt * heat;
  let maxSp = 0;
  for (const n of activeNodes) {
    const p = pos.get(n.id), v = vel.get(n.id), f = force.get(n.id);
    const c = groupCenter.get(n.group);
    if (c) {
      f.x += (c.x - p.x) * PHYS.groupPull;
      f.y += (c.y - p.y) * PHYS.groupPull;
      f.z += (c.z - p.z) * PHYS.groupPull;
    }
    f.x -= p.x * PHYS.centerPull; f.y -= p.y * PHYS.centerPull; f.z -= p.z * PHYS.centerPull;
    if (n.id === dragId) { v.set(0, 0, 0); continue; }
    v.addScaledVector(f, fScale);
    v.multiplyScalar(dampF);
    let sp = v.length();
    if (sp > PHYS.maxSpeed) { v.multiplyScalar(PHYS.maxSpeed / sp); sp = PHYS.maxSpeed; }
    if (sp > maxSp) maxSp = sp;
    if (sp > 0 && dt > 0) {
      p.addScaledVector(v, dt);
      movedIds.add(n.id);
    }
  }
  return maxSp;
}

// 移動候補のうち実際に表示座標が変わったノードの group と、その端点を持つ辺だけを更新する。
// 非表示の辺にも反映して再表示時のずれを防ぐ。破線の距離属性は生成時の配列に直接書く。
const _changedIds = new Set();
function syncPositions() {
  if (movedIds.size === 0) return false;
  perf.count('syncPositions');
  _changedIds.clear();
  for (const id of movedIds) {
    const g = nodeObjs.get(id).group;
    const p = pos.get(id);
    if (!g.position.equals(p)) {
      g.position.copy(p);
      _changedIds.add(id);
    }
  }
  movedIds.clear();
  if (_changedIds.size === 0) return false;
  for (const rec of edgeObjs) {
    const e = rec.line.userData.edge;
    if (!_changedIds.has(e.s) && !_changedIds.has(e.t)) continue;
    const geo = rec.line.geometry;
    const posAttr = geo.attributes.position;
    const distAttr = geo.attributes.lineDistance ?? null;
    const { posChanged, distChanged } = writeSegment(
      posAttr.array, distAttr ? distAttr.array : null, pos.get(e.s), pos.get(e.t));
    if (posChanged) {
      posAttr.needsUpdate = true;
      geo.computeBoundingSphere();
      perf.count('edgePositionUpload');
    }
    if (distChanged) {
      distAttr.needsUpdate = true;
      perf.count('edgeDistanceUpload');
    }
  }
  return true;
}

// 初期カメラ配置（動きを減らす設定では静止配置の全点から全景を求める）
{
  const initW = Math.max(stage.clientWidth, 1);
  const initH = Math.max(stage.clientHeight, 1);
  const ov = Guide.computeOverviewCamera({
    positions: reducedMotion ? [...pos.values()] : [],
    viewport: { width: initW, height: initH, fovY: camera.fov },
  });
  camera.position.set(ov.position.x, ov.position.y, ov.position.z);
  controls.target.set(ov.target.x, ov.target.y, ov.target.z);
  controls.update();
  invalidate();
}

// 動きを減らす設定の動的切替
reducedQuery.addEventListener('change', ev => {
  reducedMotion = ev.matches;
  guideState = Guide.setReduced(guideState, reducedMotion);
  if (reducedMotion) {
    controls.autoRotate = false;
    autoRotateFade = null;
    controls.autoRotateSpeed = AUTO_ROTATE_SPEED;
    if (introOpen) {
      introEl.classList.add('intro-compact', 'intro-ready');
      introHighlightActive = true;
    }
    // まだ広がっていないノード（起動直後、または年代を進めて原点付近に出現した直後）は、
    // 静止配置か収束済みの隣接ノードの近くへ即座に置き直す。収束済みのノードは現在位置を保持する。
    const placement = reducedPlacement({
      nodes: data.nodes,
      edges: data.edges,
      positions: pos,
      settled: settledIds,
      isVisible: id => nodeObjs.get(id).timeVisible || guideState.active,
      staticPos: computeStaticLayout(),
    });
    for (const [id, p] of placement.moves) {
      pos.get(id).set(p.x, p.y, p.z);
      markMoved(id);
    }
    for (const n of data.nodes) settledIds.add(n.id);
    perf.mark(`reducedPlacement:${placement.mode}`);
    for (const v of vel.values()) v.set(0, 0, 0);
    physicsFrozen = true;
    calmTime = 0;
    for (const o of nodeObjs.values()) o.spawnLeft = 0;
    if (camAnim) {
      camera.position.copy(camAnim.endPos);
      controls.target.copy(camAnim.endTarget);
      applyViewOffset(camAnim.endOffset.x, camAnim.endOffset.y);
      if (camAnim.type === 'restore') clearViewOffsetNow();
      camAnim = null;
      controls.update();
    }
    if (guideState.active) {
      renderGuideUI();
      if (!guideState.overview) focusCurrentStep({ instant: true });
    }
    invalidate();
  } else {
    // 解除時は現在位置から通常の収束判定を再開する
    wakePhysics();
    if (guideState.active) renderGuideUI();
  }
});

// タブ非表示で描画予約を解除し、復帰時は時計をリセットして再描画する
document.addEventListener('visibilitychange', () => {
  if (document.hidden) scheduler.suspend();
  else scheduler.resume();
});

// ---- ノードのドラッグ ----
let dragPointerId = null;
let dragStartX = 0, dragStartY = 0;
let dragCandidate = null;
let dragMoved = false;
const dragPlane = new THREE.Plane();
const dragOffset = new THREE.Vector3();
const dragHit = new THREE.Vector3();
let dragSample = null;
const dragVel = new THREE.Vector3();
function dragPoint(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  const p = new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1,
                              -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(p, camera);
  return ray.ray.intersectPlane(dragPlane, dragHit) ? dragHit : null;
}
stage.addEventListener('pointerdown', ev => {
  if (guideState.active || dragPointerId !== null) return;
  const n = pickNode(ev);
  if (!n) return;
  dragPointerId = ev.pointerId;
  dragStartX = ev.clientX;
  dragStartY = ev.clientY;
  try {
    renderer.domElement.setPointerCapture(ev.pointerId);
  } catch (err) {
    // キャプチャが取れない場合も window で終了イベントを受け取る。
    console.warn('Pointer capture unavailable:', err);
  }
  dragCandidate = n.id;
  dragMoved = false;
  dragSample = null;
  dragVel.set(0, 0, 0);
  controls.enabled = false;
  controls.autoRotate = false;
  autoRotateFade = null;
  const camDir = camera.getWorldDirection(new THREE.Vector3());
  dragPlane.setFromNormalAndCoplanarPoint(camDir, pos.get(n.id));
  const hit = dragPoint(ev);
  if (hit) dragOffset.copy(pos.get(n.id)).sub(hit);
  else dragOffset.set(0, 0, 0);
}, true);
window.addEventListener('pointermove', ev => {
  if (ev.pointerId !== dragPointerId) return;
  if (!dragMoved) {
    if (Math.hypot(ev.clientX - dragStartX, ev.clientY - dragStartY) <= 5) return;
    dragMoved = true;
    dragId = dragCandidate;
    renderer.domElement.style.cursor = 'grabbing';
  }
  const hit = dragPoint(ev);
  if (!hit) return;
  const p = pos.get(dragId);
  const now = performance.now();
  const target = hit.clone().add(dragOffset);
  if (dragSample) {
    const dt = (now - dragSample.t) / 1000;
    if (dt > 0.01) dragVel.copy(target).sub(dragSample.p).divideScalar(dt);
  }
  dragSample = { p: target.clone(), t: now };
  p.lerp(target, 0.55);
  markMoved(dragId);
  // 5 px を超えて動かしたときに初めて物理を起こす（動きを減らす設定では同期のみ）
  wakePhysics();
});
function endDrag({ inertia }) {
  if (dragPointerId === null) return;
  if (dragId) {
    const v = vel.get(dragId);
    if (!inertia || reducedMotion || physicsFrozen) {
      v.set(0, 0, 0);
    } else {
      v.copy(dragVel);
      const sp = v.length();
      const cap = PHYS.maxSpeed * 1.2;
      if (sp > cap) v.multiplyScalar(cap / sp);
    }
    wakePhysics();
  }
  // 通常の pointerup に続く lostpointercapture で慣性を消さないよう先に解除する。
  const pointerId = dragPointerId;
  dragPointerId = null;
  dragId = null;
  dragCandidate = null;
  dragMoved = false;
  dragSample = null;
  controls.enabled = true;
  const canvas = renderer.domElement;
  canvas.style.cursor = '';
  if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
}
window.addEventListener('pointerup', ev => {
  if (ev.pointerId === dragPointerId) endDrag({ inertia: true });
});
function cancelDrag(ev) {
  if (ev.pointerId === dragPointerId) endDrag({ inertia: false });
}
window.addEventListener('pointercancel', cancelDrag);
renderer.domElement.addEventListener('lostpointercapture', cancelDrag);
window.addEventListener('blur', () => endDrag({ inertia: false }));

if (new URLSearchParams(location.search).has('engineDebug')) {
  window.__mapEngineDebug = Object.freeze({
    nodeScreenPos(id) {
      const point = pos.get(id)?.clone().project(camera);
      if (!point) return null;
      const r = renderer.domElement.getBoundingClientRect();
      return { x: r.left + (1 + point.x) * r.width / 2, y: r.top + (1 - point.y) * r.height / 2 };
    },
    nodeWorldPos(id) {
      const p = pos.get(id);
      return p ? { x: p.x, y: p.y, z: p.z } : null;
    },
    dragState() {
      return { candidate: dragCandidate, dragId, pointerId: dragPointerId, moved: dragMoved, controlsEnabled: controls.enabled };
    },
  });
}

// ---- ガイド描画ヘルパー（Line2・投影・遮蔽・タグ） ----
const _projVec = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _edgeDir = new THREE.Vector3();
const _startPt = new THREE.Vector3();
const _endPt = new THREE.Vector3();
const _midPt = new THREE.Vector3();
const _deltaMid = new THREE.Vector3();

function projectWorld(vec, W, H, camPos, camFwd) {
  _projVec.copy(vec).project(camera);
  const depth = (vec.x - camPos.x) * camFwd.x + (vec.y - camPos.y) * camFwd.y + (vec.z - camPos.z) * camFwd.z;
  return {
    x: (_projVec.x * 0.5 + 0.5) * W,
    y: (-_projVec.y * 0.5 + 0.5) * H,
    depth,
  };
}

function worldRadiusToPx(worldR, depth, H) {
  if (!(depth > 0.01)) return 0;
  const tanHalf = Math.tan((camera.fov * Math.PI) / 360);
  return (worldR / (depth * tanHalf)) * (H * 0.5);
}

// 線種・太さ・破線の設定（種別が変わったときだけマテリアルを更新する）
function setGuideLineStyle(type) {
  if (guideLineType === type) return;
  const st = EDGE_STYLES[type] ?? EDGE_STYLES[EDGE_DEFAULT];
  guideLineType = type;
  guideLineMat.color.setHex(st.color);
  guideLineMat.linewidth = st.guideWidth ?? 4;
  if (st.guideDash) {
    guideLineMat.dashed = true;
    guideLineMat.dashSize = st.guideDash[0];
    guideLineMat.gapSize = st.guideDash[1];
    guideLineMat.dashScale = 1;
  } else {
    guideLineMat.dashed = false;
  }
  guideLineMat.needsUpdate = true;
}

// 主役ペアの切り詰め後の線分を求め、変化した座標・距離だけを共有バッファに反映する
function updateGuideLineVerts(idA, idB) {
  const pA = pos.get(idA);
  const pB = pos.get(idB);
  const rA = nodeObjs.get(idA).baseR * 1.35;
  const rB = nodeObjs.get(idB).baseR * 1.35;
  _edgeDir.copy(pB).sub(pA);
  const fullLen = _edgeDir.length();
  if (fullLen > rA + rB + 0.05) {
    _edgeDir.divideScalar(fullLen);
    _startPt.copy(pA).addScaledVector(_edgeDir, rA);
    _endPt.copy(pB).addScaledVector(_edgeDir, -rB);
  } else {
    _startPt.copy(pA);
    _endPt.copy(pB);
  }
  // instanceStart/End は1本の InstancedInterleavedBuffer [sx,sy,sz,ex,ey,ez] を共有する。
  // 距離も [start,end] の共有バッファ。どちらも初期化時に1度だけ確保済み。
  const posBuf = guideLineGeo.attributes.instanceStart.data;
  const distBuf = guideLineGeo.attributes.instanceDistanceStart?.data ?? null;
  const { posChanged, distChanged } = writeSegment(posBuf.array, distBuf ? distBuf.array : null, _startPt, _endPt);
  if (posChanged) {
    posBuf.needsUpdate = true;
    perf.count('guidePositionUpload');
  }
  if (distChanged) {
    distBuf.needsUpdate = true;
    perf.count('guideDistanceUpload');
  }
}

function updateGuideLine(idA, idB, type) {
  setGuideLineStyle(type);
  updateGuideLineVerts(idA, idB);
  guideLine.visible = true;
}

// ---- フレーム処理（オンデマンド描画） ----
function easeOutBack(x) {
  const c1 = 1.2, c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

const INTRO_COMPACT_SEC = 2.4;
const INTRO_READY_SEC = 3.0;
const INTRO_PULSE_END_SEC = INTRO_COMPACT_SEC + 3.2; // 強調2周期の後、静止値に落ちるまで
let appearPending = true; // ノード・辺の appear が目標値に未到達、または spawnLeft が残る
let renderedOnce = false;

function introAnimating() {
  return introOpen && !reducedMotion && introElapsed <= INTRO_PULSE_END_SEC;
}
// ガイドの自動送りを待つ間だけ時計を進める（最終ステップ・停止・全景では止める）
function guideClockRunning() {
  if (!guideState.active || guideState.paused || guideState.overview) return false;
  const story = Guide.getStory(stories, guideState.storyId);
  return Boolean(story) && guideState.step < Guide.storyStepCount(story) - 1;
}
function keepAnimating() {
  return needsAnotherFrame({
    physicsRunning: !physicsFrozen,
    cameraAnimating: camAnim !== null,
    autoRotating: controls.autoRotate,
    appearPending,
    introAnimating: introAnimating(),
    guideClockRunning: guideClockRunning(),
  });
}

if (perf.enabled) {
  window.__mapPerf = {
    snapshot: () => perf.snapshot({
      scheduled: scheduler.scheduled,
      physicsFrozen,
      frozenOnce,
      calmTime,
      autoRotate: controls.autoRotate,
      reducedMotion,
      nodes: data.nodes.length,
      edges: data.edges.length,
      threshold: FREEZE.speedThreshold,
      holdSec: FREEZE.holdSec,
    }),
  };
}

frame = (rawDt, takeInvalidation) => {
  perf.count('frame');
  const dt = Math.min(rawDt, 0.05);     // 物理シミュレーション用（低FPSでも発散させない）
  const realDt = Math.min(rawDt, 0.25); // 演出・カメラ補間・自動送り用（休止・タブ復帰の初回は 0）
  let dirty = false;

  // 1. 物理更新と収束判定
  if (!physicsFrozen && dt > 0) {
    const sub = 2, sdt = dt / sub;
    const m1 = stepPhysics(sdt, coolingHeat(sinceWake + sdt));
    const m2 = stepPhysics(sdt, coolingHeat(sinceWake + dt));
    sinceWake += dt;
    perf.count('physicsMs', dt * 1000);
    perf.speed(Math.max(m1, m2));
    // ドラッグ中は起こし続ける（冷却もしない）
    if (dragId !== null) sinceWake = 0;
    const res = updateCalm(calmTime, { maxSpeeds: [m1, m2], dt, interrupted: dragId !== null });
    calmTime = res.calm;
    if (res.freeze) freezePhysics();
  }
  // 座標が変わったノードと辺だけを同期（凍結したフレームの最後の移動分もここで反映）
  if (syncPositions()) { dirty = true; perf.count('dirty.sync'); }

  // 2. 起動導入タイマー（通常モード）
  if (introAnimating()) {
    dirty = true;
    perf.count('dirty.intro');
    introElapsed += realDt;
    if (introElapsed >= INTRO_COMPACT_SEC && !introEl.classList.contains('intro-compact')) {
      introEl.classList.add('intro-compact');
      introHighlightActive = true;
    }
    if (introElapsed >= INTRO_READY_SEC && !introEl.classList.contains('intro-ready')) {
      introEl.classList.add('intro-ready');
    }
  }

  // 3. ガイド自動送り（時計だけ進むフレームは描画しない）
  if (guideClockRunning()) {
    const prevStep = guideState.step;
    guideState = Guide.tick(guideState, stories, realDt);
    if (guideState.step !== prevStep) {
      renderGuideUI();
      announceStep();
      focusCurrentStep();
    }
  }

  // 4. カメラ補間・追従・自動回転
  const inGuideFocus = guideState.active && !guideState.overview;
  const inGuideOverview = guideState.active && guideState.overview;
  const activeCur = inGuideFocus ? getActiveStoryAndStep() : null;

  if (camAnim) {
    dirty = true;
    perf.count('dirty.camAnim');
    if (camAnim.type === 'focus' && activeCur) {
      const updated = computeStepCamera(camAnim.endPos);
      if (updated) {
        camAnim.endPos.copy(updated.position);
        camAnim.endTarget.copy(updated.target);
        camAnim.endOffset = { x: updated.viewOffset.x, y: updated.viewOffset.y };
      }
    }
    camAnim.elapsed += realDt;
    const rawT = camAnim.duration > 0 ? Math.min(camAnim.elapsed / camAnim.duration, 1) : 1;
    const t = Guide.easeInOutCubic(rawT);
    camera.position.lerpVectors(camAnim.startPos, camAnim.endPos, t);
    controls.target.lerpVectors(camAnim.startTarget, camAnim.endTarget, t);
    const ox = camAnim.startOffset.x + (camAnim.endOffset.x - camAnim.startOffset.x) * t;
    const oy = camAnim.startOffset.y + (camAnim.endOffset.y - camAnim.startOffset.y) * t;
    applyViewOffset(ox, oy);
    if (rawT >= 1) {
      const finished = camAnim;
      camAnim = null;
      if (finished.type === 'focus' && activeCur) {
        prevFocusMid.copy(pos.get(activeCur.idA)).add(pos.get(activeCur.idB)).multiplyScalar(0.5);
      } else if (finished.type === 'restore') {
        clearViewOffsetNow();
        controls.autoRotate = autoRotateAllowed(finished.restoreAutoRotate);
      }
    }
  } else if (inGuideFocus && guideTrackFocus && activeCur) {
    _midPt.copy(pos.get(activeCur.idA)).add(pos.get(activeCur.idB)).multiplyScalar(0.5);
    _deltaMid.copy(_midPt).sub(prevFocusMid);
    if (_deltaMid.lengthSq() > 1e-10) {
      camera.position.add(_deltaMid);
      controls.target.add(_deltaMid);
      prevFocusMid.copy(_midPt);
      dirty = true;
      perf.count('dirty.track');
    }
  }

  if (autoRotateFade) {
    autoRotateFade.elapsed += realDt;
    const ft = Math.min(autoRotateFade.elapsed / AUTO_ROTATE_FADE_SEC, 1);
    controls.autoRotateSpeed = AUTO_ROTATE_SPEED * (1 - ft);
    if (ft >= 1) {
      controls.autoRotate = false;
      controls.autoRotateSpeed = AUTO_ROTATE_SPEED;
      autoRotateFade = null;
    }
  }
  if (controls.update()) { dirty = true; perf.count('dirty.controls'); }
  camera.updateMatrixWorld();

  // ここまでに届いた再描画要求は当該描画にまとめる
  if (takeInvalidation()) { dirty = true; perf.count('dirty.invalidate'); }
  if (appearPending) { dirty = true; perf.count('dirty.appear'); }
  if (!dirty) return keepAnimating();

  // 5. ホバー判定（ガイド中は抑止）
  if (guideState.active) {
    hoveredId = null;
  } else if (dragId) {
    hoveredId = dragId;
  } else if (pointerButtons !== 0 || !hoverPointer) {
    hoveredId = null;
  } else {
    hoveredId = pickNode(hoverPointer)?.id ?? null;
  }

  // 6. 焦点表示時の主役スクリーン領域（手前遮蔽判定 & エッジタグ位置用）
  const W = Math.max(stage.clientWidth, 1);
  const H = Math.max(stage.clientHeight, 1);
  let focusInfo = null;

  if (inGuideFocus && activeCur) {
    const { idA, idB, edge, story, step } = activeCur;
    const type = edge?.type ?? story.edgeTypes[step];
    updateGuideLine(idA, idB, type);

    camera.getWorldDirection(_camDir);
    const camPos = camera.position;

    const projNodes = [idA, idB].map(id => {
      const o = nodeObjs.get(id);
      const p = pos.get(id);
      const boost = 1.35;
      const worldR = o.baseR * boost;
      const sp = projectWorld(p, W, H, camPos, _camDir);
      const pxR = worldRadiusToPx(worldR, sp.depth, H);

      const labelWorld = _projVec.set(p.x, p.y + worldR + 1.5, p.z).clone();
      const lp = projectWorld(labelWorld, W, H, camPos, _camDir);
      const lw = worldRadiusToPx(o.label.scale.x * 0.5, lp.depth, H);
      const lh = worldRadiusToPx(o.label.scale.y * 0.5, lp.depth, H);
      const labelRect = {
        left: lp.x - lw - 4,
        right: lp.x + lw + 4,
        top: lp.y - lh - 4,
        bottom: lp.y + lh + 4,
      };
      return { id, x: sp.x, y: sp.y, r: Math.max(pxR, 8), depth: sp.depth, labelRect };
    });

    focusInfo = {
      nodes: projNodes,
      edge: {
        ax: projNodes[0].x, ay: projNodes[0].y, depthA: projNodes[0].depth,
        bx: projNodes[1].x, by: projNodes[1].y, depthB: projNodes[1].depth,
        halfWidth: 6,
      },
    };

    // #edgeTag の配置
    edgeTagEl.hidden = false;
    const inset = measureFocusInset();
    const tagRect = edgeTagEl.getBoundingClientRect();
    const tagPos = Guide.computeEdgeTagPos({
      ax: projNodes[0].x, ay: projNodes[0].y,
      bx: projNodes[1].x, by: projNodes[1].y,
      labelRects: projNodes.map(n => n.labelRect),
      tagWidth: tagRect.width || 96,
      tagHeight: tagRect.height || 26,
      bounds: { left: inset.left, right: W - inset.right, top: inset.top, bottom: H - inset.bottom },
    });
    edgeTagEl.style.left = `${tagPos.x}px`;
    edgeTagEl.style.top = `${tagPos.y}px`;
  } else {
    guideLine.visible = false;
    edgeTagEl.hidden = true;
  }

  // 導入ハイライト強度（0..1）
  let introPulse = 0;
  if (introHighlightId !== null && introHighlightActive && !guideState.active && !selectedId) {
    if (reducedMotion) {
      introPulse = 1;
    } else {
      const pt = introElapsed - 2.4;
      if (pt >= 0 && pt <= 3.2) {
        // 1.6秒周期でゆっくり2回明滅（0.625 Hz）
        introPulse = 0.5 - 0.5 * Math.cos(Math.PI * 2 * (pt / 1.6));
      } else if (pt > 3.2) {
        introPulse = 0.35; // 2回強めた後は穏やかに静止強調
      }
    }
  }

  // 7. ノード描画更新
  const k = 1 - Math.exp(-dt * 5.5);
  const camPos = camera.position;
  camera.getWorldDirection(_camDir);
  let pendingNext = false;
  let activeSetChanged = false;

  for (const [id, o] of nodeObjs) {
    const target = guideState.active ? 1 : (o.timeVisible ? 1 : 0);
    const wasActive = o.appear > 0.02;
    if (reducedMotion) {
      o.appear = target;
    } else {
      o.appear += (target - o.appear) * k;
      if (Math.abs(target - o.appear) < 0.005) o.appear = target;
    }
    // 退場中のノードが物理の対象の境界（appear 0.02）を下回ったら収束判定をやり直す
    if (!o.timeVisible && wasActive !== (o.appear > 0.02)) activeSetChanged = true;
    const vis = o.appear > 0.01;
    o.spawnLeft = Math.max(o.spawnLeft - dt, 0);
    if (o.appear !== target || o.spawnLeft > 0) pendingNext = true;

    if (inGuideFocus && activeCur) {
      const isProtag = id === activeCur.idA || id === activeCur.idB;
      if (isProtag) {
        o.group.visible = vis;
        o.label.visible = vis;
        const boost = 1.35;
        const scaleCurve = reducedMotion ? 1 : easeOutBack(Math.min(o.appear, 1));
        o.mesh.scale.setScalar(Math.max(o.baseR * scaleCurve * boost, 0.0001));
        o.mesh.material.opacity = o.appear;
        o.mesh.material.emissiveIntensity = 0.65;
        if (o.glow) o.glow.material.opacity = 0.55 * o.appear;
        o.label.position.y = o.baseR * boost + 1.5;
        o.label.material.opacity = LABEL.full * o.appear;
        o.label.material.depthTest = false;
        o.label.renderOrder = 2;
      } else {
        let occluded = false;
        if (vis && focusInfo) {
          const sp = projectWorld(pos.get(id), W, H, camPos, _camDir);
          const pxR = Math.max(worldRadiusToPx(o.baseR * (o.glow ? 1.8 : 1.15), sp.depth, H), 8);
          occluded = Guide.isOccludingNode({ x: sp.x, y: sp.y, r: pxR, depth: sp.depth }, focusInfo);
        }
        o.group.visible = vis && !occluded;
        o.label.visible = false;
        if (o.group.visible) {
          const scaleCurve = reducedMotion ? 1 : easeOutBack(Math.min(o.appear, 1));
          o.mesh.scale.setScalar(Math.max(o.baseR * scaleCurve, 0.0001));
          o.mesh.material.opacity = 0.08 * o.appear;
          o.mesh.material.emissiveIntensity = 0.1;
          if (o.glow) o.glow.material.opacity = 0.04 * o.appear;
        }
        o.label.material.opacity = 0;
        o.label.material.depthTest = true;
        o.label.renderOrder = 0;
      }
    } else if (inGuideOverview) {
      o.group.visible = vis;
      o.label.visible = vis;
      if (vis) {
        const scaleCurve = reducedMotion ? 1 : easeOutBack(Math.min(o.appear, 1));
        o.mesh.scale.setScalar(Math.max(o.baseR * scaleCurve, 0.0001));
        o.mesh.material.opacity = o.appear;
        o.mesh.material.emissiveIntensity = 0.22;
        if (o.glow) o.glow.material.opacity = 0.5 * o.appear;
        o.label.position.y = o.baseR + 1.5;
        o.label.material.opacity = labelOpacity({
          major: o.major, deg: o.deg, dist: camera.position.distanceTo(o.group.position),
          dim: 1, appear: o.appear, emphasis: 0,
        });
        o.label.material.depthTest = true;
        o.label.renderOrder = 0;
      } else {
        o.label.material.opacity = 0;
        o.label.material.depthTest = true;
        o.label.renderOrder = 0;
      }
    } else {
      // 通常表示（origin/main と同じ規則 + 導入の強調）
      o.group.visible = vis;
      o.label.visible = vis;
      if (vis) {
        const isIntroHighlight = id === introHighlightId && introPulse > 0;
        const boost = id === selectedId ? 1.45 : (isIntroHighlight ? 1 + 0.25 * introPulse : 1);
        const scaleCurve = reducedMotion ? 1 : easeOutBack(Math.min(o.appear, 1));
        o.mesh.scale.setScalar(Math.max(o.baseR * scaleCurve * boost, 0.0001));
        o.mesh.material.opacity = o.appear * o.dim;
        o.mesh.material.emissiveIntensity = id === selectedId
          ? 0.75
          : (isIntroHighlight ? 0.22 + 0.58 * introPulse : 0.22);
        if (o.glow) {
          o.glow.material.opacity = (isIntroHighlight ? 0.5 + 0.35 * introPulse : 0.5) * o.appear * o.dim;
        }
        const hovered = id === hoveredId, selected = id === selectedId;
        o.label.position.y = o.baseR * boost + 1.5;
        const baseEmph = labelEmphasis({ hovered, selected, searchHit: o.searchHit, spawnLeft: o.spawnLeft });
        const emph = isIntroHighlight ? Math.max(baseEmph, introPulse) : baseEmph;
        o.label.material.opacity = labelOpacity({
          major: o.major, deg: o.deg, dist: camera.position.distanceTo(o.group.position),
          dim: o.dim, appear: o.appear, emphasis: emph,
        });
        o.label.material.depthTest = !(hovered || selected || o.searchHit || (isIntroHighlight && introPulse > 0.3));
        o.label.renderOrder = hovered || selected ? 2 : (o.searchHit || isIntroHighlight ? 1 : 0);
      } else {
        o.label.material.opacity = 0;
        o.label.material.depthTest = true;
        o.label.renderOrder = 0;
      }
    }
  }

  // 8. エッジ描画更新
  let passedPairs = null;
  if (inGuideFocus && activeCur) {
    passedPairs = new Set();
    for (let i = 0; i < activeCur.step; i++) {
      const a = activeCur.story.nodeIds[i];
      const b = activeCur.story.nodeIds[i + 1];
      passedPairs.add(`${a}|${b}`);
      passedPairs.add(`${b}|${a}`);
    }
  }

  for (const rec of edgeObjs) {
    const e = rec.line.userData.edge;
    const target = guideState.active ? 1 : (rec.timeVisible ? 1 : 0);
    if (reducedMotion) {
      rec.appear = target;
    } else {
      rec.appear += (target - rec.appear) * k;
      if (Math.abs(target - rec.appear) < 0.005) rec.appear = target;
    }
    if (rec.appear !== target) pendingNext = true;
    const st = EDGE_STYLES[e.type] ?? EDGE_STYLES[EDGE_DEFAULT];
    const vis = rec.appear > 0.01;

    if (inGuideFocus && activeCur) {
      const isActiveEdge = (e.s === activeCur.idA && e.t === activeCur.idB)
        || (e.s === activeCur.idB && e.t === activeCur.idA);
      if (isActiveEdge) {
        rec.line.visible = false;
      } else if (passedPairs.has(`${e.s}|${e.t}`)) {
        rec.line.visible = vis;
        rec.line.material.opacity = 0.3 * rec.appear;
      } else {
        rec.line.visible = vis;
        rec.line.material.opacity = 0.035 * rec.appear;
      }
    } else if (inGuideOverview) {
      rec.line.visible = vis;
      rec.line.material.opacity = Math.min(st.opacity * rec.appear, 1);
    } else {
      rec.line.visible = vis;
      rec.line.material.opacity = Math.min(st.opacity * rec.appear * rec.dim, 1);
    }
  }

  appearPending = pendingNext;
  if (activeSetChanged && !guideState.active) wakePhysics();

  renderer.render(scene, camera);
  perf.count('render');
  if (!renderedOnce) {
    renderedOnce = true;
    perf.mark('firstRender');
  }
  return keepAnimating();
};
