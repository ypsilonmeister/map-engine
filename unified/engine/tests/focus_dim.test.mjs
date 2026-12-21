import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FOCUS_DIM_OPACITY, FOCUS_FADE_SEC, focusEnabled, focusKeepSet, stepFocusLevel, focusNeedsFrame, focusFactor,
} from '../focus_dim.js';
import { labelOpacity, LABEL } from '../label_opacity.js';
import { pulseGain, nodeOverride } from '../epoch_pulse.js';

const E = (s, t) => ({ s, t });
const edges = [E('A', 'B'), E('C', 'A'), E('D', 'E'), E('B', 'D')];

test('減光の不透明度は 0.2 以下の1値', () => {
  assert.ok(FOCUS_DIM_OPACITY > 0 && FOCUS_DIM_OPACITY <= 0.2);
});

test('残す集合は選択ノードと直接の近傍だけ（2段目は含まない）', () => {
  const keep = focusKeepSet('A', edges, true);
  assert.deepEqual([...keep].sort(), ['A', 'B', 'C']);
  assert.ok(!keep.has('D'));
});

test('孤立ノードの選択は自身だけ残る / 無効なら null', () => {
  assert.deepEqual([...focusKeepSet('Z', edges, true)], ['Z']);
  assert.equal(focusKeepSet('A', edges, false), null);
});

test('有効条件: 未選択・ガイド中・系譜表示中は無効', () => {
  assert.equal(focusEnabled({ selectedId: 'A' }), true);
  assert.equal(focusEnabled({ selectedId: null }), false);
  assert.equal(focusEnabled({ selectedId: 'A', guideActive: true }), false);
  assert.equal(focusEnabled({ selectedId: 'A', lineageActive: true }), false);
});

test('選択時はフェードで 1 へ、途中経過は単調', () => {
  let l = 0, prev = 0;
  for (let i = 0; i < 100 && l < 1; i++) {
    l = stepFocusLevel(l, 1 / 60, { enabled: true, reduced: false });
    assert.ok(l >= prev); prev = l;
  }
  assert.equal(l, 1);
  assert.ok(Math.abs(FOCUS_FADE_SEC * 60 - 15) < 1);
});

test('reduced-motion は選択で即 1', () => {
  assert.equal(stepFocusLevel(0, 1 / 60, { enabled: true, reduced: true }), 1);
});

test('解除は途中でも通常・reduced どちらでも即 0', () => {
  assert.equal(stepFocusLevel(1, 1 / 60, { enabled: false, reduced: false }), 0);
  assert.equal(stepFocusLevel(0.4, 1 / 60, { enabled: false, reduced: true }), 0);
});

test('フレーム要求は有効かつ未到達のときだけ（未選択では要求しない）', () => {
  assert.equal(focusNeedsFrame(0, false), false);
  assert.equal(focusNeedsFrame(0.5, true), true);
  assert.equal(focusNeedsFrame(1, true), false);
});

test('係数: 近傍は常に 1、近傍外は level 1 で FOCUS_DIM_OPACITY', () => {
  const keep = focusKeepSet('A', edges, true);
  assert.equal(focusFactor(keep, 'B', 1), 1);
  assert.equal(focusFactor(keep, 'D', 0), 1);
  assert.equal(focusFactor(keep, 'D', 1), FOCUS_DIM_OPACITY);
  assert.equal(focusFactor(null, 'D', 1), 1);
  const mid = focusFactor(keep, 'D', 0.5);
  assert.ok(mid > FOCUS_DIM_OPACITY && mid < 1);
});

test('ラベルへは係数として合成: level 0 は既存の値と一致し、近傍外は 0.2 以下', () => {
  const base = { major: true, deg: 5, dist: 80, dim: 1, appear: 1, emphasis: 0 };
  const plain = labelOpacity(base);
  const keep = focusKeepSet('A', edges, true);
  assert.equal(plain * focusFactor(keep, 'D', 0), plain);
  assert.ok(plain * focusFactor(keep, 'D', 1) <= 0.2);
  // 既存の次数・強調の差は係数の後も保たれる
  const hi = labelOpacity({ ...base, emphasis: 1 });
  assert.ok(hi * focusFactor(keep, 'D', 1) >= plain * focusFactor(keep, 'D', 1));
  assert.ok(plain <= LABEL.full);
});

test('エポックの脈動と同時でも互いを上書きしない（積）', () => {
  const state = { nodeId: 'D', related: new Set(['D']), t: 0.5 };
  const ov = nodeOverride(state, 'D', { reduced: false, major: true });
  const keep = focusKeepSet('A', edges, true);
  const f = focusFactor(keep, 'D', 1);
  assert.equal(ov.gain, pulseGain(state, false));
  assert.equal(ov.dim * f, f);
  const other = nodeOverride(state, 'E', { reduced: false, major: false });
  assert.ok(other.dim * focusFactor(keep, 'E', 1) <= 0.2);
});

// 回帰: 低次数ラベルが減光で候補の下限を割っても、解除直後の最初のフレームから選択前の値に戻る
import { createLabelStore, stepLabelShow } from '../label_layout.js';
import { LABEL_MIN_OPACITY } from '../label_opacity.js';

test('低次数ラベル: 減光後も候補に残り、解除の最初のフレームで選択前と同じ表示値', () => {
  const tag = labelOpacity({ major: false, deg: 1, dist: 200, dim: 1, appear: 1, emphasis: 0 });
  const keep = focusKeepSet('A', edges, true);
  const dimmed = tag * focusFactor(keep, 'D', 1);
  assert.ok(tag >= LABEL_MIN_OPACITY, '選択前は候補');
  assert.ok(dimmed < LABEL_MIN_OPACITY, '減光後の値は下限を割る（旧実装では候補から外れた）');
  // 候補判定は減光前の値 → 選択中も候補のまま show は 1 に保たれる
  const showPlain = 1;
  let show = showPlain;
  for (let i = 0; i < 30; i++) show = stepLabelShow(show, tag >= LABEL_MIN_OPACITY ? 1 : 0, 1 / 60);
  assert.equal(show, 1);
  // 解除: 係数 1 に戻る最初のフレームで、選択前の表示値と一致
  const frame0 = tag * show * focusFactor(null, 'D', 0);
  assert.equal(frame0, tag * showPlain);
});

// ---- 実際の配置判定（layoutLabels + labelStore）を通す回帰: 表示集合から外れたラベルも即復帰 ----
import { layoutLabels, createReleaseMemory, TIER } from "../label_layout.js";

test('選択で表示集合から外れたラベルも、解除の最初のフレームに選択前の表示値へ戻る', () => {
  const view = { width: 400, height: 300 };
  const mk = (id, x, y, over = {}) => ({
    id, x, y, halfW: 30, halfH: 7, hNat: 14, depth: 100, tier: TIER.normal, degree: 1, wasShown: false, ...over,
  });
  // N002 は次数1の通常層。選択ノード(S)と近傍(priority)がすぐ隣に来ると、衝突で配置から外れる
  const base = [mk('N002', 200, 150, { degree: 1 }), mk('X', 100, 50, { degree: 3 })];
  const selected = [
    ...base,
    mk('S', 205, 150, { tier: TIER.force }),
    mk('NB', 195, 152, { tier: TIER.priority, degree: 5 }),
  ];
  const store = createLabelStore({ create: id => ({ id }), dispose() {} });
  const mem = createReleaseMemory();
  const run = (cands, focusing, dt = 1 / 60) => {
    const m = mem.frame(store, focusing);
    const cs = cands.map(c => ({ ...c, wasShown: m.wasShown(c.id) }));
    const { shown } = layoutLabels(cs, view);
    store.reconcile(shown);
    if (m.released) store.finish();
    store.step(dt);
    return shown.map(e => e.id);
  };
  // 選択前: 全フレームで収束して show = 1
  for (let i = 0; i < 120; i++) run(base, false);
  assert.equal(store.active.get('N002').show, 1);
  // 選択中: N002 は配置から外れて消える
  for (let i = 0; i < 120; i++) assert.ok(!run(selected, true).includes('N002'));
  assert.equal(store.active.has('N002'), false);
  // 解除の最初のフレーム: 選択前の表示値（1）へ即復帰
  const shown = run(base, false);
  assert.ok(shown.includes('N002'));
  assert.equal(store.active.get('N002').show, 1);
  assert.equal(store.active.get('X').show, 1);
});

test('表示集合の保存は選択開始の初回だけ（未選択の間は store.active を走査しない）', () => {
  let scans = 0;
  class CountingMap extends Map {
    [Symbol.iterator]() { scans++; return super[Symbol.iterator](); }
  }
  const store = createLabelStore({ create: id => ({ id }), dispose() {} });
  store.active = new CountingMap(store.active);
  const mem = createReleaseMemory();
  // 未選択のまま何フレーム進んでも、集合のコピー（全件走査）は起きない
  for (let i = 0; i < 10; i++) mem.frame(store, false);
  assert.equal(scans, 0);
  // 選択開始の初回に1回だけ走査して保存する
  mem.frame(store, true);
  assert.equal(scans, 1);
  // 選択が続く間は再保存しない
  for (let i = 0; i < 10; i++) mem.frame(store, true);
  assert.equal(scans, 1);
});
