// エポック表示中の関係ノードの脈動と減光。純関数のみ（DOM / config / three.js 非依存）。
import { TIER } from './label_layout.js';

export const EPOCH_PULSE = Object.freeze({
  periodSec: 2.0,    // 脈動の周期
  amp: 0.25,         // 関係ノードのピークでの明るさの上昇（+25%）
  baseEmissive: 0.22, // 球の自発光の基礎値（app.js の通常表示と同じ）
  heroEmissive: 0.8,  // 主役のピークでの自発光（導入ハイライトと同等まで振る）
  heroScaleAmp: 0.3,  // 主役のピークでの大きさの上昇（+30%）
  edgeAmp: 0.6,       // 関係辺のピークでの不透明度の上昇（+60%）
  maxRelated: 12,     // 対象ノードの上限（エポックのノード自身を含む）
  dimOthers: 0.35,    // 非関係ノード・非関係辺の不透明度
});

/** 点滅の安全側（周期 1 秒以上・各振幅の上限）を外れる定数は拒否する */
export function assertPulseConfig({
  periodSec = EPOCH_PULSE.periodSec, amp = EPOCH_PULSE.amp,
  heroEmissive = EPOCH_PULSE.heroEmissive, heroScaleAmp = EPOCH_PULSE.heroScaleAmp,
  edgeAmp = EPOCH_PULSE.edgeAmp,
} = {}) {
  if (!(periodSec >= 1) || !(amp >= 0 && amp <= 0.3)
    || !(heroEmissive >= 0 && heroEmissive <= 1)
    || !(heroScaleAmp >= 0 && heroScaleAmp <= 0.4)
    || !(edgeAmp >= 0 && edgeAmp <= 1)) {
    throw new RangeError(
      `unsafe epoch pulse: periodSec=${periodSec} amp=${amp} heroEmissive=${heroEmissive} heroScaleAmp=${heroScaleAmp} edgeAmp=${edgeAmp}`);
  }
}
assertPulseConfig(EPOCH_PULSE);

/** エポックのノードと、直接つながる描画中のノード。次数の降順 → id の昇順で合計 max まで */
export function relatedNodes(epochId, edges, { isVisible, degree, max = EPOCH_PULSE.maxRelated }) {
  const neighbors = new Set();
  for (const e of edges) {
    if (e.s === epochId) neighbors.add(e.t);
    if (e.t === epochId) neighbors.add(e.s);
  }
  neighbors.delete(epochId);
  const sorted = [...neighbors].filter(id => isVisible(id))
    .sort((a, b) => degree(b) - degree(a) || (a < b ? -1 : a > b ? 1 : 0));
  return new Set([epochId, ...sorted.slice(0, max - 1)]);
}

/** state: null | { nodeId, related, t }。対象の集合は到達時に固定する */
export function reducePulse(state, ev, ctx) {
  if (ev.type === 'arrive') {
    return { nodeId: ev.nodeId, related: relatedNodes(ev.nodeId, ctx.edges, ctx), t: 0 };
  }
  return ev.type === 'leave' ? null : state;
}

export function advancePulse(state, dt) {
  return state !== null && dt > 0 ? { ...state, t: state.t + dt } : state;
}

/** 脈動の波（0→1→0、1 周期に山は 1 つ）。reduced では常に 0（静止） */
export function pulseWave(state, reduced) {
  if (state === null || reduced) return 0;
  return 0.5 - 0.5 * Math.cos(2 * Math.PI * state.t / EPOCH_PULSE.periodSec);
}

/** 明るさの倍率。1 周期に山は 1 つ */
export function pulseGain(state, reduced) {
  return 1 + EPOCH_PULSE.amp * pulseWave(state, reduced);
}

export function pulseNeedsFrame(state, reduced) {
  return state !== null && !reduced;
}

/** エポック表示中のノードの見え方。null なら通常表示の式を使う */
export function nodeOverride(state, id, { reduced, major }) {
  if (state === null) return null;
  const related = state.related.has(id);
  const hero = id === state.nodeId;
  const wave = pulseWave(state, reduced);
  return {
    related,
    gain: related ? pulseGain(state, reduced) : 1,
    // 自発光の絶対値。主役は基礎値からピーク値まで大きく振り、関係ノードは基礎値×倍率、
    // 非関係ノードは基礎値のまま（倍率だけでは主役の明るさが知覚できなかったため）
    emissive: hero
      ? EPOCH_PULSE.baseEmissive + (EPOCH_PULSE.heroEmissive - EPOCH_PULSE.baseEmissive) * wave
      : related ? EPOCH_PULSE.baseEmissive * pulseGain(state, reduced) : EPOCH_PULSE.baseEmissive,
    dim: related ? 1 : EPOCH_PULSE.dimOthers,
    tier: related ? TIER.priority : (major ? TIER.major : TIER.normal),
    boost: hero ? 1 + EPOCH_PULSE.heroScaleAmp * wave : 1,
    // エポックのノード自身のラベルは強調して全文の明るさにする（ガイドのフォーカス表示と同じ規則）。
    // 次数が低く遠いノードだと、距離と次数の基礎値のままでは主役の名前だけが薄くなるため
    emphasis: hero ? 1 : 0,
  };
}

/** 関係辺は、片端がエポックのノードで、もう片端が関係ノードの辺。関係辺は不透明度も脈動する */
export function edgeOverride(state, s, t, reduced = false) {
  if (state === null) return null;
  const related = (s === state.nodeId && state.related.has(t)) || (t === state.nodeId && state.related.has(s));
  return {
    dim: related ? 1 : EPOCH_PULSE.dimOthers,
    pulse: related ? 1 + EPOCH_PULSE.edgeAmp * pulseWave(state, reduced) : 1,
  };
}
