// 描画品質の自動調整: 品質段階の決定表と、フレーム時間から段階を選ぶ制御器。
// 純関数のみ（DOM / three.js 非依存）。時刻と時間はすべてミリ秒。

/**
 * 品質段階の決定表。maxDpr は描画 DPR の上限、sphere は球の分割（幅×高さ）、glow はグローの有無。
 * 演出を足すときは列を追加する（実効設定が同じになる段階は effectiveTiers が畳む）。
 */
export const QUALITY_TIERS = Object.freeze([
  Object.freeze({ name: 'high', maxDpr: 2, sphere: Object.freeze([26, 18]), glow: true }),
  Object.freeze({ name: 'medium', maxDpr: 1.5, sphere: Object.freeze([16, 12]), glow: true }),
  Object.freeze({ name: 'low', maxDpr: 1, sphere: Object.freeze([12, 8]), glow: true }),
  Object.freeze({ name: 'lowest', maxDpr: 1, sphere: Object.freeze([12, 8]), glow: false }),
]);

export const QUALITY_RULES = Object.freeze({
  windowSamples: 10,        // 窓の成立に必要なサンプル数
  windowMs: 1000,           // 窓の成立に必要な合計時間
  downP95: 25,              // 窓の p95 がこれを超えたら下げる
  upP95: 18,                // 窓の p95 がこれ未満の状態が upWait 続いたら上げる
  minSwitchMs: 2000,        // 切り替え間隔の下限
  upWaitMs: 8000,
  upWaitMaxMs: 64000,
  upFailMs: 5000,           // 上げてからこの時間内に下がったら、上げの失敗
  gain: 0.1,                // 最下段で p95 がこの割合以上改善していなければ「効かない」
  cooldownMs: 60000,        // 効かない判定の後、下げを止める時間（判定のたびに倍）
  maxIneffective: 3,        // この回数の効かない判定の後は下げない
  maxSampleMs: 2000,        // これを超える間隔はタブの停止などとみなして捨てる
  warmupMs: 1000,           // 初回描画からこの時間内は捨てる
  keepSamples: 600,
});

/** 端末の DPR に合わせて段階の実効設定を求める。 */
export function tierSettings(dpr, index, table = QUALITY_TIERS) {
  const { maxDpr, name, ...rest } = table[index];
  return { ...rest, dpr: Math.min(dpr, maxDpr) };
}

/** 実効設定が前の段階と同じになる段階を畳んだ一覧 [{ tier, settings }]。 */
export function effectiveTiers(dpr, table = QUALITY_TIERS) {
  const out = [];
  let prevKey = null;
  table.forEach((_, tier) => {
    const settings = tierSettings(dpr, tier, table);
    const key = JSON.stringify(settings);
    if (key !== prevKey) out.push({ tier, settings });
    prevKey = key;
  });
  return out;
}

/** 最近接順位の p95。空なら NaN。 */
export function p95(arr) {
  if (arr.length === 0) return NaN;
  const sorted = [...arr].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.95) - 1];
}

/**
 * 制御器に渡すフレーム時間。連続して描画した2フレームの間隔だけがサンプルになる。
 * rawDt は秒。サンプルにしないときは null。
 */
export function frameSampleGate(prevRendered, rendered, rawDt) {
  return prevRendered && rendered && rawDt > 0 ? rawDt * 1000 : null;
}

/** ?quality= の値を mode にする。'off' は段階 0 固定、'0'〜'3' はその段階で固定、他は自動。 */
export function qualityMode(value, table = QUALITY_TIERS) {
  if (value === 'off') return 'off';
  const n = Number(value);
  return value !== null && value !== '' && Number.isInteger(n) && n >= 0 && n < table.length ? n : 'auto';
}

/**
 * フレーム時間の列から品質段階を選ぶ。mode は 'auto' | 'off' | 段階番号。
 * どの mode でも、除外規則を通ったサンプルは samples に残る（計測用）。
 */
export function createQualityController({
  dpr = 1, mode = 'auto', table = QUALITY_TIERS, rules = QUALITY_RULES,
} = {}) {
  const tiers = effectiveTiers(dpr, table);
  let auto = mode === 'auto';
  let tier = typeof mode === 'number' ? mode : 0;
  const samples = [];
  const switches = [];
  let window_ = [];
  let windowSum = 0;
  let startAt = null;
  let skipNext = false;
  let lastSwitchAt = -Infinity;
  let calmMs = 0;              // p95 < upP95 が続いた有効サンプル時間
  let upWait = rules.upWaitMs;
  let probe = null;            // 直前の切り替えが上げのとき { at, judged }
  let baseP95 = null;          // 段階 0 からの下げで見た最大の p95（効き目の確認待ちの間だけ持つ）
  let ineffective = 0;
  let blockDownUntil = -Infinity;

  function switchTo(next, now, p, reason) {
    switches.push({ t: now, from: tier, to: next, p95: p, reason });
    tier = next;
    lastSwitchAt = now;
    window_ = [];
    windowSum = 0;
    calmMs = 0;
    skipNext = true;
    probe = reason === 'up' ? { at: now, judged: false } : null;
  }

  function decide(ms, now) {
    if (window_.length < rules.windowSamples || windowSum < rules.windowMs) return false;
    const p = p95(window_);
    const firstJudge = probe !== null && !probe.judged;
    if (probe) probe.judged = true;
    calmMs = p < rules.upP95 ? (calmMs === 0 ? windowSum : calmMs + ms) : 0;
    const index = tiers.findIndex(x => x.tier === tier);
    const lowest = index === tiers.length - 1;
    // 途中の段階で足りたなら下げは効いているので、基準値との比較は終える
    if (!lowest && index > 0 && p <= rules.downP95) baseP95 = null;
    if (now - lastSwitchAt < rules.minSwitchMs) return false;

    if (lowest && baseP95 !== null) {
      const improved = p <= baseP95 * (1 - rules.gain);
      baseP95 = null;
      if (!improved) {
        ineffective++;
        blockDownUntil = ineffective >= rules.maxIneffective
          ? Infinity
          : now + rules.cooldownMs * 2 ** (ineffective - 1);
        switchTo(tiers[0].tier, now, p, 'ineffective');
        return true;
      }
    }
    if (p > rules.downP95 && !lowest && now >= blockDownUntil) {
      if (probe && (firstJudge || now - probe.at <= rules.upFailMs)) {
        upWait = Math.min(upWait * 2, rules.upWaitMaxMs);
      }
      // 起動直後の最初の窓は定常より軽く出ることがあるので、下げる途中の最大値を基準にする
      if (index === 0) baseP95 = p;
      else if (baseP95 !== null) baseP95 = Math.max(baseP95, p);
      switchTo(tiers[index + 1].tier, now, p, 'down');
      return true;
    }
    if (index > 0 && calmMs >= upWait) {
      baseP95 = null;
      switchTo(tiers[index - 1].tier, now, p, 'up');
      return true;
    }
    return false;
  }

  return {
    /** 初回描画の時刻。呼ばなければ最初のサンプルの開始時刻を使う。 */
    start(now) { startAt ??= now; },
    /** 1フレーム分の時間を渡す。段階が変わったら true。 */
    sample(ms, now) {
      startAt ??= now - ms;
      if (!(ms > 0) || ms > rules.maxSampleMs || now - startAt <= rules.warmupMs) return false;
      if (skipNext) { skipNext = false; return false; }
      samples.push([Math.round(now), ms]);
      if (samples.length > rules.keepSamples) samples.shift();
      if (!auto) return false;
      window_.push(ms);
      windowSum += ms;
      while (window_.length > rules.windowSamples && windowSum - window_[0] >= rules.windowMs) {
        windowSum -= window_.shift();
      }
      return decide(ms, now);
    },
    /** 段階を固定する（計測用）。以後は自動で変えない。 */
    force(next, now) {
      if (!Number.isInteger(next) || next < 0 || next >= table.length) return;
      auto = false;
      if (next !== tier) switchTo(next, now, null, 'forced');
    },
    get tier() { return tier; },
    get settings() { return tierSettings(dpr, tier, table); },
    get switches() { return switches.map(s => ({ ...s })); },
    get samples() { return samples.map(s => [...s]); },
    get upWaitMs() { return upWait; },
  };
}
