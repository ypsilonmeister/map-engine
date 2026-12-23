import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LABEL, LABEL_MIN_OPACITY, isMajor, labelEmphasis, labelOpacity } from './label_opacity.js';
import { GROUP_COLORS, EDGE_STYLES, THEME, hexColor, applyPalette, applyTheme } from './map_style.js';
import { createEdgeBatch, applyBrokenShader } from './edge_batch.js';
import { resolveBrokenEdges } from './broken_edges.js';
import { edgeAlphas, EDGE_WIDTH_DEFAULT, resolveNormalAlphaScale } from './edge_style.js';
import { layoutLabels, createLabelStore, labelScale, labelTier, createReleaseMemory, createLineageLabelMemory, forcesSearchHits, TIER } from './label_layout.js';
import {
  resolveLineageTypes, hasLineageEdge, lineagePaths, createLineageView, rebuildLineageView, advanceLineage,
  lineageNeedsFrame, lineageNodeFactor, lineageLevel, lineageEdgeAlphas, LINEAGE_EDGE_DIM, LINEAGE_EDGE_EMPHASIS_DIM, LINEAGE_STRINGS,
} from './lineage.js';
import * as CONFIG from '../config.js';
import { presentGroups, spiralPoints, clusterCenters, CLUSTER_SPACING } from './layout.js';
import { mapFilterEnabled, mapFilterCoefficients, mapFilterEdgeFactor, composeDimFactor, legendGroupDimmed, MAP_FILTER_STRINGS } from './unified_filter.js';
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
import * as EpochAuto from './epoch_auto.js';
import { epochCameraGoal, shouldMoveCamera, isCenterOffscreen, shouldRefitEpoch, shouldCancelAnimOnEpochClose } from './epoch_camera.js';
import {
  reducePulse, advancePulse, pulseGain, pulseNeedsFrame, nodeOverride, edgeOverride,
} from './epoch_pulse.js';
import { focusEnabled, focusKeepSet, stepFocusLevel, focusNeedsFrame, focusFactor } from './focus_dim.js';
import {
  BLOOM, bloomSchedule, initBloom, reduceBloom, leftWaiting, bloomAlpha, bloomNeedsFrame, bloomStorageKey,
} from './bloom.js';
import { EDGE_FLOW, flowEdges, writeFlow, advanceFlow, flowNeedsFrame } from './edge_flow.js';
import { eraNodeColors } from './era_shade.js';
import { resolveMaterial } from './node_material.js';
import {
  NODE_SHAPES, FACE_TILT, SHAPE_STRINGS, resolveTypeShapes, assignShapes, shapeLegendRows, shapeIcon, pickSphere,
} from './node_shape.js';
import {
  resolveBackgroundTexture, loadTextureImage, gpuBytes, bgTextureEnabled,
} from './background_texture.js';
import { resolveUiCss, uiCssEnabled, attachUiCss } from './ui_css.js';
import { createViewMode, toggleViewMode, stepViewMode, targetZScale, VIEW_MODE_STRINGS } from './view_mode.js';
import {
  HIST, HIST_STRINGS, histBinCount, yearHistogram, binAtX, centroid, histVisible, easeOutCubic,
} from './year_hist.js';
import { getLang, onLangChange } from './lang.js';
import {
  STATE_STRINGS, BOOKMARK_NAME_MAX, makeState, parseStateFragment, buildStateUrl, restoreView, restoreYear,
  bookmarkStorageKey, parseBookmarks, normalizeBookmarkName, addBookmark, removeBookmark,
} from './state_url.js';
import {
  FREEZE,
  coolingHeat,
  updateCalm,
  needsAnotherFrame,
  createFrameScheduler,
  staticLayout,
  bakedPositions,
  reducedPlacement,
  writeSegment,
  createPerf,
} from './physics_freeze.js';
import {
  computeSheetOffsetY, followOffset, sheetTopInCanvas, fullSheetMaxHeight, nextSheetStage, SHEET_STRINGS,
} from './sheet_offset.js';
import { QUALITY_TIERS, createQualityController, frameSampleGate, qualityMode } from './quality_auto.js';
import { CROSS_MAP_STRINGS, reduceFragment, resolveCrossMapLink } from './cross_map.js';
import { createCommonNodeLoader, peerSlugs, resolveCommonLinks } from './common_nodes.js';
import { SOURCE_LINK_STRINGS } from './source_link.js';
import { PAIR_COMPARE_STRINGS, pairCompareTap, pairPanelHtml } from './pair_compare.js';
import {
  POSTER_STRINGS, buildLegendSections, yearRange, posterScale, layoutPoster, drawPosterOps, posterFileName,
} from './poster.js';
import {
  EDGE_PICK, tolerancePx, nodeGuardPx, clipSegmentNear, nodeBlocks, pickEdge, edgePickable, basisView,
} from './edge_pick.js';
import { createEdgeCard, EDGE_CARD_STRINGS } from './edge_card.js';
import {
  STORAGE_KEY,
  t,
  tOr,
  typeLabel,
  groupDisplayName,
  confLabel,
  nodeText,
  edgeBasis,
  sourceLabel,
  localizeStories,
} from './i18n.js';

const MAX_PIXEL_RATIO = 2;
const data = await (await fetch('data.json')).json();
applyPalette(data.palette);
applyTheme(data.palette?.theme);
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

// 2D/3D 切替ボタン（設定ボタンの左へ差し込む）
const viewModeBtn = document.createElement('button');
viewModeBtn.type = 'button';
viewModeBtn.id = 'viewModeBtn';
settingsBtn.before(viewModeBtn);
let viewMode = createViewMode();
// 2D表示中は各ノードの z を「本来の z × 圧縮率」に固定する（id → 本来の z）。
// 物理は平面内だけを解く: 潰れた座標で3次元の力を計算すると、近接ノードの
// 反発が z 方向へ逃げてレイアウトが膨らむため、z は毎フレーム固定し直す
let viewBaseZ = null;
function renderViewModeBtn() {
  const key = viewMode.mode === '2d' ? 'to3d' : 'to2d';
  viewModeBtn.textContent = tOr(lang, key, VIEW_MODE_STRINGS[lang][key]);
  viewModeBtn.setAttribute('aria-pressed', String(viewMode.mode === '2d'));
}
viewModeBtn.addEventListener('click', () => {
  dismissIntro();
  clearHistHighlight();
  if (viewMode.mode !== '2d') {
    // 2Dへ入る: 現在の z を「本来の z」として控える（遷移中なら現在値で割って戻す）
    const s = viewMode.zScale;
    viewBaseZ = new Map([...pos].map(([id, p]) => [id, p.z / s]));
  }
  viewMode = toggleViewMode(viewMode);
  renderViewModeBtn();
  if (viewMode.mode === '2d') {
    // 圧縮後の形に合わせて、正面寄りの視点から全体が収まる位置へ
    controls.autoRotate = false;
    autoRotateFade = null;
    cameraMode = Guide.nextCameraMode(cameraMode, guideState.active ? 'guide-overview' : 'overview').mode;
    guideTrackFocus = false;
    clearViewOffsetNow();
    const ratio = targetZScale('2d') / viewMode.zScale;
    const pts = fitPoints().map(p => ({ ...p, z: p.z * ratio }));
    const fit = Guide.computeFitCamera({
      points: pts, viewport: fitViewport(), direction: new THREE.Vector3(0, 0.3, 1),
    });
    moveCameraTo({
      position: toVec(fit.position),
      target: toVec(fit.target),
      viewOffset: { x: 0, y: 0 },
    }, { type: 'overview' });
  }
  invalidate();
});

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
// 統合ビュー（config の CLUSTER_KEY 宣言時）は、分野でなく所属（例: 地図）でクラスタ中心を作る
const clusterKeyOf = n => (CONFIG.CLUSTER_KEY ? (n[CONFIG.CLUSTER_KEY] ?? n.group) : n.group);
const groupCenter = new Map();
{
  const counts = new Map();
  for (const n of data.nodes) {
    const k = clusterKeyOf(n);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const keys = CONFIG.CLUSTER_KEY ? [...counts.keys()] : groupNames;
  const centers = clusterCenters(keys, counts, { scaleToFit: Boolean(CONFIG.CLUSTER_KEY), spacing: CONFIG.CLUSTER_KEY ? CLUSTER_SPACING : 7 });
  for (const [k, c] of centers) groupCenter.set(k, new THREE.Vector3(c.x, c.y, c.z));
  if (!CONFIG.CLUSTER_KEY) {
    for (const g of groupNames) {
      if (GROUP_COLORS[g] == null || CONFIG.GROUP_LABELS[g] == null) {
        console.warn('Missing group color or label:', g);
      }
    }
  }
}
function computeStaticLayout() {
  return CONFIG.CLUSTER_KEY
    ? staticLayout(data.nodes, groupCenter, { keyOf: n => (groupCenter.has(clusterKeyOf(n)) ? clusterKeyOf(n) : null) })
    : staticLayout(data.nodes, groupCenter);
}
const pos = new Map();
let bakedStart = false;
{
  // 動きを減らす設定では、同期の1,200ステップの代わりに O(N) の分野別静止配置で始める
  // 焼き込み座標（全ノードに x/y/z がある場合）があれば、それを初期配置として凍結状態で始める
  const t0 = performance.now();
  const baked = bakedPositions(data.nodes);
  const initial = baked ?? (reducedMotion ? computeStaticLayout() : null);
  if (baked) { bakedStart = true; physicsFrozen = true; }
  if (initial) {
    perf.count('layoutMs', performance.now() - t0);
    for (const id of initial.keys()) settledIds.add(id); // 静止配置は広がった配置として扱う
  }
  for (const n of data.nodes) {
    const p = initial?.get(n.id);
    if (p) {
      pos.set(n.id, new THREE.Vector3(p.x, p.y, p.z));
    } else if (CONFIG.CLUSTER_KEY && groupCenter.has(clusterKeyOf(n))) {
      // クラスタモードの初期配置は、自クラスタ中心の周りから始める
      const c = groupCenter.get(clusterKeyOf(n));
      const off = new THREE.Vector3().randomDirection().multiplyScalar(Math.random() * 3);
      pos.set(n.id, new THREE.Vector3(c.x + off.x, c.y + off.y, c.z + off.z));
    } else {
      pos.set(n.id, new THREE.Vector3().randomDirection().multiplyScalar(Math.random() * 3));
    }
  }
}
const vel = new Map(data.nodes.map(n => [n.id, new THREE.Vector3()]));

// ---- シーン ----
// 背景の質感がある地図だけキャンバスを透明にし、背景色と質感は DOM 層（#stage 側）が持つ（毎フレームの全画面描画を避ける）
const bgTextureCfg = bgTextureEnabled(location.search)
  ? resolveBackgroundTexture(CONFIG.BACKGROUND_TEXTURE) : { value: null, reason: null };
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: Boolean(bgTextureCfg.value) });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
// 描画品質の自動調整（?quality=off／0〜3 は計測用の固定）
const quality = createQualityController({
  dpr: window.devicePixelRatio || 1,
  mode: qualityMode(new URLSearchParams(location.search).get('quality')),
});
let appliedTier = null;  // 描画に反映済みの段階
let glowQuality = quality.settings.glow ? 1 : 0; // グローの不透明度に掛ける（フェード用）
let prevRendered = false; // 直前の rAF フレームで描画したか
let spinSpeed = 0;        // 計測用の一定速度回転（rad/s、?engineDebug のみ）
stage.appendChild(renderer.domElement);
// WebGL コンテキストが復旧したら（休止中でも）入力なしで描き直す。物理は起こさない。
renderer.domElement.addEventListener('webglcontextrestored', () => {
  perf.mark('contextRestored');
  invalidate();
});
const scene = new THREE.Scene();
if (bgTextureCfg.value) {
  // THEME.background は数値（0x070a14）なので、CSS 色文字列へ変換してから渡す
  stage.style.backgroundColor = hexColor(THEME.background);
  renderer.setClearColor(0x000000, 0);
} else {
  scene.background = new THREE.Color(THEME.background);
}
scene.fog = new THREE.FogExp2(THEME.background, 0.0013);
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
// 断絶の辺が主役のときに差し替える材質（初めて必要になったときに作る）
let guideBrokenMat = null;

// ライティング（立体感）
scene.add(new THREE.AmbientLight(0x8899bb, 0.55));
const keyLight = new THREE.DirectionalLight(0xffffff, 1.6);
keyLight.position.set(80, 120, 60);
scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0x6ea8ff, 0.7);
rimLight.position.set(-90, -40, -80);
scene.add(rimLight);

// 星空（テーマで stars: null なら出さない）
if (THEME.stars !== null) {
  const starCount = 1600;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(500 + Math.random() * 900);
    starPos.set([v.x, v.y, v.z], i * 3);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
    color: THEME.stars, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.75, fog: false,
  }));
  scene.add(stars);
}

// ---- 背景の質感（絵柄・不透明度・タイル寸法は地図側 config.js の BACKGROUND_TEXTURE） ----
// 静止した質感なので WebGL では描かず、キャンバスの奥の DOM 層に1枚置く（フレームごとの再描画は不要）。
const bgTexture = { layer: null };
function setupBackgroundTexture() {
  const { value: cfg, reason } = bgTextureCfg;
  if (reason) console.warn('Invalid BACKGROUND_TEXTURE:', reason);
  if (!cfg) return;
  loadTextureImage(cfg)
    .then(({ blob, width, height }) => {
      const layer = document.createElement('div');
      layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;'
        + `background-image:url("${URL.createObjectURL(blob)}");background-size:${cfg.tile}px ${cfg.tile}px;`
        + `background-repeat:repeat;opacity:${cfg.opacity}`;
      stage.insertBefore(layer, renderer.domElement);
      renderer.domElement.style.position = 'relative';
      Object.assign(bgTexture, { layer, blob, tile: cfg.tile, opacity: cfg.opacity, width, height });
    })
    .catch(err => console.warn('BACKGROUND_TEXTURE not used:', err.message));
}
setupBackgroundTexture();
// ---- 背景の質感ここまで ----

// ---- 地図側 UI CSS（Issue #49。ファイル名は地図側 config.js の UI_CSS。宣言が無ければ何もしない） ----
// engine/style.css の後ろに <link> を1つ足すだけ（起動時1回・フレーム処理なし）。
{
  const { value, reason } = uiCssEnabled(location.search)
    ? resolveUiCss(CONFIG.UI_CSS) : { value: null, reason: null };
  if (reason) console.warn('Invalid UI_CSS:', reason);
  if (value) attachUiCss(value);
}
// ---- 地図側 UI CSS ここまで ----

// 文字寸法はテクスチャと別に持つ（衝突判定・タグ配置・カメラの fit はテクスチャ無しで行う）
const LABEL_FONT = '28px sans-serif';
const LABEL_TEX_SCALE = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO) < 1.5 ? 1 : 1.5;
const measureCtx = document.createElement('canvas').getContext('2d');
const labelMetrics = new Map(); // id -> { w, h }（等倍のワールド寸法）
function updateLabelMetrics() {
  measureCtx.font = LABEL_FONT;
  for (const n of data.nodes) {
    const px = Math.ceil(measureCtx.measureText(nodeText(lang, n).name).width) + 16;
    labelMetrics.set(n.id, { w: px / 14, h: 40 / 14 });
  }
}
updateLabelMetrics();

function createLabelTexture(text) {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  ctx.font = LABEL_FONT;
  const width = Math.ceil(ctx.measureText(text).width) + 16;
  c.width = Math.ceil(width * LABEL_TEX_SCALE);
  c.height = Math.ceil(40 * LABEL_TEX_SCALE);
  const g = c.getContext('2d');
  g.scale(c.width / width, c.height / 40);
  g.font = LABEL_FONT;
  g.fillStyle = '#e8eaf2';
  g.textBaseline = 'middle';
  g.shadowColor = 'rgba(0,0,0,0.85)';
  g.shadowBlur = 6 * LABEL_TEX_SCALE;
  g.fillText(text, 8, 21);
  const tex = new THREE.CanvasTexture(c);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

// テクスチャを持たない間のスプライトは非表示で、この1x1を指す
const blankTex = new THREE.DataTexture(new Uint8Array(4), 1, 1);
blankTex.needsUpdate = true;

function makeLabel() {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: blankTex, transparent: true, opacity: 0, depthWrite: false }));
  sp.visible = false;
  return sp;
}

// ノードの材質（palette.json の material。指定なし・未知の名前は現行の見た目）
const { name: materialName, value: material, reason: materialReason } = resolveMaterial(data.palette?.material);
if (materialReason) console.warn('Invalid palette material:', materialReason);

function makeGlowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, alpha] of material.glowStops) grad.addColorStop(at, `rgba(255,255,255,${alpha})`);
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
const glowTex = makeGlowTexture();

// ノード
// 年代の明暗: 球と脇役の点の色を、分野色の明度だけ年の順位で変えて初期化時に決める（false で無効）
const nodeColor = CONFIG.ERA_SHADE === false
  ? new Map(data.nodes.map(n => [n.id, GROUP_COLORS[n.group] ?? 0xffffff]))
  : eraNodeColors(data.nodes, GROUP_COLORS, { ...CONFIG.ERA_SHADE, background: hexColor(THEME.background) });
const nodeObjs = new Map();
const sphereKey = ([w, h]) => `${w}x${h}`;
const sphereGeos = new Map(QUALITY_TIERS.map(q => [sphereKey(q.sphere), new THREE.SphereGeometry(1, ...q.sphere)]));
const sphereGeo = sphereGeos.get(sphereKey(quality.settings.sphere));
// ノードの形（Issue #27。割り当ては地図側 config.js の TYPE_SHAPES / NODE_TYPE_OF。宣言が無ければ全部球）
const typeShapes = resolveTypeShapes(CONFIG.TYPE_SHAPES, CONFIG.NODE_TYPE_OF);
for (const w of typeShapes.warnings) console.warn(w);
const { shapes: nodeShapes, failure: shapeFailure } = assignShapes(data.nodes, typeShapes);
if (shapeFailure) console.warn(shapeFailure);
const shapeGeos = new Map(Object.entries(NODE_SHAPES)
  .filter(([, d]) => d.geometry)
  .map(([name, d]) => [name, new THREE[d.geometry](...d.args)]));
const faceTilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(FACE_TILT.x, FACE_TILT.y, 0));
const faceMeshes = []; // カメラに向ける平たい形
for (const n of data.nodes) {
  const deg = degree.get(n.id) ?? 0;
  const baseR = 1.0 + Math.sqrt(deg) * 0.5;
  const color = nodeColor.get(n.id);
  const grp = new THREE.Group();
  grp.position.copy(pos.get(n.id));
  const mat = new THREE.MeshStandardMaterial({
    color, roughness: material.roughness, metalness: material.metalness, flatShading: material.flatShading,
    emissive: color, emissiveIntensity: 0.22, transparent: true, opacity: 0,
  });
  mat.emissive.multiplyScalar(material.emissive);
  const { shape } = nodeShapes.get(n.id);
  const m = new THREE.Mesh(shapeGeos.get(shape) ?? sphereGeo, mat);
  if (NODE_SHAPES[shape].faceCamera) faceMeshes.push(m);
  m.scale.setScalar(0.0001);
  m.userData.node = n;
  grp.add(m);
  const label = makeLabel();
  label.position.set(0, baseR + 1.5, 0);
  grp.add(label);
  let glow = null;
  if (deg >= 6) {
    glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: GROUP_COLORS[n.group] ?? 0xffffff, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    glow.material.color.multiplyScalar(material.glow); // 加算合成なので色の倍率がハローの強さになる
    glow.scale.setScalar(baseR * 6.5);
    glow.visible = glowQuality > 0;
    grp.add(glow);
  }
  grp.visible = false;
  scene.add(grp);
  nodeObjs.set(n.id, {
    group: grp, mesh: m, shape, label, glow, baseR, deg, major: isMajor(deg, n.group),
    appear: 0, timeVisible: false, dim: 1, spawnLeft: 0, searchHit: false, neighbor: false,
    // 次の描画でのラベルの希望（高さ・不透明度・層）と、画面端への寄せ量（px）
    tag: { y: baseR + 1.5, opacity: 0, tier: TIER.normal }, nudgeX: 0, nudgeY: 0,
  });
}

const labelStore = createLabelStore({
  create: id => createLabelTexture(nodeText(lang, byId.get(id)).name),
  dispose: tex => tex.dispose(),
  bind: (id, tex) => {
    const label = nodeObjs.get(id).label;
    label.material.map = tex ?? blankTex;
    if (!tex) label.visible = false;
  },
});
let labelRects = new Map(); // 直近の配置結果（計測用）

// ガイド焦点中の脇役は球の代わりに小さな点で描く
const nodeIndex = new Map(data.nodes.map((n, i) => [n.id, i]));
const dotPos = new THREE.BufferAttribute(new Float32Array(data.nodes.length * 3), 3);
const dotColor = new THREE.BufferAttribute(new Float32Array(data.nodes.length * 4), 4);
{
  const c = new THREE.Color();
  data.nodes.forEach((n, i) => {
    c.setHex(nodeColor.get(n.id));
    dotColor.array.set([c.r, c.g, c.b, 0], i * 4);
    const p = pos.get(n.id);
    dotPos.array.set([p.x, p.y, p.z], i * 3);
  });
}
const dotGeo = new THREE.BufferGeometry();
dotGeo.setAttribute('position', dotPos);
dotGeo.setAttribute('color', dotColor);
const contextDots = new THREE.Points(dotGeo, new THREE.PointsMaterial({
  size: 3, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, fog: true,
}));
contextDots.frustumCulled = false;
contextDots.visible = false;
scene.add(contextDots);

const EDGE_WIDTH = { ...EDGE_WIDTH_DEFAULT, ...CONFIG.EDGE_WIDTH };
const EDGE_NORMAL_ALPHA_SCALE = resolveNormalAlphaScale(CONFIG.EDGE_NORMAL_ALPHA_SCALE);
const edgeType = e => (EDGE_STYLES[e.type] ? e.type : EDGE_DEFAULT);
// 断絶の淵（#25）。config が宣言した辺だけを別のバッチに分ける。?broken=off で無効
const brokenResolved = resolveBrokenEdges(CONFIG.BROKEN_EDGES, data.edges);
for (const w of brokenResolved.warnings) console.warn(w);
const brokenEdges = new Set(new URLSearchParams(location.search).get('broken') === 'off' ? [] : brokenResolved.edges);
const batchSpecs = new Map(); // バッチのキー → { type, broken, count }
const edgeObjs = data.edges.map(e => {
  const type = edgeType(e);
  const broken = brokenEdges.has(e);
  const batchKey = JSON.stringify([type, broken]);
  if (!batchSpecs.has(batchKey)) batchSpecs.set(batchKey, { type, broken, count: 0 });
  const slot = batchSpecs.get(batchKey).count++;
  return { edge: e, type, batchKey, slot, appear: 0, timeVisible: false, dim: 1 };
});
const edgeBatches = new Map();
{
  const resolution = new THREE.Vector2(Math.max(stage.clientWidth, 1), Math.max(stage.clientHeight, 1));
  for (const [batchKey, { type, broken, count }] of batchSpecs) {
    const style = EDGE_STYLES[type];
    const batch = createEdgeBatch({ count, style, widths: EDGE_WIDTH, resolution,
      broken: broken ? { reduced: reducedMotion } : null });
    edgeBatches.set(batchKey, batch);
    for (const layer of batch.layers) scene.add(layer.mesh);
    if (style.dash && !broken) perf.count('lineDistanceAlloc');
  }
  for (const rec of edgeObjs) {
    edgeBatches.get(rec.batchKey).write(rec.slot, pos.get(rec.edge.s), pos.get(rec.edge.t));
  }
  for (const batch of edgeBatches.values()) batch.flushPositions();
}

// ---- 光点フロー（選択ノードに接する辺を s → t へ流れる光の粒） ----
const edgeFlowEnabled = new URLSearchParams(location.search).get('edgeFlow') !== 'off';
const FLOW_CAPACITY = EDGE_FLOW.maxEdges * EDGE_FLOW.maxPerEdge;
function makeFlowDotTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}
const flowPos = new THREE.BufferAttribute(new Float32Array(FLOW_CAPACITY * 3), 3).setUsage(THREE.DynamicDrawUsage);
const flowColor = new THREE.BufferAttribute(new Float32Array(FLOW_CAPACITY * 4), 4).setUsage(THREE.DynamicDrawUsage);
const flowGeo = new THREE.BufferGeometry();
flowGeo.setAttribute('position', flowPos);
flowGeo.setAttribute('color', flowColor);
const flowDots = new THREE.Points(flowGeo, new THREE.PointsMaterial({
  map: makeFlowDotTexture(), size: EDGE_FLOW.sizePx, sizeAttenuation: false, vertexColors: true,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true,
}));
// boundingSphere は座標を更新しても再計算されないので、カリングしない
flowDots.frustumCulled = false;
flowDots.visible = false;
scene.add(flowDots);
// 粒の色は辺の種別色を白へ半分寄せる
const flowTint = new Map([...new Set(edgeObjs.map(r => r.type))].map(type =>
  [type, new THREE.Color(EDGE_STYLES[type].color).lerp(new THREE.Color(0xffffff), 0.5)]));
let flowState = { selectedId: null, tau: 0 };
let flowCount = 0;
const flowOwners = []; // 粒の添字 → { s, t }

// ---- 凡例 ----
const legend = document.getElementById('legend');
let legendFilterCoef = null; // 統合フィルターの係数表の写し（凡例の淡く表示用。renderLegend が先に走るためここで宣言）
function legendGroupItem(g) {
  return {
    kind: 'group', label: groupDisplayName(lang, g), color: hexColor(GROUP_COLORS[g] ?? 0xffffff),
    dim: legendGroupDimmed(legendFilterCoef, data.nodes, g),
  };
}
function legendEdgeItem(typeKey, st) {
  return { kind: 'edge', label: typeLabel(lang, typeKey), color: hexColor(st.color), lineStyle: st.lineStyle };
}
// 画面の凡例と書き出し（ポスター）が共有する内容。統合モード（B3）では分野を地図ごとの節に分ける
function legendSections() {
  return buildLegendSections({
    mapDefs: Array.isArray(CONFIG.MAP_FILTER) ? CONFIG.MAP_FILTER : null,
    nodes: data.nodes, groupNames, edgeStyles: EDGE_STYLES, lang,
    edgesLabel: tOr(lang, 'legendEdges', MAP_FILTER_STRINGS[lang].legendEdges),
    groupItem: legendGroupItem, edgeItem: legendEdgeItem,
  });
}
function legendChip(item) {
  const s = document.createElement('span');
  s.className = 'chip' + (item.dim ? ' dim' : '');
  const cls = item.lineStyle === 'dotted' ? 'ln dot' : (item.lineStyle === 'dashed' ? 'ln dash' : 'ln');
  const mark = item.kind === 'edge'
    ? `<span class="${cls}" style="border-top-color:${item.color}"></span>`
    : `<span class="sw" style="background:${item.color}"></span>`;
  s.innerHTML = mark + escHtml(item.label);
  return s;
}
function legendSectionLabel(text) {
  const s = document.createElement('span');
  s.className = 'legend-map';
  s.textContent = text;
  return s;
}
function legendShapeChip({ shape, label, other }) {
  const s = document.createElement('span');
  s.className = 'chip shape';
  const text = other ? tOr(lang, 'legendShapeOther', label) : label;
  s.innerHTML = `${shapeIcon(shape)}${escHtml(text)}`;
  return s;
}
function renderLegend() {
  legend.innerHTML = '';
  for (const section of legendSections()) {
    if (section.label) legend.appendChild(legendSectionLabel(section.label));
    for (const item of section.items) legend.appendChild(legendChip(item));
  }
  const shapeRows = shapeLegendRows(typeShapes, nodeShapes, lang);
  if (shapeRows.length) {
    legend.appendChild(legendSectionLabel(tOr(lang, 'legendShapes', SHAPE_STRINGS[lang].legendShapes)));
    for (const row of shapeRows) legend.appendChild(legendShapeChip(row));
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
const SELECTED_BOOST = 1.45; // 選択球の拡大率
const playBtn = document.getElementById('playBtn');
const playIconEl = playBtn.querySelector('.play-icon');
const playTextEl = playBtn.querySelector('.play-text');
let playing = false;
let selectedId = null;
// 二点の照合台（#23）。照合中の selectedId は起点（compare.a）のまま
let compare = null;
let selectedEdge = null; // 証拠票を出している辺（edgeObjs の要素）。ノードの選択とは排他
let selectedEdgeAtTop = false;
// フォーカス減光（#18）。未選択のときは focusKeep === null / focusLevel === 0 で、毎フレームの処理を持たない。
// 系譜の道（#10）の表示中は系譜が優先される（減光と光点フローは lineageActive() で止まる）
let lineageOn = false;        // トグルの状態
let lineageView = null;       // 抽出結果と表示開始からの経過秒（表示していなければ null）
let lineageLabelSnap = false; // 選択を残す解除の最初の配置でラベルをフェードさせない
const lineageLabelMemory = createLineageLabelMemory();
const lineageResolved = resolveLineageTypes(CONFIG.LINEAGE_TYPES, EDGE_STYLES);
for (const w of lineageResolved.warnings) console.warn(w);
const lineageTypes = new URLSearchParams(location.search).get('lineage') === 'off' ? null : lineageResolved.types;
function lineageActive() { return lineageView !== null; }
function focusIsEnabled() {
  // 相手待ちの間は、どの球も選べるように減光しない
  if (compare && compare.b === null) return false;
  return focusEnabled({ selectedId, guideActive: guideState.active, lineageActive: lineageActive() });
}
// 統合ビューの関係フィルター（#70 B2）。MAP_FILTER を宣言した地図だけチップが出る。
// 未選択のときは filterCoef === null で、毎フレームの処理を持たない（#18 と同じ作法）
const mapFilterDefs = Array.isArray(CONFIG.MAP_FILTER) ? CONFIG.MAP_FILTER : null;
let filterMap = null;   // 選択中の地図キー（未選択は null）
let filterCoef = null;  // ノードごとの係数表（選択変更時にだけ BFS で作る）
let filterActive = false;
function filterIsEnabled() {
  return mapFilterEnabled({ selected: filterMap, lineageActive: lineageActive(), guideActive: guideState.active });
}
const mapChipsEl = (() => {
  if (!mapFilterDefs?.length) return null;
  const el = document.createElement('div');
  el.className = 'row legend';
  el.id = 'mapChips';
  legend.parentNode.insertBefore(el, legend);
  return el;
})();
function renderMapChips() {
  if (!mapChipsEl) return;
  mapChipsEl.innerHTML = '';
  const mk = (id, label) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (filterMap === id ? ' active' : '');
    b.textContent = label;
    b.addEventListener('click', () => setFilterMap(filterMap === id ? null : id));
    mapChipsEl.appendChild(b);
  };
  mk(null, tOr(lang, 'mapFilterAll', MAP_FILTER_STRINGS[lang].mapFilterAll));
  for (const d of mapFilterDefs) mk(d.id, lang === 'en' ? (d.en ?? d.id) : (d.ja ?? d.id));
}
function setFilterMap(id) {
  filterMap = id;
  filterCoef = mapFilterCoefficients(data.nodes, data.edges, filterMap, CONFIG.CLUSTER_KEY ?? 'map');
  legendFilterCoef = filterCoef;
  renderMapChips();
  renderLegend();
  invalidate();
}
renderMapChips();
// 凡例トグル（B3）: 統合モードのときだけ出し、凡例は既定で閉じる
const legendToggleEl = (() => {
  if (!mapFilterDefs?.length) return null;
  legend.style.display = 'none';
  const row = document.createElement('div');
  row.className = 'row legend';
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'chip';
  b.id = 'legendToggle';
  b.setAttribute('aria-expanded', 'false');
  b.addEventListener('click', () => {
    const open = legend.style.display !== 'none';
    legend.style.display = open ? 'none' : '';
    b.setAttribute('aria-expanded', String(!open));
  });
  row.appendChild(b);
  legend.parentNode.insertBefore(row, legend);
  return b;
})();
function renderLegendToggle() {
  if (legendToggleEl) legendToggleEl.textContent = tOr(lang, 'legendToggle', MAP_FILTER_STRINGS[lang].legendToggle);
}
renderLegendToggle();
let focusKeep = null;  // 近傍に残すノード id の Set（無効なら null）
let focusLevel = 0;    // 減光の度合い 0..1
let focusActive = false; // 減光を掛ける状態（focusKeep あり = 選択中で有効）。フレーム冒頭で更新
let histBinIds = null; // 年代ヒストグラムで強調中のノード id（Set）
let frameNo = 0;       // 描画フレームの通し番号
let simStarted = false;
let fitCheckPending = false;
let cameraMode = 'init';
let viewSize = null;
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
  // 照合中は近傍ではなく、結果の2点だけを残す（相手待ちは通常の未選択と同じ見え方）
  const nbrs = compare ? (compare.b === null ? null : new Set([compare.a, compare.b]))
    : selectedId ? neighborSet(selectedId) : null;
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
    // 選択中の近傍外の減光は focus_dim.js の係数が担う（ここで掛けると二重になる）
    if (nbrs) dim = 1;
    else if (histBinIds) dim = histBinIds.has(n.id) ? 1 : 0.18;
    o.dim = dim;
  }
  for (const rec of edgeObjs) rec.timeVisible = edgeVisible(rec.edge);
  // 年代・種別の絞り込みで線が消えたら、証拠票も閉じる
  if (selectedEdge && !selectedEdge.timeVisible) dropEdgeSelection();
  // 系譜の集合だけをここで決める。経過秒で変わる値は描画ループで毎フレーム求める
  if (lineageOn && selectedId !== null && lineageTypes) {
    const result = lineagePaths(selectedId, edgeObjs.filter(r => r.timeVisible).map(r => r.edge), lineageTypes,
      { degree: id => degree.get(id) ?? 0 });
    lineageView = lineageView ? rebuildLineageView(lineageView, result) : createLineageView(result, reducedMotion);
  } else {
    lineageView = null;
  }
  for (const n of data.nodes) {
    const id = n.id;
    nodeObjs.get(id).neighbor = lineageView ? lineageView.result.nodes.has(id)
      : Boolean(nbrs?.has(id) || id === selectedEdge?.edge.s || id === selectedEdge?.edge.t);
  }
  focusKeep = compare?.b != null ? nbrs : focusKeepSet(selectedId, data.edges, focusIsEnabled());
  for (const rec of edgeObjs) {
    const e = rec.edge;
    let dim = 1;
    rec.lineage = false;
    if (lineageView) {
      dim = LINEAGE_EDGE_DIM;
      rec.lineage = lineageView.result.edges.has(e);
    } else if (compare) {
      if (compare.b !== null) dim = (nbrs.has(e.s) && nbrs.has(e.t)) ? 1.5 : 0.06;
    } else if (selectedId) dim = (e.s === selectedId || e.t === selectedId) ? 1.5 : 0.06;
    else if (selectedEdge) dim = rec === selectedEdge ? EDGE_PICK.selectedDim : EDGE_PICK.othersDim;
    rec.dim = dim;
  }
  syncLineageBtn();
  const labelText = timeLabelText(currentYear(), lang);
  timeLabel.textContent = labelText;
  slider.setAttribute('aria-valuetext', labelText);
  countLabel.textContent = t(lang, 'countLabel', shown, data.nodes.length);
  // 物理の対象（timeVisible）が増減したときだけ物理を起こす。検索・種別・選択は再描画のみ。
  if (visibilityChanged && simStarted) wakePhysics();
  // 物理が止まったまま表示対象が増えても、次の描画の前に一度だけ全景を検査する
  if (visibilityChanged) fitCheckPending = true;
  simStarted = true;
  invalidate();
}

// ---- 系譜の道（#10）: 開始・解除 ----
function lineageButtonShown(id) {
  return lineageTypes !== null && !guideState.active && epochPulse === null
    && hasLineageEdge(id, data.edges, lineageTypes);
}
function syncLineageBtn() {
  const btn = document.getElementById('lineageBtn');
  if (btn) btn.setAttribute('aria-pressed', String(lineageView !== null));
}
function startLineage() {
  if (compare || lineageOn || selectedId === null || !lineageButtonShown(selectedId)) return;
  clearHistHighlight();
  lineageLabelMemory.enter(labelStore, selectedId); // 系譜の階層が反映される前の表示集合
  lineageOn = true;
  lineageView = null;
  applyTime({ suppressSpawn: true });
}
// snap: 選択を残す解除（ボタン・Esc）。近傍ハイライトとラベルを1フレーム目から確定させる
function endLineage({ snap = false, apply = true } = {}) {
  if (!lineageOn && lineageView === null) return;
  lineageOn = false;
  lineageView = null;
  if (snap && selectedId !== null) {
    focusLevel = 1;
    lineageLabelSnap = true;
  } else {
    lineageLabelSnap = false;
    lineageLabelMemory.clear();
  }
  if (apply) applyTime({ suppressSpawn: true });
}
function toggleLineage() {
  if (lineageOn) endLineage({ snap: true });
  else startLineage();
}

// ---- 導入演出: 年代順の開花（ノードの不透明度だけを掛ける） ----
const bloomKey = bloomStorageKey(STORAGE_KEY);
function readBloomSeen() {
  try {
    return window.localStorage.getItem(bloomKey) !== null;
  } catch {
    return false;
  }
}
function writeBloomSeen() {
  try {
    window.localStorage.setItem(bloomKey, '1');
  } catch {
    // ストレージ不可の環境では毎回演出する
  }
}
const bloomStart = bloomSchedule(data.nodes);
let bloomState = initBloom({ seen: readBloomSeen(), reduced: reducedMotion });
let bloomSnap = false; // 完了後の最初の描画は必ず行い、ラベルをフェードさせない
let bloomTimer = null;
const BLOOM_SKIP_EVENTS = ['pointerdown', 'keydown', 'wheel'];
const BLOOM_LISTEN = { capture: true, passive: true };
function dispatchBloom(ev) {
  const prev = bloomState;
  bloomState = reduceBloom(prev, ev);
  if (prev === bloomState) return;
  if (leftWaiting(prev, bloomState)) {
    writeBloomSeen();
    clearTimeout(bloomTimer);
    if (bloomState.phase === 'running') perf.mark('bloomStart');
  }
  if (bloomState.phase === 'done') {
    bloomSnap = true;
    perf.mark('bloomDone');
    for (const type of BLOOM_SKIP_EVENTS) window.removeEventListener(type, skipBloom, BLOOM_LISTEN);
  }
}
// イベントは消費しない（同じ操作でカメラやノード選択がそのまま効く）
function skipBloom() {
  dispatchBloom({ type: 'skip' });
  invalidate();
}
if (bloomState.phase !== 'done') {
  for (const type of BLOOM_SKIP_EVENTS) window.addEventListener(type, skipBloom, BLOOM_LISTEN);
  // 収束しない端末で暗いままにしない保険（描画の dt は頭打ちがあるので実時間で測る）
  const params = new URLSearchParams(location.search);
  const waitSec = (perf.enabled && Number(params.get('bloomWait'))) || BLOOM.waitMaxSec;
  bloomTimer = setTimeout(() => {
    dispatchBloom({ type: 'timeout' });
    invalidate();
  }, waitSec * 1000);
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
  syncYearHist();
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

// ---- エポックの自動送り ----
const engineDebug = new URLSearchParams(location.search).has('engineDebug');
const epochEvents = EpochAuto.createEpochEvents();
const epochEventLog = [];
if (engineDebug) {
  epochEvents.on(ev => {
    epochEventLog.push(ev);
    if (epochEventLog.length > 20) epochEventLog.shift();
  });
}
// エポック表示中の脈動と減光。選択・検索の状態は書き換えず、描画で上書きする
let epochPulse = null;
let epochLabelSnap = false; // 到達・離脱の次の描画ではラベルをフェードさせない
epochEvents.on(ev => {
  epochPulse = reducePulse(epochPulse, ev, {
    edges: data.edges.filter(edgeVisible),
    isVisible: id => nodeObjs.get(id).timeVisible,
    degree: id => nodeObjs.get(id).deg,
  });
  epochLabelSnap = true;
  if (epochPulse !== null && lineageOn) endLineage();
  if (epochPulse !== null && selectedEdge) { dropEdgeSelection(); applyTime({ suppressSpawn: true }); }
  invalidate();
});
let epochCard = null;
let epochCardNodeId = null;
let epochCamTouched = false; // このエポックでユーザーが地図を操作した（以後、寄せ直さない）
let epochAutoRotateHold = null; // エポック表示前に自動回転していたか（バッチ終了で戻す）
let epochCardRaf = null;
let epochCardLast = null;
let epochMouse = null; // { x, y }。マウスのときだけ持つ

const epochProgressEl = document.createElement('div');
epochProgressEl.id = 'epochProgress';
epochProgressEl.className = 'epoch-progress';
epochProgressEl.setAttribute('aria-hidden', 'true');
const epochProgressFill = document.createElement('div');
epochProgressFill.className = 'epoch-progress-fill';
epochProgressEl.appendChild(epochProgressFill);
epochDialog.appendChild(epochProgressEl);

const epochAutoBtn = document.createElement('button');
epochAutoBtn.type = 'button';
epochAutoBtn.id = 'epochAutoToggle';
epochAutoBtn.className = 'btn-secondary';
epochActionBtn.before(epochAutoBtn);

// 毎フレーム呼ぶので、変わったときだけ DOM を書く
function renderEpochCard() {
  epochProgressFill.style.transform = `scaleX(${EpochAuto.progress(epochCard)})`;
  epochProgressEl.classList.toggle('is-held', !EpochAuto.running(epochCard));
  const playingIntent = EpochAuto.intentPlaying(epochCard);
  const key = playingIntent ? 'epochAutoPause' : 'epochAutoResume';
  const label = tOr(lang, key, EpochAuto.EPOCH_AUTO_STRINGS[lang][key]);
  if (epochAutoBtn.getAttribute('aria-label') !== label) {
    epochAutoBtn.setAttribute('aria-label', label);
    epochAutoBtn.textContent = playingIntent ? '⏸' : '▶';
  }
}
function updateEpochCard(fn) {
  if (!epochCard || !epochDialog.open) return;
  epochCard = fn(epochCard);
  renderEpochCard();
}
function stopEpochCardLoop() {
  cancelAnimationFrame(epochCardRaf);
  epochCardRaf = null;
}
function epochCardFrame(now) {
  const dt = epochCardLast === null ? 0 : Math.min(Math.max(now - epochCardLast, 0) / 1000, 0.25);
  epochCardLast = now;
  // ::backdrop はヒットテスト上ダイアログ自身なので、ホバーはカードの矩形と座標で判定する
  const inside = epochMouse !== null
    && EpochAuto.pointInRect(epochMouse.x, epochMouse.y, epochDialog.getBoundingClientRect());
  epochCard = inside ? EpochAuto.hold(epochCard, 'hover') : EpochAuto.release(epochCard, 'hover');
  const step = EpochAuto.tick(epochCard, dt);
  epochCard = step.card;
  renderEpochCard();
  if (step.advance) {
    epochCardRaf = null;
    epochDialog.close('auto');
    return;
  }
  epochCardRaf = requestAnimationFrame(epochCardFrame);
}
function startEpochCard(n, text, prevReason) {
  stopEpochCardLoop();
  const chars = EpochAuto.countReadingChars(text, lang);
  const dwell = EpochAuto.epochDwellSec(chars, lang);
  epochCard = EpochAuto.createCard({
    dwell,
    ...EpochAuto.nextCardInit({
      batchHead: prevReason === null, reduced: reducedMotion, prev: epochCard, prevReason,
    }),
  });
  if (document.hidden) epochCard = EpochAuto.hold(epochCard, 'hidden');
  epochCardNodeId = n.id;
  epochCardLast = null;
  renderEpochCard();
  if (engineDebug) console.debug('epoch dwell', { nodeId: n.id, lang, chars, dwell });
  epochCardRaf = requestAnimationFrame(epochCardFrame);
}

window.addEventListener('pointermove', ev => {
  if (ev.pointerType === 'mouse') epochMouse = { x: ev.clientX, y: ev.clientY };
});
window.addEventListener('pointerdown', ev => {
  if (ev.pointerType !== 'mouse') epochMouse = null;
}, true);
document.addEventListener('pointerout', ev => {
  if (ev.relatedTarget === null) epochMouse = null;
});
epochBody?.addEventListener('click', ev => {
  if (!ev.target.closest('button, a')) updateEpochCard(EpochAuto.toggle);
});
epochAutoBtn.addEventListener('click', () => updateEpochCard(EpochAuto.toggle));
document.addEventListener('visibilitychange', () => {
  updateEpochCard(card => (document.hidden ? EpochAuto.hold : EpochAuto.release)(card, 'hidden'));
});

// prevReason: 同じバッチの直前のカードの閉じ方（'auto' | 'manual'）。バッチの先頭は null
function showNextEpoch(prevReason = null) {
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
  if (!epochDialog.open) {
    // モーダルにしない。地図も含め全て操作できるままにし、閉じるのは
    // ダイアログのボタン・外側クリック（closedby="any"）・Esc に任せる
    epochDialog.show();
    // おおもとの再生は年送りが既に止まる。カメラの自動回転も表示中だけ止める
    if (epochAutoRotateHold === null) epochAutoRotateHold = controls.autoRotate;
    controls.autoRotate = false;
  }
  if (epochBody) epochBody.scrollTop = 0;
  startEpochCard(n, nt.epoch, prevReason);
  epochEvents.emit({
    type: 'arrive',
    nodeId: n.id,
    index: epochBatchTotal - epochQueue.length,
    total: epochBatchTotal,
    mode: epochCard.mode,
  });
  epochCamTouched = false;
  focusEpochCamera();
}

epochDialog.addEventListener('close', () => {
  stopEpochCardLoop();
  // エポック由来の移動が進行中なら止める（最後のカードでは上書きする次の移動が無いため）
  if (camAnim && shouldCancelAnimOnEpochClose(camAnim.type)) camAnim = null;
  const reason = epochDialog.returnValue === 'auto' ? 'auto' : 'manual';
  epochDialog.returnValue = '';
  epochEvents.emit({ type: 'leave', nodeId: epochCardNodeId, reason });
  epochQueue.shift();
  if (epochQueue.length > 0) {
    showNextEpoch(reason);
  } else {
    epochBatchTotal = 0;
    if (epochAutoRotateHold !== null) {
      controls.autoRotate = autoRotateAllowed(epochAutoRotateHold);
      epochAutoRotateHold = null;
    }
  }
  syncYearHist();
});

// 非モーダルでは Esc で閉じないため、明示的に閉じる
window.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && epochDialog.open) epochDialog.close();
});

playBtn.addEventListener('click', () => {
  dismissIntro();
  playing = !playing;
  updatePlayBtnUI();
  if (playing) clearHistHighlight();
  syncYearHist();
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
  if (!playing || guideState.active || epochQueue.length > 0 || aboutDialog.open || bookmarkDialog.open) return;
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
  if (!playing) syncYearHist();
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
let lastRestore = null; // 直近の復元の補正（計測用）
let camAnim = null; // { type: 'focus'|'overview'|'restore'|'hist'|'epoch', elapsed, duration, startPos, startTarget, endPos, endTarget, startOffset, endOffset, restoreAutoRotate }
let curViewOffset = { x: 0, y: 0 };
// 詳細ボトムシート（720px 以下）。ガイド外では view offset の y をここが持つ
const sheetOffset = { current: 0, target: 0 };
let sheetGeom = { shown: false, stageTop: 0, sheetTop: 0, viewTop: 0 };
let sheetStage = 'peek';
let sheetManual = false; // カメラやノードを手で動かした後は、次の明示操作まで目標を変えない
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

// ガイド外ではシートの縦オフセットを保つ
function clearViewOffsetNow() {
  applyViewOffset(0, guideState.active ? 0 : sheetOffset.current);
}

// シートかどうかは CSS の配置（fixed）で判定し、寸法は開閉の遷移に依らない最終値を覚える
function refreshSheetGeom() {
  const wasShown = sheetGeom.shown;
  const style = getComputedStyle(detail);
  const shown = detail.classList.contains('open') && style.position === 'fixed';
  if (shown) {
    const viewportH = document.documentElement.clientHeight;
    const stageTop = stage.getBoundingClientRect().top;
    const ov = overviewBtn.getBoundingClientRect();
    const viewTop = ov.height > 0 ? ov.bottom - stageTop + 6 : 10;
    const sheetBottom = parseFloat(style.bottom) || 0;
    const fullMax = fullSheetMaxHeight({
      viewportH, sheetBottom, stageTop, viewTop, normalMax: viewportH * 0.44,
    });
    detail.style.setProperty('--sheet-full-max', `${fullMax}px`);
    const sheetTop = sheetTopInCanvas({ viewportH, sheetBottom, sheetHeight: detail.offsetHeight, stageTop });
    sheetGeom = { shown, stageTop, sheetTop, viewTop };
  } else {
    sheetGeom = { ...sheetGeom, shown };
  }
  if (shown || wasShown) invalidate();
}

// 物理とカメラを更新した後のフレームで呼ぶ。view offset を変えたら true
function updateSheetOffset(dt) {
  if (guideState.active) return false;
  if (!sheetGeom.shown) {
    sheetOffset.target = 0;
  } else if (!sheetManual) {
    const o = nodeObjs.get(selectedId);
    if (o?.timeVisible) {
      const H = Math.max(stage.clientHeight, 1);
      const sp = projectWorld(pos.get(selectedId), Math.max(stage.clientWidth, 1), H,
        camera.position, camera.getWorldDirection(_camDir));
      if (sp.depth > 0.01) {
        sheetOffset.target = computeSheetOffsetY({
          nodeY: sp.y + curViewOffset.y,
          nodeR: worldRadiusToPx(o.baseR * SELECTED_BOOST, sp.depth, H),
          viewTop: sheetGeom.viewTop,
          sheetTop: sheetGeom.sheetTop,
          currentOy: sheetOffset.target,
        });
      }
    }
  }
  const next = followOffset(sheetOffset.current, sheetOffset.target, dt, { reduced: reducedMotion });
  if (next === sheetOffset.current) return false;
  sheetOffset.current = next;
  applyViewOffset(curViewOffset.x, next);
  return true;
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

// s は最小表示高さによる倍率（スプライトの前回の状態には依存させない）
function nodeExtent(id, s = 1) {
  const o = nodeObjs.get(id);
  const m = labelMetrics.get(id);
  const r = o.baseR * 1.35;
  return {
    r,
    labelHalfW: m.w * s / 2,
    labelY: r + 1.5 + (s - 1) * m.h / 2,
    labelHalfH: m.h * s / 2,
  };
}

// ラベル中心の深度 depth で 1px にあたるワールド長
function worldPerPx(depth) {
  return (2 * depth * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(stage.clientHeight, 1);
}

function computeStepCamera(refCamPos = camera.position) {
  const cur = getActiveStoryAndStep();
  if (!cur) return null;
  const W = Math.max(stage.clientWidth, 1);
  const H = Math.max(stage.clientHeight, 1);
  const inset = measureFocusInset();
  const solve = (sa, sb) => Guide.computeFocusCamera({
    posA: pos.get(cur.idA),
    posB: pos.get(cur.idB),
    extentA: nodeExtent(cur.idA, sa),
    extentB: nodeExtent(cur.idB, sb),
    currentCamPos: refCamPos,
    viewport: { width: W, height: H, fovY: camera.fov, inset },
  });
  // 等倍で距離を求め、その距離で最小表示高さに届かないラベルがあれば倍率込みで解き直す
  const first = solve(1, 1);
  const scaleAt = id => {
    const p = pos.get(id);
    const e = nodeExtent(id);
    const depth = Math.hypot(first.position.x - p.x, first.position.y - p.y - e.labelY, first.position.z - p.z);
    return labelScale(labelMetrics.get(id).h / worldPerPx(depth));
  };
  const sa = scaleAt(cur.idA), sb = scaleAt(cur.idB);
  const res = sa > 1 || sb > 1 ? solve(sa, sb) : first;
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
    fitDir: goal.position.clone().sub(goal.target),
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
  cameraMode = Guide.nextCameraMode(cameraMode, 'guide-focus').mode;
  moveCameraTo(goal, { type: 'focus', instant });
}

// エポック到着時に、主役と関係ノード（epochPulse.related）が収まる位置へ寄せる。
// ガイドと同じ camAnim で動かすので、手動操作（controls の start・ノードのドラッグ）で
// camAnim が捨てられた時点で止まり、再開しない。到着後は何もしない
function focusEpochCamera() {
  if (!shouldMoveCamera({
    reduced: reducedMotion, guideActive: guideState.active, relatedSize: epochPulse?.related.size ?? 0,
  })) return;
  const to2d = viewMode.mode === '2d';
  const viewArgs = {
    viewport: fitViewport(),
    current: currentView(),
    is2d: to2d,
    zRatio: targetZScale(viewMode.mode) / viewMode.zScale,
  };
  // 関係集合が小さいときに寄りすぎないよう、全ノード（未出現を含む）を収める距離を下限の基準にする。
  // 出現済みだけで測ると、序盤は全景自体が小さく出て下限が効かない
  const overview = epochCameraGoal({ points: fitPoints(null, true), ...viewArgs });
  const goal = epochCameraGoal({
    points: fitPoints(epochPulse.related),
    ...viewArgs,
    overviewDistance: overview?.distance ?? 0,
  });
  if (!goal) return;
  // 全景追従（fit の再検査）に引き戻されないよう、手動相当の視点にする
  cameraMode = Guide.nextCameraMode(cameraMode, 'select-move').mode;
  moveCameraTo({
    position: toVec(goal.position),
    target: toVec(goal.target),
    viewOffset: { x: curViewOffset.x, y: curViewOffset.y },
  }, { type: 'epoch' });
}

// カード表示中、主役の中心が画面外へ出たら、到着時に固定した関係集合の現在位置へ寄せ直す。
// 連続追随ではない（画面内にいる間は動かさない）。手動操作・他のカメラ移動・カードの終了で以後止まる
function refitEpochCameraIfNeeded() {
  if (!epochPulse || !epochDialog.open) return;
  if (camAnim && camAnim.type !== 'epoch') epochCamTouched = true;
  const center = pos.get(epochPulse.nodeId);
  if (!center) return;
  const viewport = fitViewport();
  const offscreen = !epochCamTouched && !camAnim
    && isCenterOffscreen(center, { position: camera.position, target: controls.target }, viewport);
  if (shouldRefitEpoch({
    cardOpen: epochDialog.open, hasPulse: true, touched: epochCamTouched, reduced: reducedMotion,
    guideActive: guideState.active, animating: camAnim !== null, offscreen,
  })) focusEpochCamera();
}

// ---- 年代ヒストグラム（#8） ----
const histYears = new Set(data.nodes.filter(n => n.year != null).map(n => n.year)).size;
const histEnabled = CONFIG.YEAR_HISTOGRAM !== false
  && new URLSearchParams(location.search).get('yearHist') !== 'off'
  && histYears > 0;
const histEl = document.createElement('div');
const histCanvas = document.createElement('canvas');
let histBins = [];
let histSelected = -1;
let histWidth = 0;
let histPointer = null; // { id, bin }
let histLastJump = null;
if (histEnabled) {
  histEl.id = 'yearHist';
  histEl.setAttribute('role', 'group');
  histEl.tabIndex = 0;
  histEl.hidden = true;
  histEl.inert = true;
  histEl.appendChild(histCanvas);
  mapArea.appendChild(histEl);
}

const histInnerWidth = () => Math.max(mapArea.clientWidth - 2 * HIST.sidePad, 0);

function updateHistLabel() {
  let label = tOr(lang, 'yearHistAria', HIST_STRINGS[lang].yearHistAria);
  const bin = histBins[histSelected];
  if (bin?.count) {
    const from = formatYear(bin.yearMin, lang);
    const to = formatYear(bin.yearMax, lang);
    label += `: ${from === to ? from : `${from} – ${to}`} (${bin.count})`;
  }
  histEl.setAttribute('aria-label', label);
}

// canvas は作り直し・ビンの選択のときだけ描く
function drawYearHist() {
  if (!histEnabled || histEl.hidden) return;
  const ctx = histCanvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const css = getComputedStyle(document.documentElement);
  const binW = histInnerWidth() / histBins.length;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, histWidth, HIST.bandH);
  for (const bin of histBins) {
    if (!bin.count) continue;
    const selected = bin.index === histSelected;
    const h = Math.max(bin.height01 * 40, HIST.minBarPx);
    ctx.globalAlpha = selected ? 1 : 0.55;
    ctx.fillStyle = css.getPropertyValue(selected ? '--accent-2' : '--accent').trim();
    ctx.fillRect(HIST.sidePad + bin.index * binW, HIST.bandH - h, Math.max(binW - 1, 1), h);
  }
  updateHistLabel();
}

// 幅は帯ではなく地図領域から取る（非表示中の帯の幅は 0 になる）
function rebuildYearHist() {
  histWidth = mapArea.clientWidth;
  const dpr = window.devicePixelRatio || 1;
  histCanvas.width = Math.max(Math.round(histWidth * dpr), 1);
  histCanvas.height = Math.round(HIST.bandH * dpr);
  histBins = yearHistogram(data.nodes, histBinCount(histInnerWidth(), histYears));
  const first = histBinIds?.values().next().value;
  histSelected = histBins.findIndex(b => b.ids.includes(first));
  drawYearHist();
}

// 表示条件が変わる箇所で同期的に呼ぶ（描画はオンデマンドなので rAF に頼らない）
function syncYearHist() {
  if (!histEnabled) return;
  const visible = histVisible({
    enabled: histEnabled, playing, epochOpen: epochDialog.open,
    guideActive: guideState.active, introShown: introOpen,
  });
  if (visible === !histEl.hidden) return;
  histEl.hidden = !visible;
  histEl.inert = !visible;
  mapArea.classList.toggle('year-hist-on', visible);
  if (visible) rebuildYearHist();
  else histPointer = null;
}

function clearHistHighlight() {
  if (!histBinIds) return;
  histBinIds = null;
  histSelected = -1;
  applyTime({ suppressSpawn: true });
  drawYearHist();
}

function recordHistArrival(jump) {
  jump.frameEnd = frameNo;
  jump.tEnd = performance.now();
  jump.targetAtEnd = controls.target.toArray();
  const c = centroid(histBins[jump.bin]?.ids ?? [], id => pos.get(id));
  jump.centroidAtEnd = c && [c.x, c.y, c.z];
}

function jumpToBin(k) {
  const bin = histBins[k];
  if (!histEnabled || histEl.hidden || !bin?.count) return;
  const center = centroid(bin.ids, id => pos.get(id));
  if (!center) return;
  const jump = {
    bin: k, tDown: performance.now(), frameDown: frameNo, camBefore: camera.position.toArray(),
    frameMoved: null, frameEnd: null, tEnd: null, targetAtEnd: null, centroidAtEnd: null,
    restoredYear: false, reduced: reducedMotion,
  };
  histLastJump = jump;
  if (selectedId || selectedEdge) clearSelection();
  // ビン内に年で隠れているノードがあれば、年スライダーを戻す
  if (bin.yearMax > currentYear()) {
    setPlayYear(Number(slider.max));
    jump.restoredYear = true;
  }
  endLineage({ apply: false });
  histBinIds = new Set(bin.ids);
  histSelected = k;
  applyTime({ suppressSpawn: true });
  drawYearHist();

  // 全景を保つ状態から外し、以後の fit が移動先を書き換えないようにする
  cameraMode = Guide.nextCameraMode(cameraMode, 'select-move').mode;
  controls.autoRotate = false;
  autoRotateFade = null;
  controls.autoRotateSpeed = AUTO_ROTATE_SPEED;
  const fit = Guide.computeFitCamera({
    points: fitPoints(histBinIds), viewport: fitViewport(),
    direction: camera.position.clone().sub(controls.target),
  });
  const offset = toVec(fit.position).sub(toVec(fit.target));
  const endTarget = toVec(center);
  const endPos = endTarget.clone().add(offset);
  if (reducedMotion) {
    camAnim = null;
    camera.position.copy(endPos);
    controls.target.copy(endTarget);
    clearViewOffsetNow();
    controls.update();
  } else {
    camAnim = {
      type: 'hist',
      jump,
      ids: bin.ids,
      offset,
      elapsed: 0,
      duration: HIST.moveSec, // 「1.0 秒以内に完了」に対して、遅いフレームの分の余裕を残す
      startPos: camera.position.clone(),
      startTarget: controls.target.clone(),
      endPos,
      endTarget,
      startOffset: { x: curViewOffset.x, y: curViewOffset.y },
      endOffset: { x: 0, y: 0 },
    };
  }
  invalidate();
}

if (histEnabled) {
  const binAtEvent = ev => binAtX(
    ev.clientX - histEl.getBoundingClientRect().left - HIST.sidePad, histInnerWidth(), histBins.length);
  // 帯の操作は地図の回転・選択へ流さない
  histEl.addEventListener('pointerdown', ev => {
    ev.stopPropagation();
    if (!ev.isPrimary || ev.button !== 0) return;
    histPointer = { id: ev.pointerId, bin: binAtEvent(ev) };
    try {
      histEl.setPointerCapture(ev.pointerId);
    } catch (err) {
      console.warn('Pointer capture unavailable:', err);
    }
    jumpToBin(histPointer.bin);
  });
  histEl.addEventListener('pointermove', ev => {
    if (histPointer?.id !== ev.pointerId) return;
    ev.stopPropagation();
    const k = binAtEvent(ev);
    if (k === histPointer.bin) return;
    histPointer.bin = k;
    jumpToBin(k);
  });
  for (const type of ['pointerup', 'pointercancel']) {
    histEl.addEventListener(type, ev => {
      if (histPointer?.id !== ev.pointerId) return;
      ev.stopPropagation();
      histPointer = null;
    });
  }
  histEl.addEventListener('keydown', ev => {
    const filled = histBins.filter(b => b.count).map(b => b.index);
    let k;
    if (ev.key === 'ArrowLeft') k = filled.findLast(i => histSelected < 0 || i < histSelected);
    else if (ev.key === 'ArrowRight') k = filled.find(i => i > histSelected);
    else if (ev.key === 'Home') k = filled[0];
    else if (ev.key === 'End') k = filled.at(-1);
    else if (ev.key === 'Escape') clearHistHighlight();
    else return;
    ev.preventDefault();
    if (k !== undefined) jumpToBin(k);
  });
}

// ---- 全景の fit ----
function fitViewport() {
  return {
    width: Math.max(stage.clientWidth, 1),
    height: Math.max(stage.clientHeight, 1),
    fovY: camera.fov,
  };
}
// 現在表示対象のノード（ガイド中は全ノード）の実座標
function fitPoints(ids = null, includeHidden = false) {
  const out = [];
  for (const n of data.nodes) {
    if (ids && !ids.has(n.id)) continue;
    const o = nodeObjs.get(n.id);
    if (!includeHidden && !guideState.active && !o.timeVisible) continue;
    const p = pos.get(n.id);
    out.push({
      x: p.x, y: p.y, z: p.z,
      r: o.baseR, up: o.baseR + 3, labelY: o.baseR + 1.5, labelHalfW: labelMetrics.get(n.id).w / 2,
    });
  }
  return out;
}
// 起動直後の仮の点群（分野中心と規模からの見積もり）。収まりは毎フレームの実座標の検査が保証する
const PROVISIONAL_K = 6;
function provisionalPoints() {
  const counts = new Map();
  for (const n of data.nodes) {
    if (nodeObjs.get(n.id).timeVisible) counts.set(n.group, (counts.get(n.group) ?? 0) + 1);
  }
  return [...counts].map(([g, count]) => {
    const c = groupCenter.get(g) ?? { x: 0, y: 0, z: 0 };
    const r = PROVISIONAL_K * Math.cbrt(count);
    return { x: c.x, y: c.y, z: c.z, r, up: r };
  });
}
const toVec = v => new THREE.Vector3(v.x, v.y, v.z);
const currentView = () => ({ position: camera.position, target: controls.target });
function placeCamera(view) {
  camera.position.copy(view.position);
  controls.target.copy(view.target);
  controls.update();
  invalidate();
}
// 距離が足りないときだけ広げる（注視点と向きは保つ）
function extendFit(points = fitPoints()) {
  const next = Guide.ensureProvisionalFit(currentView(), points, fitViewport());
  if (!next) return false;
  camera.position.copy(next);
  controls.update();
  return true;
}
function fitProvisional() {
  const view = Guide.computeFitCamera({
    points: provisionalPoints(), viewport: fitViewport(), orbit: true,
    direction: camera.position.clone().sub(controls.target),
  });
  placeCamera(view);
  extendFit();
}
function fitNow() {
  placeCamera(Guide.computeFitCamera({
    points: fitPoints(), viewport: fitViewport(), direction: camera.position.clone().sub(controls.target),
  }));
}

function moveCameraToOverview({ instant = false } = {}) {
  cameraMode = Guide.nextCameraMode(cameraMode, guideState.active ? 'guide-overview' : 'overview').mode;
  guideTrackFocus = false;
  clearViewOffsetNow();
  const fit = Guide.computeFitCamera({
    points: fitPoints(), viewport: fitViewport(), direction: camera.position.clone().sub(controls.target),
  });
  moveCameraTo({
    position: toVec(fit.position),
    target: toVec(fit.target),
    viewOffset: { x: 0, y: 0 },
  }, { type: 'overview', instant });
}

// 凍結時：収まっていて引きすぎてもいなければ動かさない。縮めるのはここだけ
function fitOnFreeze() {
  if (!Guide.FULL_VIEW_MODES.has(cameraMode)) return;
  const anim = camAnim && camAnim.type !== 'focus' ? camAnim : null;
  const view = anim ? { position: anim.endPos, target: anim.endTarget } : currentView();
  const points = fitPoints();
  const viewport = fitViewport();
  const fit = Guide.computeFitCamera({
    points, viewport, direction: view.position.clone().sub(view.target),
  });
  cameraMode = Guide.nextCameraMode(cameraMode, 'freeze-fit').mode;
  const keep = Guide.fitsInView(points, view, viewport)
    && view.position.distanceTo(view.target) < fit.distance * 1.05;
  if (anim) {
    if (anim.type !== 'restore' || !keep) {
      anim.endPos.copy(fit.position);
      anim.endTarget.copy(fit.target);
    }
  } else if (!keep) {
    moveCameraTo({ position: toVec(fit.position), target: toVec(fit.target) }, { type: 'settle' });
  }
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
  syncYearHist();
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
  if (selectedEdge) { dropEdgeSelection(); applyTime({ suppressSpawn: true }); }
  // エポック表示中にガイドを始めたら、エポックのバッチは畳む（物語を重ねない）
  if (epochDialog.open) {
    epochQueue.length = 0;
    epochDialog.close();
  }
  clearHistHighlight();
  endLineage();
  if (compare) exitCompare();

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
      mode: cameraMode,
      width: fitViewport().width,
      height: fitViewport().height,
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
  // ガイド中の view offset はガイドが持つ（現在の描画値からは camAnim が補間する）
  if (!wasActive && guideState.active) {
    sheetOffset.current = sheetOffset.target = 0;
    sheetManual = false;
  }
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
  clearHistHighlight();
  sheetManual = false;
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
  const guideOffsetY = curViewOffset.y;
  guideState = Guide.exit(guideState);
  guideTrackFocus = false;
  renderGuideUI();
  // シートが出る場合だけ縦オフセットを引き継ぐ。それ以外（PC 幅など）は即時に 0
  refreshSheetGeom();
  sheetOffset.current = sheetOffset.target = sheetGeom.shown ? guideOffsetY : 0;
  clearViewOffsetNow();
  applyTime({ suppressSpawn: true });
  wakePhysics(); // 物理の対象を通常（年代で表示中のノード）に戻す

  if (savedBeforeGuide) {
    const snap = savedBeforeGuide;
    savedBeforeGuide = null;
    controlsEl.classList.toggle('settings-open', Boolean(snap.settingsOpen));
    settingsBtn.setAttribute('aria-expanded', String(Boolean(snap.settingsOpen)));
    let goal;
    if (snap.mode === 'auto-provisional' && frozenOnce) {
      cameraMode = 'auto-settled';
      goal = Guide.computeFitCamera({
        points: fitPoints(), viewport: fitViewport(), direction: snap.camPos.clone().sub(snap.target),
      });
    } else {
      cameraMode = snap.mode;
      goal = Guide.restoreCamera(
        { position: snap.camPos, target: snap.target, mode: snap.mode, width: snap.width, height: snap.height },
        fitPoints(), fitViewport());
    }
    lastRestore = goal.correction ?? 'refit';
    moveCameraTo({
      position: toVec(goal.position),
      target: toVec(goal.target),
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
  // ガイド中に来たフラグメント変更を、終了後に最新の URL へ追随させる（#59）
  applyNodeFragment('guide-exit');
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

// 系譜の表示中だけ Esc で解除する（エポックのダイアログ・年代ヒストグラムの Esc とは表示が排他）
window.addEventListener('keydown', ev => {
  if (ev.key !== 'Escape' || lineageView === null || guideState.active || bookmarkDialog.open) return;
  ev.preventDefault();
  endLineage({ snap: true });
});

// 照合の Esc は起点の詳細へ戻る
window.addEventListener('keydown', ev => {
  if (ev.key !== 'Escape' || compare === null || guideState.active) return;
  if (aboutDialog.open || epochDialog.open) return;
  if (ev.target instanceof Element && ev.target.closest('input, textarea, select')) return;
  ev.preventDefault();
  exitCompare();
});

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
  camAnim = null;
  epochCamTouched = true;
  if (!guideState.active) sheetManual = true;
  cameraMode = Guide.nextCameraMode(cameraMode, 'controls-start').mode;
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
  guideBrokenMat?.resolution.set(w, h);
  for (const batch of edgeBatches.values()) {
    for (const layer of batch.layers) layer.mat.resolution.set(w, h);
  }
  const resized = viewSize !== null && (viewSize.w !== w || viewSize.h !== h);
  viewSize = { w, h };
  if (histEnabled && !histEl.hidden && histWidth !== mapArea.clientWidth) rebuildYearHist();
  refreshSheetGeom();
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
    // 全景を保つ状態だけ収め直す。手動の視点はアスペクト比だけ更新する
    if (resized && Guide.FULL_VIEW_MODES.has(cameraMode)) {
      if (camAnim) Guide.retargetFitAnim(camAnim, fitPoints(), fitViewport());
      else if (cameraMode === 'auto-provisional') fitProvisional();
      else fitNow();
    }
  }
}
new ResizeObserver(resize).observe(stage);
new ResizeObserver(refreshSheetGeom).observe(detail);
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
let downPointerType = 'mouse'; // click イベントに pointerType が無いブラウザ向け
renderer.domElement.addEventListener('pointerdown', ev => {
  dismissIntro();
  if (ev.isPrimary) {
    downX = ev.clientX; downY = ev.clientY;
    downPointerType = ev.pointerType;
  }
});
renderer.domElement.addEventListener('wheel', dismissIntro, { passive: true });

function pickNode(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  const p = new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1,
                              -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(p, camera);
  // 判定は形に依らず、いま描いている大きさの球で行う
  const hit = pickSphere(ray.ray.origin, ray.ray.direction,
    [...nodeObjs.values()].filter(o => o.appear > 0.3 && o.group.visible && o.mesh.visible)
      .map(o => ({ center: o.group.position, radius: o.mesh.scale.x, node: o.mesh.userData.node })));
  return hit ? hit.node : null;
}
// 地図間リンク（#59）。CROSS_MAP_LINKS / CROSS_MAP_NAMES は任意宣言。リンクが無いノードは空文字を返すだけ。
function crossMapLinkHtml(id) {
  const link = resolveCrossMapLink(CONFIG.CROSS_MAP_LINKS, CONFIG.CROSS_MAP_NAMES, id, lang);
  if (!link) return '';
  const text = tOr(lang, 'crossMapLink', CROSS_MAP_STRINGS[lang].crossMapLink, link.label);
  return crossMapAnchorHtml(link.url, text);
}
function crossMapAnchorHtml(url, text) {
  return `<p class="cross-map-link"><a href="${escHtml(url)}">${escHtml(text)}</a></p>`;
}
// 地図間ワープ（#22）。CROSS_MAP_PEERS は任意宣言。宣言が無ければ何も読まず、何も描かない。
const commonPeers = peerSlugs(CONFIG.CROSS_MAP_PEERS, location.pathname);
const loadCommonNodes = commonPeers.length ? createCommonNodeLoader({
  slugs: commonPeers,
  selfNodes: data.nodes,
  fetchFn: (url, init) => fetch(url, init),
  onError: (slug, err) => console.warn(`cross-map peer unavailable: ${slug}`, err),
}) : null;
// 相手地図の読み込み後、表示中のカードの目印の直前へリンクを足す（カード全体は描き直さない）
async function showCommonLinks(id) {
  const slot = detail.querySelector('template.common-slot');
  if (!slot) return;
  const common = await loadCommonNodes();
  if (!slot.isConnected || selectedId !== id) return; // 描き直し・選択変更後は捨てる
  const links = resolveCommonLinks(common, CONFIG.CROSS_MAP_LINKS, CONFIG.CROSS_MAP_NAMES, id, lang);
  if (!links.length) return;
  slot.insertAdjacentHTML('beforebegin', links.map(link => crossMapAnchorHtml(
    link.url, tOr(lang, 'crossMapLink', CROSS_MAP_STRINGS[lang].crossMapLink, link.label))).join(''));
  refreshSheetGeom();
}
function sourceLinkHtml(n) {
  if (!n.link) return '';
  const text = tOr(lang, 'sourceLink', SOURCE_LINK_STRINGS[lang].sourceLink);
  return `<p class="cross-map-link"><a href="${escHtml(n.link)}" target="_blank" rel="noopener">${escHtml(text)}</a></p>`;
}
function sheetBarHtml() {
  return `<div class="sheet-bar"><button type="button" class="sheet-handle"></button>
    <button id="detailClose" class="close-btn" aria-label="${escHtml(t(lang, 'closeBtn'))}">×</button></div>`;
}
// ---- 二点の照合台（#23） ----
function compareText(key, ...args) {
  return tOr(lang, key, PAIR_COMPARE_STRINGS[lang][key], ...args);
}
function renderCompare() {
  detail.innerHTML = sheetBarHtml() + pairPanelHtml(compare, {
    edges: data.edges,
    nameOf: id => nodeText(lang, byId.get(id)).name,
    typeOf: e => typeLabel(lang, e.type),
    basisOf: e => edgeBasis(lang, e),
    text: compareText,
  });
  detail.classList.add('open');
  document.getElementById('detailClose').addEventListener('click', clearSelection);
  document.getElementById('compareExit').addEventListener('click', exitCompare);
  document.getElementById('compareAgain')?.addEventListener('click', startCompare);
  setSheetStage(sheetStage);
}
// 相手待ちはシートを縮めて地図を空け、結果は広げて読めるようにする
function setCompare(next) {
  compare = next;
  wikiSeq++; // 読込中の Wikipedia 要約が照合の表示に混ざらないようにする
  sheetStage = next.b === null ? 'peek' : 'normal';
  sheetManual = false;
  detail.scrollTop = 0;
  renderCompare();
  applyTime({ suppressSpawn: true });
}
function startCompare() {
  clearHistHighlight();
  endLineage({ apply: false });
  setCompare({ a: selectedId, b: null });
}
// 起点ノードの通常の詳細へ戻る
function exitCompare() {
  selectNode(byId.get(compare.a));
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
  detail.innerHTML = `${sheetBarHtml()}
    <h2>${escHtml(nt.name)}</h2>
    <p>${escHtml(nt.desc)}</p>
    ${nt.epoch ? `<p class="epoch">📖 ${escHtml(nt.epoch)}</p>` : ''}
    ${nt.nobel ? `<p class="nobel">🏅 ${escHtml(nt.nobel)}</p>` : ''}
    <p>${escHtml(t(lang, 'detailFieldLine', nt.field, groupDisplayName(lang, n.group)))}<br>
    ${escHtml(t(lang, 'detailYearLine', yearLabel, conf))}<br>${nt.source ? escHtml(t(lang, 'detailSourceLine', nt.source, n.id)) : `ID: ${escHtml(n.id)}`}</p>
    ${crossMapLinkHtml(n.id)}${loadCommonNodes ? '<template class="common-slot"></template>' : ''}
    ${sourceLinkHtml(n)}
    ${lineageButtonShown(n.id) ? `<button type="button" id="lineageBtn" aria-pressed="${lineageView !== null}">${escHtml(tOr(lang, 'lineageBtn', LINEAGE_STRINGS[lang].lineageBtn))}</button>` : ''}
    <button type="button" id="compareBtn" class="pair-btn">${escHtml(compareText('compareBtn'))}</button>
    <p>${escHtml(t(lang, 'detailRelHeading', Boolean(rel)))}</p><ul>${rel}</ul>
    <div id="wikiSection" class="wiki"></div>`;
  detail.classList.add('open');
  document.getElementById('detailClose').addEventListener('click', clearSelection);
  document.getElementById('lineageBtn')?.addEventListener('click', toggleLineage);
  document.getElementById('compareBtn').addEventListener('click', startCompare);
  setSheetStage(sheetStage);
  if (loadCommonNodes) showCommonLinks(n.id);
}
function setSheetStage(next) {
  sheetStage = next;
  detail.dataset.sheet = next;
  if (next === 'peek') detail.scrollTop = 0;
  const handle = detail.querySelector('.sheet-handle');
  if (handle) {
    handle.setAttribute('aria-expanded', String(next !== 'peek'));
    handle.setAttribute('aria-label', next === 'full'
      ? tOr(lang, 'sheetCollapse', SHEET_STRINGS[lang].sheetCollapse)
      : tOr(lang, 'sheetExpand', SHEET_STRINGS[lang].sheetExpand));
  }
  refreshSheetGeom();
}
function moveSheet(action) {
  const next = nextSheetStage(sheetStage, action);
  if (next === 'closed') { clearSelection(); return; }
  sheetManual = false;
  setSheetStage(next);
}
// ハンドル（縮小段では名前の行も）のタップと縦スワイプで段階を移る
const SWIPE_PX = 24;
let sheetSwipe = null;
let sheetSwiped = false; // スワイプ直後の click では段を進めない
const sheetGrip = target => target.closest('.sheet-handle') ?? (sheetStage === 'peek' ? target.closest('h2') : null);
detail.addEventListener('pointerdown', ev => {
  sheetSwiped = false;
  const grip = sheetGeom.shown && ev.isPrimary ? sheetGrip(ev.target) : null;
  if (!grip) return;
  sheetSwipe = { id: ev.pointerId, y: ev.clientY };
  grip.setPointerCapture(ev.pointerId);
});
detail.addEventListener('pointerup', ev => {
  if (sheetSwipe?.id !== ev.pointerId) return;
  const dy = ev.clientY - sheetSwipe.y;
  sheetSwipe = null;
  if (Math.abs(dy) <= SWIPE_PX) return;
  sheetSwiped = true;
  moveSheet(dy < 0 ? 'swipeUp' : 'swipeDown');
});
detail.addEventListener('pointercancel', () => { sheetSwipe = null; });
detail.addEventListener('click', ev => {
  // detail が 0 の click はキーボード操作
  if (sheetSwiped && ev.detail !== 0) { sheetSwiped = false; return; }
  if (sheetGeom.shown && sheetGrip(ev.target)) moveSheet('tap');
});
function clearSelection() {
  dropEdgeSelection();
  endLineage({ apply: false });
  compare = null;
  selectedId = null;
  wikiSeq++;
  renderDetailDefault();
  detail.classList.remove('open');
  sheetManual = false;
  refreshSheetGeom();
  applyTime();
}
renderer.domElement.addEventListener('click', ev => {
  if (guideState.active) return; // ガイド中は選択・解除とも無効
  if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 5) return;
  // ノードの判定を常に先にする。球に当たらなかったときだけ線を調べる
  const picked = pickNode(ev);
  const tap = pairCompareTap(compare, picked?.id ?? null);
  if (tap.handled) {
    if (tap.state !== compare) setCompare(tap.state);
    return;
  }
  if (picked) { selectNode(picked); return; }
  const rec = pickEdgeAt(ev, ev.pointerType || downPointerType);
  clearHistHighlight();
  if (rec) selectEdge(rec, ev.clientY);
  else clearSelection();
});

// ---- 線の証拠票（#24） ----
const edgeCard = createEdgeCard(mapArea, {
  onClose: () => clearSelection(),
});
function pickEdgeAt(ev, pointerType) {
  // エポック表示中は選択の強調を使わないので、線も選ばない
  if (epochPulse !== null) return null;
  const r = renderer.domElement.getBoundingClientRect();
  const point = { x: ev.clientX - r.left, y: ev.clientY - r.top };
  camera.updateMatrixWorld();
  const toView = id => pos.get(id).clone().applyMatrix4(camera.matrixWorldInverse);
  const toScreen = v => {
    const q = new THREE.Vector3(v.x, v.y, v.z).applyMatrix4(camera.projectionMatrix);
    return { x: (q.x + 1) * r.width / 2, y: (1 - q.y) * r.height / 2 };
  };
  const circles = [];
  for (const [id, o] of nodeObjs) {
    if (!(o.appear > 0.3 && o.group.visible)) continue;
    const v = toView(id);
    if (v.z > -camera.near) continue;
    circles.push({ ...toScreen(v), r: worldRadiusToPx(o.mesh.scale.x, -v.z, r.height) });
  }
  if (nodeBlocks(point, circles, nodeGuardPx(pointerType))) return null;
  const segments = [];
  for (const rec of edgeObjs) {
    if (!rec.timeVisible) continue;
    const alpha = Math.max(...edgeBatches.get(rec.batchKey).layers.map(layer => layer.alpha.array[rec.slot]));
    if (!edgePickable(alpha, EDGE_STYLES[rec.type].opacity * EDGE_NORMAL_ALPHA_SCALE)) continue;
    const clipped = clipSegmentNear(toView(rec.edge.s), toView(rec.edge.t), camera.near);
    if (clipped) segments.push({ a: toScreen(clipped[0]), b: toScreen(clipped[1]), item: rec });
  }
  return pickEdge(segments, point, tolerancePx(pointerType));
}
function renderEdgeCard() {
  const e = selectedEdge.edge;
  const name = id => nodeText(lang, byId.get(id)).name || id;
  styleEdgeBadge(edgeCard.badge, e.type);
  edgeCard.show({
    from: name(e.s),
    to: name(e.t),
    basis: basisView(edgeBasis(lang, e), e.basis),
    source: sourceLabel(lang, e.source),
  }, (key, ...args) => tOr(lang, key, EDGE_CARD_STRINGS[lang][key], ...args), { atTop: selectedEdgeAtTop });
}
// 状態と札だけを片付ける。線の太さは呼び出し側の applyTime() が戻す
function dropEdgeSelection() {
  if (!selectedEdge) return;
  selectedEdge = null;
  edgeCard.hide();
}
function selectEdge(rec, clientY) {
  if (selectedId !== null) clearSelection();
  selectedEdge = rec;
  const area = mapArea.getBoundingClientRect();
  selectedEdgeAtTop = clientY > area.top + area.height / 2;
  renderEdgeCard();
  applyTime({ suppressSpawn: true });
}
window.addEventListener('keydown', ev => {
  if (ev.key !== 'Escape' || !selectedEdge || aboutDialog.open || epochDialog.open) return;
  ev.preventDefault();
  clearSelection();
});

function selectNode(n) {
  clearHistHighlight();
  compare = null;
  dropEdgeSelection();
  if (lineageOn) {
    if (n.id !== selectedId) {
      if (hasLineageEdge(n.id, data.edges, lineageTypes)) {
        lineageLabelMemory.retarget(n.id);
        lineageView = null; // 新しい描き出し
      } else {
        endLineage({ apply: false });
      }
    }
  }
  selectedId = n.id;
  sheetStage = 'peek';
  sheetManual = false;
  renderDetail(n);
  loadWiki(n);
  applyTime();
}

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
// ---- ポスター書き出し（Issue #28） ----
// index.html を変えずに済むよう、ボタンは地図領域へ足す（ガイド中は #controls が inert になる）
const posterBtn = document.createElement('button');
posterBtn.type = 'button';
posterBtn.id = 'posterBtn';
posterBtn.className = 'map-btn';
mapArea.appendChild(posterBtn);
const posterText = (key, ...args) => tOr(lang, key, POSTER_STRINGS[lang][key], ...args);
function renderPosterBtn() {
  posterBtn.textContent = posterText('posterBtn');
  posterBtn.setAttribute('aria-label', posterText('posterBtnAria'));
}
renderPosterBtn();

// ガイド中の辺の札は DOM なので、出ていれば同じ位置へ描き写す
function drawPosterEdgeTag(ctx) {
  if (edgeTagEl.hidden) return;
  const w = edgeTagEl.offsetWidth, h = edgeTagEl.offsetHeight;
  const x = parseFloat(edgeTagEl.style.left), y = parseFloat(edgeTagEl.style.top);
  if (!(w > 0 && Number.isFinite(x) && Number.isFinite(y))) return;
  const css = getComputedStyle(edgeTagEl);
  ctx.fillStyle = css.backgroundColor;
  ctx.strokeStyle = css.borderTopColor;
  ctx.lineWidth = 2;
  ctx.setLineDash(css.borderTopStyle === 'dashed' ? [4, 3] : css.borderTopStyle === 'dotted' ? [2, 2] : []);
  ctx.beginPath();
  ctx.roundRect(x - w / 2 + 1, y - h / 2 + 1, w - 2, h - 2, h / 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = css.color;
  ctx.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(edgeTagEl.textContent, x, y);
}

// 現在の状態を合成したキャンバスを作る。WebGL は倍率を上げて1回描き、写し取ったら元の倍率で描き直す。
// 同じタスク内で戻すので、途中の状態は画面に出ない。
async function composePoster() {
  // 消失中に描くと地図の欠けた画像になるので、失敗として扱う
  if (renderer.getContext().isContextLost()) throw new Error('WebGL context lost');
  const bgImage = bgTexture.blob ? await createImageBitmap(bgTexture.blob) : null;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const mapW = Math.max(stage.clientWidth, 1), mapH = Math.max(stage.clientHeight, 1);
  const mapName = t(lang, 'docTitle');
  const range = yearRange(data.nodes.map(n => n.year), currentYear(), y => (y === START_YEAR ? timeLabelText(y, lang) : formatYear(y, lang)));
  const layout = layoutPoster({
    mapW, mapH,
    title: t(lang, 'siteTitle'),
    mapName: posterText('posterMapName', mapName),
    yearText: posterText('posterYearRange', range.from, range.to),
    sections: legendSections(),
    measure: (text, font) => { ctx.font = font; return ctx.measureText(text).width; },
  });
  const scale = posterScale({
    mapW, mapH, width: layout.width, height: layout.height, maxSide: renderer.capabilities.maxTextureSize,
  });
  canvas.width = Math.floor(layout.width * scale);
  canvas.height = Math.floor(layout.height * scale);
  ctx.scale(scale, scale);
  ctx.fillStyle = hexColor(THEME.background);
  ctx.fillRect(0, 0, layout.width, layout.height);

  const { map } = layout;
  ctx.save();
  ctx.translate(map.x, map.y);
  ctx.beginPath();
  ctx.rect(0, 0, map.w, map.h);
  ctx.clip();
  if (bgImage) {
    const pattern = ctx.createPattern(bgImage, 'repeat');
    pattern.setTransform(new DOMMatrix().scale(bgTexture.tile / bgImage.width, bgTexture.tile / bgImage.height));
    ctx.globalAlpha = bgTexture.opacity;
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, map.w, map.h);
    ctx.globalAlpha = 1;
    bgImage.close();
  }
  const screenRatio = renderer.getPixelRatio();
  try {
    renderer.setPixelRatio(scale);
    renderer.render(scene, camera);
    ctx.drawImage(renderer.domElement, 0, 0, map.w, map.h);
  } finally {
    renderer.setPixelRatio(screenRatio);
    renderer.render(scene, camera);
    prevRendered = false; // 書き出しにかかった時間を描画品質の自動調整に数えない
  }
  drawPosterEdgeTag(ctx);
  ctx.restore();
  drawPosterOps(ctx, layout.ops);
  return { canvas, scale, fileName: posterFileName(mapName, range.to) };
}

let posterBusy = false;
async function exportPoster() {
  if (posterBusy) return;
  posterBusy = true;
  try {
    const { canvas, fileName } = await composePoster();
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('toBlob returned null');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  } catch (err) {
    console.error('Poster export failed:', err);
    window.alert(posterText('posterError'));
  } finally {
    posterBusy = false;
  }
}
posterBtn.addEventListener('click', exportPoster);
// ---- ポスター書き出しここまで ----

setupSlider();
renderViewModeBtn();

onLangChange(nextLang => {
  lang = nextLang;
  stories = localizeStories(STORIES, lang);
  updateLabelMetrics();
  labelStore.rebuild();
  fitCheckPending = true;
  renderLegend();
  renderMapChips();
  renderLegendToggle();
  updatePlayBtnUI();
  renderViewModeBtn();
  renderPosterBtn();
  renderStateUi();
  if (histEnabled) updateHistLabel();
  applyTime({ suppressSpawn: true }); // ラベル差し替えの再描画もここで要求される
  if (compare) {
    renderCompare();
  } else if (selectedId && byId.has(selectedId)) {
    const n = byId.get(selectedId);
    renderDetail(n);
    loadWiki(n);
  } else {
    renderDetailDefault();
  }
  if (selectedEdge) renderEdgeCard();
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
  fitOnFreeze();
  settleViewState();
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
    const c = groupCenter.get(clusterKeyOf(n));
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
      dotPos.array.set([p.x, p.y, p.z], nodeIndex.get(id) * 3);
      dotPos.needsUpdate = true;
      _changedIds.add(id);
    }
  }
  movedIds.clear();
  if (_changedIds.size === 0) return false;
  for (const rec of edgeObjs) {
    const e = rec.edge;
    if (!_changedIds.has(e.s) && !_changedIds.has(e.t)) continue;
    edgeBatches.get(rec.batchKey).write(rec.slot, pos.get(e.s), pos.get(e.t));
  }
  for (const batch of edgeBatches.values()) {
    const uploaded = batch.flushPositions();
    if (uploaded.pos) perf.count('edgePositionUpload');
    if (uploaded.dist) perf.count('edgeDistanceUpload');
  }
  return true;
}

// 初期カメラ配置（動きを減らす設定では静止配置の実座標に合わせる）
{
  camera.position.set(0, 34, 128);
  controls.target.set(0, 0, 0);
  if (reducedMotion || bakedStart) {
    cameraMode = 'auto-settled';
    fitNow();
  } else {
    cameraMode = 'auto-provisional';
    fitProvisional();
  }
}

// 動きを減らす設定の動的切替
reducedQuery.addEventListener('change', ev => {
  reducedMotion = ev.matches;
  for (const batch of edgeBatches.values()) batch.setReduced(reducedMotion);
  if (guideBrokenMat) guideBrokenMat.uniforms.brokenStatic.value = reducedMotion ? 1 : 0;
  invalidate();
  guideState = Guide.setReduced(guideState, reducedMotion);
  updateEpochCard(card => EpochAuto.setReduced(card, reducedMotion));
  if (reducedMotion) {
    dispatchBloom({ type: 'reduced' });
    controls.autoRotate = false;
    autoRotateFade = null;
    controls.autoRotateSpeed = AUTO_ROTATE_SPEED;
    if (introOpen) {
      introEl.classList.add('intro-compact', 'intro-ready');
      introHighlightActive = true;
    }
    // まだ広がっていないノード（起動直後、または年代を進めて原点付近に出現した直後）は、
    // 静止配置か収束済みの隣接ノードの近くへ即座に置き直す。収束済みのノードは現在位置を保持する。
    // あわせて、一度も収束していない場合（#4 の初期カメラの判断）は、配置の置き換え後に
    // 仮 fit をやり直すため replaceLayout として記録する。
    const replaceLayout = !physicsFrozen && !frozenOnce;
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
      if (guideState.active) applyViewOffset(camAnim.endOffset.x, camAnim.endOffset.y);
      else clearViewOffsetNow();
      camAnim = null;
      controls.update();
    }
    if (replaceLayout) {
      fitCheckPending = true;
      // 一度も収束していない起動直後の切替は、動きを減らす設定での起動と同じ扱い
      if (cameraMode === 'auto-provisional') {
        syncPositions();
        cameraMode = Guide.nextCameraMode(cameraMode, 'reduced-start').mode;
        fitNow();
      }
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
    // ドラッグ中に全景を追うとカメラが引き続けるので、手動の視点に切り替える
    cameraMode = Guide.nextCameraMode(cameraMode, 'node-drag-confirm').mode;
    camAnim = null;
    epochCamTouched = true;
    sheetManual = true;
    clearViewOffsetNow();
    dragId = dragCandidate;
    // 候補の間にカメラが動いていても跳ばないよう、平面とオフセットを取り直す
    const p0 = pos.get(dragId);
    camera.updateMatrixWorld();
    dragPlane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), p0);
    const grabbed = dragPoint({ clientX: dragStartX, clientY: dragStartY });
    if (grabbed) dragOffset.copy(p0).sub(grabbed);
    else dragOffset.set(0, 0, 0);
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

// ---- 深リンク #node=<ID>（#59）と状態つき共有URL #s=（#21）。初回ロードと hashchange。不正・存在しない ID は何もしない ----
let fragmentState = { pending: false };
let statePending = false; // ガイド中に #s= が来た（終了時に反映する）
function applyNodeFragment(type = 'hash') {
  const { state, nodeHash } = parseStateFragment(location.hash);
  if (type === 'hash') statePending = false;
  if (state && (type === 'hash' || statePending)) {
    fragmentState = { pending: false };
    if (guideState.active) { statePending = true; return; }
    statePending = false;
    // #s= の n があれば #node= より優先する
    applyViewState(state, state.n ?? reduceFragment(fragmentState, {
      type: 'hash', hash: nodeHash, guideActive: false, has: id => byId.has(id),
    }).select);
    return;
  }
  if (state) return;
  const r = reduceFragment(fragmentState, {
    type, hash: nodeHash, guideActive: guideState.active, has: id => byId.has(id),
  });
  fragmentState = r.state;
  if (r.select === null) return;
  const n = byId.get(r.select);
  dismissIntro();
  if (n.year != null && n.year > currentYear()) setPlayYear(Number(slider.max));
  selectNode(n);
}

// ---- 状態の保存・共有（#21） ----
// 配置が収束する前に当てた視点は、収束した時点でもう一度合わせる（その間に操作があればやめる）
let viewPending = null; // { state, id, position, target }

// state: 検証済みの状態。id: 選択するノード（地図に無ければ選択しない）
function applyViewState(state, id = state.n) {
  dismissIntro();
  if (epochDialog.open) {
    epochQueue.length = 0;
    // close イベントは非同期。後から自動回転を戻されると視点がずれるので、先に破棄する
    epochAutoRotateHold = null;
    epochDialog.close();
  }
  if (playing) {
    playing = false;
    updatePlayBtnUI();
  }
  clearHistHighlight();
  endLineage({ apply: false });
  setPlayYear(restoreYear(state.y, Number(slider.min)));
  applyTime({ suppressSpawn: reducedMotion || bakedStart });
  const n = id === null ? undefined : byId.get(id);
  if (n) selectNode(n);
  else clearSelection();
  syncYearHist();

  controls.autoRotate = false;
  autoRotateFade = null;
  controls.autoRotateSpeed = AUTO_ROTATE_SPEED;
  camAnim = null;
  // 全景追従（fit）に引き戻されないよう、手動の視点にする
  cameraMode = Guide.nextCameraMode(cameraMode, 'select-move').mode;
  clearViewOffsetNow();
  camera.position.fromArray(state.c);
  controls.target.fromArray(state.t);
  controls.update();
  viewPending = {
    state, id: n?.id ?? null, position: camera.position.clone(), target: controls.target.clone(),
  };
  if (physicsFrozen) settleViewState({ instant: true });
  invalidate();
}

function settleViewState({ instant = false } = {}) {
  const p = viewPending;
  if (!p) return;
  viewPending = null;
  const untouched = !guideState.active && cameraMode === 'manual' && selectedId === p.id
    && camera.position.distanceTo(p.position) < 0.5 && controls.target.distanceTo(p.target) < 0.5;
  if (!untouched || p.id === null) return;
  const view = restoreView(p.state, pos.get(p.id), fitViewport());
  moveCameraTo({
    position: toVec(view.position),
    target: toVec(view.target),
    viewOffset: { x: 0, y: curViewOffset.y },
  }, { type: 'state', instant });
}

const stateText = (key, ...args) => tOr(lang, key, STATE_STRINGS[lang][key], ...args);
const currentViewState = () => makeState({
  position: camera.position, target: controls.target, selectedId, year: currentYear(),
});
const makeEl = (tag, props = {}) => Object.assign(document.createElement(tag), props);

const stateRow = makeEl('div', { className: 'row state-row' });
const shareBtn = makeEl('button', { type: 'button', id: 'shareBtn' });
const bookmarkBtn = makeEl('button', { type: 'button', id: 'bookmarkBtn' });
const shareStatus = makeEl('span', { className: 'share-status' });
shareStatus.setAttribute('role', 'status');
const shareUrlBox = makeEl('input', { type: 'text', className: 'share-url', readOnly: true, hidden: true });
stateRow.append(shareBtn, bookmarkBtn, shareStatus, shareUrlBox);
legend.before(stateRow);

const bookmarkDialog = makeEl('dialog', { id: 'bookmarkDialog' });
bookmarkDialog.setAttribute('closedby', 'any');
bookmarkDialog.setAttribute('aria-labelledby', 'bookmarkTitle');
const bookmarkTitle = makeEl('h2', { id: 'bookmarkTitle' });
const bookmarkForm = makeEl('form', { className: 'bookmark-form' });
const bookmarkNameLabel = makeEl('span');
const bookmarkNameInput = makeEl('input', { type: 'text', maxLength: BOOKMARK_NAME_MAX, autocomplete: 'off' });
const bookmarkLabel = makeEl('label');
bookmarkLabel.append(bookmarkNameLabel, bookmarkNameInput);
const bookmarkSaveBtn = makeEl('button', { type: 'submit' });
bookmarkForm.append(bookmarkLabel, bookmarkSaveBtn);
const bookmarkMessage = makeEl('p', { className: 'note' });
bookmarkMessage.setAttribute('role', 'status');
const bookmarkList = makeEl('ul', { className: 'bookmark-list' });
const bookmarkEmpty = makeEl('p', { className: 'note' });
const bookmarkCloseBtn = makeEl('button', { type: 'button' });
const bookmarkActions = makeEl('div', { className: 'dialog-actions' });
bookmarkActions.append(bookmarkCloseBtn);
bookmarkDialog.append(bookmarkTitle, bookmarkForm, bookmarkMessage, bookmarkList, bookmarkEmpty, bookmarkActions);
document.body.append(bookmarkDialog);
installLightDismissFallback(bookmarkDialog);

const bookmarkKey = bookmarkStorageKey(STORAGE_KEY);
function readBookmarks() {
  try {
    return parseBookmarks(window.localStorage.getItem(bookmarkKey));
  } catch {
    return [];
  }
}
function writeBookmarks(list) {
  try {
    window.localStorage.setItem(bookmarkKey, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

function renderBookmarks() {
  const list = readBookmarks();
  bookmarkList.replaceChildren(...list.map(({ name, state }) => {
    const li = makeEl('li');
    const load = makeEl('button', { type: 'button', className: 'bookmark-load', textContent: name });
    load.addEventListener('click', () => {
      bookmarkDialog.close();
      applyViewState(state);
    });
    const del = makeEl('button', { type: 'button', textContent: stateText('bookmarkDelete') });
    del.setAttribute('aria-label', stateText('bookmarkDeleteAria', name));
    del.addEventListener('click', () => {
      const ok = writeBookmarks(removeBookmark(readBookmarks(), name));
      bookmarkMessage.textContent = ok ? '' : stateText('bookmarkSaveFailed');
      renderBookmarks();
      bookmarkNameInput.focus();
    });
    li.append(load, del);
    return li;
  }));
  bookmarkEmpty.hidden = list.length > 0;
}

function renderStateUi() {
  shareBtn.textContent = stateText('shareBtn');
  bookmarkBtn.textContent = stateText('bookmarkBtn');
  shareStatus.textContent = '';
  shareUrlBox.hidden = true;
  shareUrlBox.setAttribute('aria-label', stateText('shareUrlLabel'));
  bookmarkTitle.textContent = stateText('bookmarkTitle');
  bookmarkNameLabel.textContent = stateText('bookmarkName');
  bookmarkSaveBtn.textContent = stateText('bookmarkSave');
  bookmarkCloseBtn.textContent = stateText('bookmarkClose');
  bookmarkEmpty.textContent = stateText('bookmarkEmpty');
  bookmarkMessage.textContent = '';
  renderBookmarks();
}
renderStateUi();

shareBtn.addEventListener('click', async () => {
  dismissIntro();
  const url = buildStateUrl(location.href, currentViewState());
  shareStatus.textContent = '';
  shareUrlBox.hidden = true;
  try {
    await navigator.clipboard.writeText(url);
    shareStatus.textContent = stateText('shareCopied');
  } catch {
    // 非セキュアな配信や権限拒否では、手で写せるように URL を出す
    shareStatus.textContent = stateText('shareFailed');
    shareUrlBox.value = url;
    shareUrlBox.hidden = false;
    shareUrlBox.select();
  }
});
bookmarkBtn.addEventListener('click', () => {
  dismissIntro();
  bookmarkMessage.textContent = '';
  bookmarkNameInput.value = '';
  renderBookmarks();
  bookmarkDialog.showModal();
  bookmarkNameInput.focus();
});
bookmarkCloseBtn.addEventListener('click', () => bookmarkDialog.close());
bookmarkForm.addEventListener('submit', ev => {
  ev.preventDefault();
  const name = normalizeBookmarkName(bookmarkNameInput.value);
  if (!name) {
    bookmarkMessage.textContent = stateText('bookmarkNeedName');
    return;
  }
  const ok = writeBookmarks(addBookmark(readBookmarks(), name, currentViewState()));
  bookmarkMessage.textContent = ok ? '' : stateText('bookmarkSaveFailed');
  if (ok) bookmarkNameInput.value = '';
  renderBookmarks();
});
// ---- 状態の保存・共有ここまで ----

window.addEventListener('hashchange', () => applyNodeFragment('hash'));
applyNodeFragment('hash');

if (engineDebug) {
  window.__mapEngineDebug = Object.freeze({
    epochEvents: epochEventLog,
    bgTexture() {
      return {
        loaded: Boolean(bgTexture.layer), opacity: bgTexture.opacity ?? null, tile: bgTexture.tile ?? null,
        width: bgTexture.width ?? null, height: bgTexture.height ?? null,
        gpuBytes: bgTexture.width ? gpuBytes(bgTexture.width, bgTexture.height) : 0,
      };
    },
    nodeScreenPos(id) {
      const point = pos.get(id)?.clone().project(camera);
      if (!point) return null;
      const r = renderer.domElement.getBoundingClientRect();
      return { x: r.left + (1 + point.x) * r.width / 2, y: r.top + (1 - point.y) * r.height / 2 };
    },
    nodeScreenRect(id) {
      const o = nodeObjs.get(id);
      const center = this.nodeScreenPos(id);
      if (!o || !center) return null;
      const depth = pos.get(id).clone().sub(camera.position).dot(camera.getWorldDirection(new THREE.Vector3()));
      const boost = id === selectedId ? SELECTED_BOOST : 1;
      return { ...center, r: worldRadiusToPx(o.baseR * boost, depth, Math.max(stage.clientHeight, 1)) };
    },
    viewOffset() {
      return { cur: { ...curViewOffset }, current: sheetOffset.current, target: sheetOffset.target, manual: sheetManual };
    },
    sheetTop() {
      return sheetGeom.shown ? sheetGeom.sheetTop + sheetGeom.stageTop : null;
    },
    nodeWorldPos(id) {
      const p = pos.get(id);
      return p ? { x: p.x, y: p.y, z: p.z } : null;
    },
    materials() {
      const nodes = [...nodeObjs.values()];
      const mats = nodes.map(o => o.mesh.material);
      return {
        preset: materialName,
        roughness: [...new Set(mats.map(m => m.roughness))],
        metalness: [...new Set(mats.map(m => m.metalness))],
        flatShading: [...new Set(mats.map(m => m.flatShading))],
      };
    },
    stats() {
      const points = fitPoints();
      const show = [...labelStore.active.values()];
      return {
        cameraMode,
        fits: Guide.fitsInView(points, currentView(), fitViewport()),
        distance: camera.position.distanceTo(controls.target),
        camera: camera.position.toArray(),
        target: controls.target.toArray(),
        physicsFrozen,
        scheduled: scheduler.scheduled,
        drawCalls: renderer.info.render.calls,
        textures: renderer.info.memory.textures,
        labels: {
          shown: show.filter(r => r.target === 1).length,
          active: labelStore.active.size,
          idle: labelStore.idle.size,
          pending: show.filter(r => r.show !== r.target).length,
          ...labelStore.stats,
          rects: Object.fromEntries([...labelRects].filter(([id]) => labelStore.active.get(id)?.target === 1)
            .map(([id, v]) => [id, { ...v.rect, dx: v.dx, dy: v.dy, tier: v.tier }])),
        },
        quality: {
          tier: quality.tier,
          pixelRatio: renderer.getPixelRatio(),
          glowQuality,
          glowsVisible: [...nodeObjs.values()].filter(o => o.glow?.visible).length,
        },
        lastRestore,
      };
    },
    edgeFlow() {
      // 純関数を再計算せず、描画に使うバッファから読む
      const particles = flowOwners.slice(0, flowCount).map((o, i) => {
        const x = flowPos.getX(i), y = flowPos.getY(i), z = flowPos.getZ(i);
        const from = pos.get(o.s), to = pos.get(o.t);
        const d = _edgeDir.subVectors(to, from);
        const u = ((x - from.x) * d.x + (y - from.y) * d.y + (z - from.z) * d.z) / (d.lengthSq() || 1);
        return { s: o.s, t: o.t, u, x, y, z, a: flowColor.getW(i) };
      });
      const edges = [...new Set(flowOwners.slice(0, flowCount))].map(o => ({ ...o }));
      return { active: flowCount > 0, count: flowCount, edges, particles };
    },
    lineage() {
      if (lineageView === null) return null;
      const v = lineageView;
      const levels = [];
      for (let d = 0; d <= v.result.maxDepth; d++) levels.push(lineageLevel(d, v.elapsed, v.reduced));
      return {
        nodes: Object.fromEntries(v.result.nodes),
        edges: edgeObjs.filter(r => r.lineage).map(r => ({
          s: r.edge.s, t: r.edge.t, depth: v.result.edgeDepth.get(r.edge),
          ...r.lineageAlpha, // 直近の描画で setAlpha に渡した値
        })),
        elapsed: v.elapsed, duration: v.duration, levels, truncated: v.result.truncated,
        nodeFactors: Object.fromEntries([...v.result.nodes.keys()].map(id => [id, lineageNodeFactor(v, id)])),
      };
    },
    setLineage(on) {
      if (on) startLineage();
      else if (lineageOn) endLineage({ snap: true });
    },
    focusLevel() { return focusLevel; },
    frameNo() { return frameNo; },
    selectedEdge() {
      return selectedEdge && { s: selectedEdge.edge.s, t: selectedEdge.edge.t };
    },
    select(id) {
      const n = byId.get(id);
      if (n && !guideState.active) selectNode(n);
    },
    clearSelection() {
      clearSelection();
    },
    epochPulse() {
      return epochPulse && {
        nodeId: epochPulse.nodeId,
        related: [...epochPulse.related],
        t: epochPulse.t,
        gain: pulseGain(epochPulse, reducedMotion),
      };
    },
    screenOf(id) {
      const p = pos.get(id);
      return p && Guide.projectToScreen(p, currentView(), fitViewport());
    },
    viewState() { return currentViewState(); },
    physicsFrozen() { return physicsFrozen; },
    viewMode() {
      return { mode: viewMode.mode, zScale: viewMode.zScale, animating: !!viewMode.anim, pinned: !!viewBaseZ };
    },
    yearHist() {
      const rect = histEl.getBoundingClientRect();
      const objs = [...nodeObjs.entries()];
      return {
        enabled: histEnabled,
        visible: histEnabled && !histEl.hidden,
        inert: histEl.inert,
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        binCount: histBins.length,
        binWidth: histBins.length ? histInnerWidth() / histBins.length : 0,
        bins: histBins.map(({ count, yearLo, yearHi, yearMin, yearMax, density, ids }) =>
          ({ count, yearLo, yearHi, yearMin, yearMax, density, ids: [...ids] })),
        selected: histSelected,
        yearNodeCount: data.nodes.filter(n => n.year != null).length,
        currentYear: currentYear(),
        selectedId,
        lit: histBinIds ? objs.filter(([, o]) => o.dim === 1).map(([id]) => id) : null,
        spawning: objs.filter(([, o]) => o.spawnLeft > 0).length,
        hidden: objs.filter(([, o]) => !o.timeVisible).map(([id]) => id),
        lastJump: histLastJump && { ...histLastJump },
      };
    },
    jumpToBin(k) {
      jumpToBin(k);
    },
    setQualityTier(n) {
      quality.force(n, performance.now());
      invalidate();
    },
    spin(radPerSec) {
      spinSpeed = Number(radPerSec) || 0;
      if (spinSpeed) controls.autoRotate = false;
      invalidate();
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

function brokenGuideMaterial(type) {
  if (!guideBrokenMat) {
    guideBrokenMat = new LineMaterial({ transparent: true, resolution: guideLineMat.resolution.clone() });
    applyBrokenShader(guideBrokenMat, reducedMotion);
  }
  const st = EDGE_STYLES[type] ?? EDGE_STYLES[EDGE_DEFAULT];
  guideBrokenMat.color.setHex(st.color);
  guideBrokenMat.linewidth = st.guideWidth ?? 4;
  return guideBrokenMat;
}

function updateGuideLine(idA, idB, type, edge) {
  setGuideLineStyle(type);
  const broken = brokenEdges.has(edge);
  guideLine.material = broken ? brokenGuideMaterial(type) : guideLineMat;
  // 断絶の表現は向きを持つので、ストーリーの順ではなく辺の始点→終点に合わせる
  updateGuideLineVerts(broken ? edge.s : idA, broken ? edge.t : idB);
  guideLine.visible = true;
}

// ---- ラベルの配置と反映 ----
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _labelPos = new THREE.Vector3();
const _tmp = new THREE.Vector3();
let dotsWereVisible = false;
const releaseMemory = createReleaseMemory();

// 表示するラベルを決めて状態を合わせ、スプライトへ反映する。フェードが未達なら true
function updateLabels(focus, activeCur, W, H, dt) {
  camera.getWorldDirection(_camDir);
  _right.setFromMatrixColumn(camera.matrixWorld, 0);
  _up.setFromMatrixColumn(camera.matrixWorld, 1);
  // 等倍の高さと、最小表示高さに持ち上げた後のラベル中心
  const measure = (id, o) => {
    const m = labelMetrics.get(id);
    _labelPos.copy(o.group.position);
    _labelPos.y += o.tag.y;
    const depthNat = _tmp.copy(_labelPos).sub(camera.position).dot(_camDir);
    const hNat = m.h / worldPerPx(Math.max(depthNat, 0.01));
    const s = labelScale(hNat);
    const lift = o.tag.y + (s - 1) * m.h / 2;
    _labelPos.y = o.group.position.y + lift;
    const depth = _tmp.copy(_labelPos).sub(camera.position).dot(_camDir);
    return { m, s, hNat, lift, depth };
  };

  let pending = 0;
  if (focus) {
    const entries = [activeCur.idA, activeCur.idB]
      .filter(id => nodeObjs.get(id).appear > 0.01)
      .map(id => ({ id, tier: TIER.force }));
    labelStore.reconcile(entries);
    labelStore.finish(); // 主役はフェードさせず、それ以外は即時に消す
    bloomSnap = false;
    for (const { id } of entries) Object.assign(nodeObjs.get(id), { nudgeX: 0, nudgeY: 0 });
    labelRects = new Map();
  } else {
    const mem = releaseMemory.frame(labelStore, focusActive || selectedId !== null);
    // 選択を残す系譜の解除フレームだけ、系譜に入る直前の表示集合を前回表示として使う
    const lsnap = lineageLabelSnap && !mem.released && selectedId !== null;
    const pre = lsnap ? lineageLabelMemory.release(selectedId) : null;
    const candidates = [];
    for (const [id, o] of nodeObjs) {
      if (!(o.appear > 0.01) || !(o.tag.opacity >= LABEL_MIN_OPACITY)) continue;
      const { m, s, hNat, depth } = measure(id, o);
      // 描画されない深度は投影しない
      if (!(depth > camera.near && depth < camera.far)) continue;
      const node = projectWorld(o.group.position, W, H, camera.position, _camDir);
      if (node.x < -32 || node.x > W + 32 || node.y < -32 || node.y > H + 32) continue;
      const center = projectWorld(_labelPos, W, H, camera.position, _camDir);
      const px = s / worldPerPx(depth);
      candidates.push({
        id, x: center.x, y: center.y, halfW: m.w * px / 2, halfH: m.h * px / 2,
        hNat, depth, tier: o.tag.tier, degree: o.deg,
        wasShown: lsnap ? pre.has(id) : mem.wasShown(id),
      });
    }
    const { shown, placed } = layoutLabels(candidates, {
      width: W, height: H, near: camera.near, far: camera.far,
    });
    for (const { id, tier } of shown) {
      const o = nodeObjs.get(id);
      const at = placed.get(id);
      o.nudgeX = at.dx;
      o.nudgeY = at.dy;
      at.tier = tier;
    }
    labelRects = placed;
    labelStore.reconcile(shown);
    if (epochLabelSnap || bloomSnap || mem.released || lsnap) {
      labelStore.finish();
      epochLabelSnap = false;
      bloomSnap = false;
    }
    lineageLabelSnap = false;
    pending = labelStore.step(dt, reducedMotion);
  }

  for (const [id, rec] of labelStore.active) {
    const o = nodeObjs.get(id);
    const { m, s, lift, depth } = measure(id, o);
    const wpp = worldPerPx(Math.max(depth, 0.01));
    o.label.scale.set(m.w * s, m.h * s, 1);
    o.label.position.set(0, lift, 0)
      .addScaledVector(_right, o.nudgeX * wpp)
      .addScaledVector(_up, -o.nudgeY * wpp);
    o.label.material.opacity = o.tag.opacity * rec.show;
    if (focusActive || filterActive || lineageView !== null) o.label.material.opacity *= o.tag.focus ?? 1;
    o.label.visible = true;
  }
  return pending > 0;
}

// 辺1本の不透明度（細線・太線）。dim の振り分けは edgeAlphas に任せる
function edgeAlphaOf(rec, edgeMode, dim, activeCur, passedPairs, pulse = 1) {
  const e = rec.edge;
  const focus = edgeMode === 'focus';
  return (edgeAlphas({
    mode: edgeMode,
    opacity: EDGE_STYLES[rec.type].opacity,
    appear: rec.appear,
    dim,
    pulse,
    normalScale: EDGE_NORMAL_ALPHA_SCALE,
    active: focus && ((e.s === activeCur.idA && e.t === activeCur.idB)
      || (e.s === activeCur.idB && e.t === activeCur.idA)),
    passed: focus && passedPairs.has(`${e.s}|${e.t}`),
  }));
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
const GLOW_FADE_SEC = 0.4;
const glowTarget = () => (quality.settings.glow ? 1 : 0);
function setGlowsVisible(visible) {
  for (const o of nodeObjs.values()) if (o.glow) o.glow.visible = visible;
}
// 段階の適用は描画の直前（同じ rAF 内）だけで行い、作り直したバッファを空のまま合成させない
function applyQuality() {
  if (appliedTier === quality.tier) return;
  const { dpr, sphere, glow } = quality.settings;
  if (renderer.getPixelRatio() !== dpr) renderer.setPixelRatio(dpr);
  const geo = sphereGeos.get(sphereKey(sphere));
  for (const o of nodeObjs.values()) if (!shapeGeos.has(o.shape)) o.mesh.geometry = geo;
  if (glow) setGlowsVisible(true); // 不透明度を上げる前に描画対象へ戻す
  if (reducedMotion) {
    glowQuality = glowTarget();
    setGlowsVisible(glow);
  }
  if (appliedTier !== null) {
    perf.mark('quality');
    invalidate(); // 静止していても新しい設定で描き直す
  }
  appliedTier = quality.tier;
}
function flowActiveEdges() {
  if (!edgeFlowEnabled) return [];
  return flowEdges(edgeObjs, {
    selectedId: compare ? null : selectedId, degree, reduced: reducedMotion, guideActive: guideState.active,
    epochActive: epochPulse !== null,
    lineageActive: lineageActive(),
  });
}
// 次の描画の内容を決める。流す辺が無ければ隠す
function updateEdgeFlow(records, realDt) {
  flowState = advanceFlow(flowState, selectedId, realDt);
  flowCount = writeFlow(records.map(rec => ({
    s: rec.edge.s, t: rec.edge.t,
    from: pos.get(rec.edge.s), to: pos.get(rec.edge.t),
    color: flowTint.get(rec.type), appear: rec.appear,
  })), flowState.tau, flowPos.array, flowColor.array, flowOwners);
  flowDots.visible = flowCount > 0;
  flowGeo.setDrawRange(0, flowCount);
  if (flowCount > 0) {
    flowPos.needsUpdate = true;
    flowColor.needsUpdate = true;
  }
}
function keepAnimating() {
  return spinSpeed !== 0 || glowQuality !== glowTarget() || viewMode.anim !== null
    || (!guideState.active && sheetOffset.current !== sheetOffset.target) || needsAnotherFrame({
    physicsRunning: !physicsFrozen,
    cameraAnimating: camAnim !== null,
    autoRotating: controls.autoRotate,
    appearPending,
    introAnimating: introAnimating(),
    guideClockRunning: guideClockRunning(),
    epochPulsing: pulseNeedsFrame(epochPulse, reducedMotion),
    focusFading: focusActive && focusNeedsFrame(focusLevel, true),
    edgeFlowing: flowNeedsFrame(flowActiveEdges().length > 0, reducedMotion),
    lineageAnimating: lineageNeedsFrame(lineageView),
    bloomAnimating: bloomNeedsFrame(bloomState),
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
      quality: {
        tier: quality.tier,
        settings: quality.settings,
        switches: quality.switches,
        samples: quality.samples,
      },
    }),
  };
}

frame = (rawDt, takeInvalidation) => {
  perf.count('frame');
  frameNo++;
  // 動きを減らす設定の即時移動は、次の描画フレームを到達とする
  if (histLastJump?.reduced && histLastJump.frameEnd === null) {
    histLastJump.frameMoved = frameNo;
    recordHistArrival(histLastJump);
  }
  const dt = Math.min(rawDt, 0.05);     // 物理シミュレーション用（低FPSでも発散させない）
  const realDt = Math.min(rawDt, 0.25); // 演出・カメラ補間・自動送り用（休止・タブ復帰の初回は 0）
  let dirty = false;
  const wasRendered = prevRendered;
  prevRendered = false;

  // グローのフェード（最後まで進むように、フェード中は描画する）
  if (glowQuality !== glowTarget()) {
    const step = reducedMotion ? 1 : realDt / GLOW_FADE_SEC;
    glowQuality = glowTarget() ? Math.min(glowQuality + step, 1) : Math.max(glowQuality - step, 0);
    if (glowQuality === 0) setGlowsVisible(false);
    dirty = true;
  }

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
  // 1b. 2D/3D 切替: 遷移を進め、2D中は z を「本来の z × 圧縮率」へ固定する。
  // 物理より後・位置同期より前に置くことで、平面内の動き（出現・収束）は通常どおり働く
  if (viewMode.anim) {
    viewMode = stepViewMode(viewMode, realDt, reducedMotion).state;
    dirty = true;
    perf.count('dirty.viewMode');
  }
  if (viewBaseZ) {
    const zs = viewMode.zScale;
    for (const [id, p] of pos) {
      const nz = viewBaseZ.get(id) * zs;
      if (p.z !== nz) { p.z = nz; movedIds.add(id); }
      vel.get(id).z = 0;
    }
    if (guideState.active && guideLine.visible) {
      const cur = getActiveStoryAndStep();
      if (cur) updateGuideLineVerts(cur.idA, cur.idB);
    }
    // 3Dへ戻り切ったら固定を解除する（この時点の z は本来の z と一致する）
    if (!viewMode.anim && viewMode.mode === '3d') viewBaseZ = null;
  }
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
    if (camAnim.type !== 'focus' && Guide.FULL_VIEW_MODES.has(cameraMode) && (!physicsFrozen || fitCheckPending)) {
      Guide.retargetFitAnim(camAnim, fitPoints(), fitViewport());
    }
    if (camAnim.type === 'focus' && activeCur) {
      const updated = computeStepCamera(camAnim.endPos);
      if (updated) {
        camAnim.endPos.copy(updated.position);
        camAnim.endTarget.copy(updated.target);
        camAnim.endOffset = { x: updated.viewOffset.x, y: updated.viewOffset.y };
      }
    }
    const isHist = camAnim.type === 'hist';
    if (isHist) {
      // ノードが動いていても完了時に重心へ着くよう、終点を毎フレーム取り直す
      camAnim.endTarget.copy(centroid(camAnim.ids, id => pos.get(id)));
      camAnim.endPos.copy(camAnim.endTarget).add(camAnim.offset);
    }
    // 帯からの移動は実時間で進め（低 FPS でも時間内に着く）、停止後の最初のフレーム（dt = 0）でも動かす
    camAnim.elapsed += !isHist ? realDt : camAnim.elapsed === 0 ? Math.max(rawDt, 1 / 60) : rawDt;
    const rawT = camAnim.duration > 0 ? Math.min(camAnim.elapsed / camAnim.duration, 1) : 1;
    const t = isHist ? easeOutCubic(rawT) : Guide.easeInOutCubic(rawT);
    camera.position.lerpVectors(camAnim.startPos, camAnim.endPos, t);
    controls.target.lerpVectors(camAnim.startTarget, camAnim.endTarget, t);
    const ox = camAnim.startOffset.x + (camAnim.endOffset.x - camAnim.startOffset.x) * t;
    const oy = camAnim.startOffset.y + (camAnim.endOffset.y - camAnim.startOffset.y) * t;
    applyViewOffset(ox, guideState.active ? oy : sheetOffset.current);
    if (isHist && camAnim.jump.frameMoved === null
      && camera.position.distanceToSquared(new THREE.Vector3().fromArray(camAnim.jump.camBefore)) > 0) {
      camAnim.jump.frameMoved = frameNo;
    }
    if (rawT >= 1) {
      const finished = camAnim;
      camAnim = null;
      if (finished.type === 'focus' && activeCur) {
        prevFocusMid.copy(pos.get(activeCur.idA)).add(pos.get(activeCur.idB)).multiplyScalar(0.5);
      } else if (finished.type === 'hist') {
        recordHistArrival(finished.jump);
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
  if (spinSpeed) {
    camera.position.sub(controls.target).applyAxisAngle(camera.up, spinSpeed * realDt).add(controls.target);
    dirty = true;
  }
  refitEpochCameraIfNeeded();
  if (controls.update()) { dirty = true; perf.count('dirty.controls'); }
  // 全景を保つ状態では、描画の前に実座標を検査してはみ出す分だけ距離を広げる
  if (!camAnim && Guide.FULL_VIEW_MODES.has(cameraMode)
    && (!physicsFrozen || fitCheckPending || autoRotateFade)) {
    if (extendFit()) { dirty = true; perf.count('dirty.fit'); }
  }
  fitCheckPending = false;
  camera.updateMatrixWorld();
  if (updateSheetOffset(realDt)) { dirty = true; perf.count('dirty.sheet'); }

  // ここまでに届いた再描画要求は当該描画にまとめる
  if (takeInvalidation()) { dirty = true; perf.count('dirty.invalidate'); }
  if (appearPending) { dirty = true; perf.count('dirty.appear'); }
  epochPulse = advancePulse(epochPulse, realDt);
  if (selectedId !== null || focusLevel !== 0) {
    const enabled = focusIsEnabled();
    if (!enabled) focusKeep = null;
    const prevLevel = focusLevel;
    focusLevel = stepFocusLevel(focusLevel, realDt, { enabled, reduced: reducedMotion });
    if (focusLevel !== prevLevel || focusNeedsFrame(focusLevel, enabled)) { dirty = true; perf.count('dirty.focusDim'); }
  }
  focusActive = focusKeep !== null;
  filterActive = filterIsEnabled() && filterCoef !== null;
  if (pulseNeedsFrame(epochPulse, reducedMotion)) { dirty = true; perf.count('dirty.epochPulse'); }
  // 開花は配置の確定と、凍結時の fit アニメ終了の両方を待って始める
  if (bloomState.phase === 'waiting' && frozenOnce && camAnim?.type !== 'settle') {
    dispatchBloom({ type: 'ready' });
  }
  dispatchBloom({ type: 'tick', dt: realDt });
  if (bloomNeedsFrame(bloomState) || bloomSnap) { dirty = true; perf.count('dirty.bloom'); }
  const flowing = flowActiveEdges();
  if (flowNeedsFrame(flowing.length > 0, reducedMotion)) { dirty = true; perf.count('dirty.edgeFlow'); }
  // 止まった直後の1回は粒を消すために描く
  else if (flowCount > 0) dirty = true;
  if (lineageView !== null) {
    // 経過秒は実時間で進める（realDt は 0.25 秒で頭打ちなので、長いフレームの分を捨てて 2.5 秒を超える）。
    // 休止・タブ復帰の初回は、スケジューラが dt = 0 を渡す
    const adv = advanceLineage(lineageView, rawDt, reducedMotion);
    lineageView = adv.view;
    if (adv.draw) { dirty = true; perf.count('dirty.lineage'); }
  }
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
    updateGuideLine(idA, idB, type, edge);

    camera.getWorldDirection(_camDir);
    const camPos = camera.position;

    const projNodes = [idA, idB].map(id => {
      const o = nodeObjs.get(id);
      const p = pos.get(id);
      const boost = 1.35;
      const worldR = o.baseR * boost;
      const sp = projectWorld(p, W, H, camPos, _camDir);
      const pxR = worldRadiusToPx(worldR, sp.depth, H);

      const m = labelMetrics.get(id);
      const labelWorld = _projVec.set(p.x, p.y + worldR + 1.5, p.z).clone();
      const s = labelScale(m.h / worldPerPx(projectWorld(labelWorld, W, H, camPos, _camDir).depth));
      labelWorld.y += (s - 1) * m.h / 2;
      const lp = projectWorld(labelWorld, W, H, camPos, _camDir);
      const lw = worldRadiusToPx(m.w * s * 0.5, lp.depth, H);
      const lh = worldRadiusToPx(m.h * s * 0.5, lp.depth, H);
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
  let dotsChanged = false;
  const forceHits = forcesSearchHits(nodeObjs.values());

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

    o.mesh.visible = true;

    if (inGuideFocus && activeCur) {
      const isProtag = id === activeCur.idA || id === activeCur.idB;
      if (isProtag) {
        o.group.visible = vis;
        const boost = 1.35;
        const scaleCurve = reducedMotion ? 1 : easeOutBack(Math.min(o.appear, 1));
        o.mesh.scale.setScalar(Math.max(o.baseR * scaleCurve * boost, 0.0001));
        o.mesh.material.opacity = o.appear;
        o.mesh.material.emissiveIntensity = 0.65;
        if (o.glow) o.glow.material.opacity = 0.55 * o.appear * glowQuality;
        o.tag = { y: o.baseR * boost + 1.5, opacity: LABEL.full * o.appear, tier: TIER.force };
        o.label.material.depthTest = false;
        o.label.renderOrder = 2;
        const ai = nodeIndex.get(id) * 4 + 3;
        if (dotColor.array[ai] !== 0) {
          dotColor.array[ai] = 0;
          dotsChanged = true;
        }
      } else {
        let occluded = false;
        if (vis && focusInfo) {
          const sp = projectWorld(pos.get(id), W, H, camPos, _camDir);
          occluded = Guide.isOccludingNode({ x: sp.x, y: sp.y, r: 2, depth: sp.depth }, focusInfo);
        }
        o.group.visible = false;
        o.tag.opacity = 0;
        const ai = nodeIndex.get(id) * 4 + 3;
        const alpha = Math.fround(vis && !occluded ? 0.45 * o.appear : 0);
        if (dotColor.array[ai] !== alpha) {
          dotColor.array[ai] = alpha;
          dotsChanged = true;
        }
      }
    } else if (inGuideOverview) {
      o.group.visible = vis;
      if (vis) {
        const scaleCurve = reducedMotion ? 1 : easeOutBack(Math.min(o.appear, 1));
        o.mesh.scale.setScalar(Math.max(o.baseR * scaleCurve, 0.0001));
        o.mesh.material.opacity = o.appear;
        o.mesh.material.emissiveIntensity = 0.22;
        if (o.glow) o.glow.material.opacity = 0.5 * o.appear * glowQuality;
        o.tag = {
          y: o.baseR + 1.5,
          opacity: labelOpacity({
            major: o.major, deg: o.deg, dist: camera.position.distanceTo(o.group.position),
            dim: 1, appear: o.appear, emphasis: 0,
          }),
          tier: o.major ? TIER.major : TIER.normal,
        };
        o.label.material.depthTest = true;
        o.label.renderOrder = 0;
      } else {
        o.tag.opacity = 0;
      }
    } else {
      // 通常表示（origin/main と同じ規則 + 導入の強調）
      o.group.visible = vis;
      const bloom = bloomAlpha(bloomState, bloomStart.get(id));
      // 不透明度0の球が深度を書いて辺を欠けさせないようにする
      o.mesh.visible = bloom > 0;
      if (vis) {
        const ov = nodeOverride(epochPulse, id, { reduced: reducedMotion, major: o.major });
        const isIntroHighlight = !ov && id === introHighlightId && introPulse > 0;
        const selected = !ov && (id === selectedId || id === compare?.b);
        const hovered = !ov && id === hoveredId;
        const searchHit = !ov && o.searchHit;
        const dim = ov ? ov.dim : o.dim;
        const boost = ov ? ov.boost : selected ? SELECTED_BOOST : (isIntroHighlight ? 1 + 0.25 * introPulse : 1);
        const scaleCurve = reducedMotion ? 1 : easeOutBack(Math.min(o.appear, 1));
        o.mesh.scale.setScalar(Math.max(o.baseR * scaleCurve * boost, 0.0001));
        o.mesh.material.opacity = o.appear * dim * bloom;
        o.mesh.material.emissiveIntensity = ov ? ov.emissive : selected
          ? 0.75
          : (isIntroHighlight ? 0.22 + 0.58 * introPulse : 0.22);
        if (o.glow) {
          o.glow.material.opacity = (isIntroHighlight ? 0.5 + 0.35 * introPulse : 0.5)
            * o.appear * dim * glowQuality * (ov?.gain ?? 1) * bloom;
        }
        const baseEmph = ov ? ov.emphasis : labelEmphasis({ hovered, selected, searchHit, spawnLeft: o.spawnLeft });
        const emph = isIntroHighlight ? Math.max(baseEmph, introPulse) : baseEmph;
        const tier = ov ? ov.tier : labelTier({
          hovered, selected, intro: isIntroHighlight, searchHit, timeVisible: o.timeVisible,
          forceHits, neighbor: o.neighbor, spawnLeft: o.spawnLeft, major: o.major,
        });
        o.tag = {
          y: o.baseR * boost + 1.5,
          opacity: labelOpacity({
            major: o.major, deg: o.deg, dist: camera.position.distanceTo(o.group.position),
            // エポック表示中の減光（0.35）はノードと辺だけに掛け、ラベルには掛けない。
            // ガイドのフォーカス表示がラベルを減光しないのと同じ規則（文字は読めるままにする）
            dim: ov ? 1 : dim, appear: o.appear, emphasis: emph,
          }) * bloom,
          tier,
        };
        // フォーカス減光は係数として後から掛ける（エポックの減光・脈動・ラベルの次数や強調とは積で合成）。
        // ラベルの候補判定（tag.opacity）には含めない: 減光で下限を割って候補から外れると、解除後にフェードインしてしまう。
        // 未選択のときはこの分岐に入らず、ノードごとの追加処理は無い
        if (lineageView !== null) {
          const f = lineageNodeFactor(lineageView, id);
          o.tag.focus = f;
          o.mesh.material.opacity *= f;
          if (o.glow) o.glow.material.opacity *= f;
        } else if (focusActive || filterActive) {
          const focus = composeDimFactor({
            coef: filterActive ? filterCoef : null,
            focusKeep: focusActive ? focusKeep : null, focusLevel, id,
          });
          o.tag.focus = focus;
          o.mesh.material.opacity *= focus;
          if (o.glow) o.glow.material.opacity *= focus;
        }
        o.label.material.depthTest = !(hovered || selected || searchHit || (isIntroHighlight && introPulse > 0.3));
        o.label.renderOrder = hovered || selected ? 2 : (searchHit || isIntroHighlight ? 1 : 0);
      } else {
        o.tag.opacity = 0;
      }
    }
  }
  contextDots.visible = Boolean(inGuideFocus && activeCur);
  if (dotsChanged || (contextDots.visible && !dotsWereVisible)) dotColor.needsUpdate = true;
  dotsWereVisible = contextDots.visible;

  if (updateLabels(Boolean(inGuideFocus && activeCur), activeCur, W, H, dt)) pendingNext = true;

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

  const edgeMode = inGuideFocus && activeCur ? 'focus' : (inGuideOverview ? 'overview' : 'normal');
  for (const rec of edgeObjs) {
    const e = rec.edge;
    const target = guideState.active ? 1 : (rec.timeVisible ? 1 : 0);
    if (reducedMotion) {
      rec.appear = target;
    } else {
      rec.appear += (target - rec.appear) * k;
      if (Math.abs(target - rec.appear) < 0.005) rec.appear = target;
    }
    if (rec.appear !== target) pendingNext = true;
    // 系譜の辺は経過秒に応じて、太線の最終値と番が来る前の細線を混ぜる（edgeAlphas の dim 振り分けは通さない）
    const lineageAlpha = rec.lineage && lineageView !== null && edgeMode === 'normal'
      ? lineageEdgeAlphas(lineageView, e,
        edgeAlphaOf(rec, edgeMode, LINEAGE_EDGE_EMPHASIS_DIM, activeCur, passedPairs),
        edgeAlphaOf(rec, edgeMode, LINEAGE_EDGE_DIM, activeCur, passedPairs))
      : null;
    rec.lineageAlpha = lineageAlpha;
    const eo = edgeOverride(epochPulse, e.s, e.t, reducedMotion);
    const baseDim = eo?.dim ?? rec.dim;
    edgeBatches.get(rec.batchKey).setAlpha(rec.slot, lineageAlpha
      ?? edgeAlphaOf(rec, edgeMode, filterActive ? baseDim * mapFilterEdgeFactor(filterCoef, e) : baseDim, activeCur, passedPairs, eo?.pulse ?? 1));
  }
  for (const batch of edgeBatches.values()) batch.flushAlphas();
  updateEdgeFlow(flowing, realDt);

  appearPending = pendingNext;
  if (activeSetChanged && !guideState.active) wakePhysics();

  const sampleMs = frameSampleGate(wasRendered, true, rawDt);
  if (sampleMs !== null) quality.sample(sampleMs, performance.now());
  applyQuality();
  for (const m of faceMeshes) m.quaternion.copy(camera.quaternion).multiply(faceTilt);
  renderer.render(scene, camera);
  prevRendered = true;
  perf.count('render');
  if (!renderedOnce) {
    renderedOnce = true;
    quality.start(performance.now());
    perf.mark('firstRender');
  }
  return keepAnimating();
};
