import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EPOCH_PULSE, assertPulseConfig, relatedNodes, reducePulse, advancePulse, pulseGain,
  pulseWave, pulseNeedsFrame, nodeOverride, edgeOverride,
} from '../epoch_pulse.js';
import { TIER, createLabelStore } from '../label_layout.js';
import { needsAnotherFrame } from '../physics_freeze.js';

const E = (s, t) => ({ s, t });
const edges = [E('A', 'B'), E('C', 'A'), E('D', 'E'), E('D', 'F')];
const ctx = { edges, isVisible: () => true, degree: () => 1 };
const arrive = (nodeId, c = ctx) => reducePulse(null, { type: 'arrive', nodeId }, c);
const leave = state => reducePulse(state, { type: 'leave', nodeId: state.nodeId }, ctx);
const opts = { reduced: false, major: false };

// 0〜20 秒を 1ms 刻みで標本化
const samples = Array.from({ length: 20001 }, (_, i) => pulseGain({ t: i / 1000 }, false));

test('周期は1秒以上で、1秒の窓に明るさの山は1つ以下', () => {
  assert.ok(EPOCH_PULSE.periodSec >= 1);
  const peaks = [];
  for (let i = 1; i < samples.length - 1; i++) {
    if (samples[i] > samples[i - 1] && samples[i] >= samples[i + 1]) peaks.push(i / 1000);
  }
  assert.ok(peaks.length > 1);
  for (let i = 1; i < peaks.length; i++) assert.ok(peaks[i] - peaks[i - 1] >= 1);
});

test('明るさは元の値から +30% まで。到達の瞬間は元の値', () => {
  assert.equal(samples[0], 1);
  assert.ok(Math.max(...samples) <= 1.3 + 1e-9);
  assert.ok(Math.max(...samples) > 1.2);
  assert.ok(Math.min(...samples) >= 1);
});

test('安全範囲外の定数は拒否する', () => {
  assert.throws(() => assertPulseConfig({ periodSec: 0.9 }), RangeError);
  assert.throws(() => assertPulseConfig({ amp: 0.31 }), RangeError);
  assert.doesNotThrow(() => assertPulseConfig({ periodSec: 1, amp: 0.3 }));
});

test('エポックが切り替わると脈動と減光の対象が切り替わる', () => {
  let state = advancePulse(arrive('A'), 0.7);
  assert.deepEqual([...state.related].sort(), ['A', 'B', 'C']);
  assert.equal(nodeOverride(state, 'B', opts).dim, 1);
  assert.equal(nodeOverride(state, 'E', opts).dim, EPOCH_PULSE.dimOthers);
  assert.ok(nodeOverride(state, 'B', opts).gain > 1);
  assert.equal(nodeOverride(state, 'E', opts).gain, 1);
  state = reducePulse(leave(state), { type: 'arrive', nodeId: 'D' }, ctx);
  assert.equal(state.t, 0);
  assert.deepEqual([...state.related].sort(), ['D', 'E', 'F']);
  assert.equal(nodeOverride(state, 'B', opts).dim, EPOCH_PULSE.dimOthers);
  assert.equal(nodeOverride(state, 'E', opts).dim, 1);
});

test('閉じたら上書きが無くなり、通常表示の式に戻る', () => {
  const state = leave(arrive('A'));
  assert.equal(state, null);
  for (const id of 'ABCDEF') assert.equal(nodeOverride(state, id, opts), null);
  for (const e of edges) assert.equal(edgeOverride(state, e.s, e.t), null);
  assert.equal(pulseGain(state, false), 1);
});

test('reduced-motion では脈動せず、減光だけ残り、描画も続けない', () => {
  let state = arrive('A');
  for (let i = 0; i < 40; i++) {
    assert.equal(nodeOverride(state, 'B', { reduced: true, major: false }).gain, 1);
    state = advancePulse(state, 0.1);
  }
  assert.equal(nodeOverride(state, 'E', { reduced: true, major: false }).dim, EPOCH_PULSE.dimOthers);
  assert.equal(pulseNeedsFrame(state, true), false);
});

test('advancePulse は 0 以下の dt を無視する', () => {
  const state = arrive('A');
  assert.equal(advancePulse(state, 0), state);
  assert.equal(advancePulse(state, -1), state);
  assert.equal(advancePulse(null, 1), null);
});

test('対象は自身と描画中の隣接ノードの合計 12 まで。次数の降順 → id の昇順', () => {
  const ids = Array.from({ length: 20 }, (_, i) => `n${String(i).padStart(2, '0')}`);
  const hub = [...ids.map(id => E('H', id)), E('n00', 'far')];
  const degree = id => (id === 'n19' ? 9 : id === 'n18' ? 5 : 1);
  const isVisible = id => id !== 'n01';
  const got = relatedNodes('H', hub, { isVisible, degree });
  assert.deepEqual([...got], ['H', 'n19', 'n18', 'n00', 'n02', 'n03', 'n04', 'n05', 'n06', 'n07', 'n08', 'n09']);
  assert.deepEqual([...relatedNodes('H', [...hub].reverse(), { isVisible, degree })], [...got]);
});

test('脈動中は描画を続ける', () => {
  assert.equal(pulseNeedsFrame(arrive('A'), false), true);
  assert.equal(pulseNeedsFrame(null, false), false);
  assert.equal(needsAnotherFrame({ epochPulsing: true }), true);
  assert.equal(needsAnotherFrame({ epochPulsing: false }), false);
});

test('選択の強調・減光はエポック表示中は使わない', () => {
  // 選択ノード E（非関係）。applyTime 相当では関係ノード B が 0.1、選択辺 D-E が 1.5、関係辺 A-B が 0.06
  const state = arrive('A');
  assert.equal(nodeOverride(state, 'B', opts).dim, 1);
  const selected = nodeOverride(state, 'E', { reduced: false, major: true });
  assert.equal(selected.dim, EPOCH_PULSE.dimOthers);
  assert.equal(selected.boost, 1);
  assert.equal(selected.emphasis, 0);
  assert.equal(selected.tier, TIER.major);
  assert.equal(edgeOverride(state, 'D', 'E').dim, EPOCH_PULSE.dimOthers);
  assert.equal(edgeOverride(state, 'A', 'B').dim, 1);
  assert.equal(edgeOverride(state, 'C', 'A').dim, 1);
});

test('エポックのノード自身のラベルだけは強調する（主役の名前が薄くならないように）', () => {
  const state = arrive('A');
  assert.equal(nodeOverride(state, 'A', opts).emphasis, 1);
  assert.equal(nodeOverride(state, 'B', opts).emphasis, 0);
});

test('検索の強調・減光もエポック表示中は使わない（強制層に入らない）', () => {
  const state = arrive('A');
  const miss = nodeOverride(state, 'B', opts); // 検索に一致しない関係ノード
  assert.equal(miss.dim, 1);
  assert.equal(miss.tier, TIER.priority);
  const hit = nodeOverride(state, 'E', opts); // 検索に一致する非関係ノード
  assert.equal(hit.dim, EPOCH_PULSE.dimOthers);
  assert.equal(hit.tier, TIER.normal);
});

test('labelStore は finish() の直後に表示集合が目標どおりに確定する', () => {
  const store = createLabelStore({ create: id => id, dispose: () => {} });
  const entries = ids => ids.map(id => ({ id, tier: TIER.normal }));
  const check = ids => {
    const recs = [...store.active];
    assert.ok(recs.every(([, r]) => r.show === r.target));
    assert.deepEqual(recs.filter(([, r]) => r.target === 1).map(([id]) => id).sort(), ids);
  };
  store.reconcile(entries(['a', 'b']));
  while (store.step(0.1) > 0);
  for (const ids of [['c', 'd'], ['a', 'b']]) {
    store.reconcile(entries(ids));
    store.finish();
    check(ids);
  }
});

test('主役は自発光と大きさが大きく脈動し、関係ノードは従来どおり控えめ', () => {
  const peak = advancePulse(arrive('A'), EPOCH_PULSE.periodSec / 2);
  const hero = nodeOverride(peak, 'A', opts);
  assert.equal(hero.emissive, EPOCH_PULSE.heroEmissive);
  assert.equal(hero.boost, 1 + EPOCH_PULSE.heroScaleAmp);
  const rel = nodeOverride(peak, 'B', opts);
  assert.equal(rel.emissive, EPOCH_PULSE.baseEmissive * (1 + EPOCH_PULSE.amp));
  assert.equal(rel.boost, 1);
  const other = nodeOverride(peak, 'E', opts);
  assert.equal(other.emissive, EPOCH_PULSE.baseEmissive);
  assert.equal(other.boost, 1);
  const start = nodeOverride(arrive('A'), 'A', opts);
  assert.equal(start.emissive, EPOCH_PULSE.baseEmissive);
  assert.equal(start.boost, 1);
});

test('主役の脈動も reduced-motion では静止する', () => {
  const peak = advancePulse(arrive('A'), EPOCH_PULSE.periodSec / 2);
  const hero = nodeOverride(peak, 'A', { reduced: true, major: false });
  assert.equal(hero.emissive, EPOCH_PULSE.baseEmissive);
  assert.equal(hero.boost, 1);
  assert.equal(pulseWave(peak, true), 0);
});

test('関係辺は不透明度が脈動し、非関係辺は脈動しない', () => {
  const peak = advancePulse(arrive('A'), EPOCH_PULSE.periodSec / 2);
  assert.equal(edgeOverride(peak, 'A', 'B').pulse, 1 + EPOCH_PULSE.edgeAmp);
  assert.equal(edgeOverride(peak, 'B', 'A').pulse, 1 + EPOCH_PULSE.edgeAmp);
  assert.equal(edgeOverride(peak, 'D', 'E').pulse, 1);
  assert.equal(edgeOverride(arrive('A'), 'A', 'B').pulse, 1);
  assert.equal(edgeOverride(peak, 'A', 'B', true).pulse, 1);
});

test('新しい振幅の定数も安全範囲外は拒否する', () => {
  assert.throws(() => assertPulseConfig({ heroEmissive: 1.01 }), RangeError);
  assert.throws(() => assertPulseConfig({ heroScaleAmp: 0.41 }), RangeError);
  assert.throws(() => assertPulseConfig({ edgeAmp: 1.01 }), RangeError);
  assert.doesNotThrow(() => assertPulseConfig({ heroEmissive: 1, heroScaleAmp: 0.4, edgeAmp: 1 }));
});
