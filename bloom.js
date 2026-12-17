// 導入演出「年代順の開花」(Issue #9) の時刻表と状態（純関数。DOM / three.js / config に依存しない）

export const BLOOM = Object.freeze({ totalSec: 2.5, fadeSec: 0.6, waitMaxSec: 77 });
if (!(BLOOM.fadeSec < BLOOM.totalSec)) throw new Error('BLOOM.fadeSec must be shorter than totalSec');

/** ノードごとの点灯開始秒。年の順位で等間隔に割り当て、年のないノードは最後の1枠。 */
export function bloomSchedule(nodes, { totalSec, fadeSec } = BLOOM) {
  const years = [...new Set(nodes.map(n => n.year).filter(y => y != null))].sort((a, b) => a - b);
  const rank = new Map(years.map((y, i) => [y, i]));
  const slots = years.length + (nodes.some(n => n.year == null) ? 1 : 0);
  return new Map(nodes.map(n => {
    const r = n.year == null ? years.length : rank.get(n.year);
    return [n.id, slots <= 1 ? 0 : (r / (slots - 1)) * (totalSec - fadeSec)];
  }));
}

const DONE = Object.freeze({ phase: 'done', t: 0 });

export function initBloom({ seen = false, reduced = false } = {}) {
  return seen || reduced ? DONE : { phase: 'waiting', t: 0 };
}

export function reduceBloom(state, ev) {
  if (state.phase === 'done') return state;
  switch (ev.type) {
    case 'skip':
    case 'reduced':
      return DONE;
    case 'ready':
      return state.phase === 'waiting' ? { phase: 'running', t: 0 } : state;
    case 'timeout':
      return state.phase === 'waiting' ? DONE : state;
    case 'tick': {
      if (state.phase !== 'running') return state;
      const t = state.t + ev.dt;
      return t >= BLOOM.totalSec ? DONE : { phase: 'running', t };
    }
    default:
      return state;
  }
}

/** 待機を抜けた遷移か（再訪の印を書く契機）。 */
export function leftWaiting(prev, next) {
  return prev.phase === 'waiting' && next.phase !== 'waiting';
}

/** ノードの不透明度に掛ける係数（0..1）。 */
export function bloomAlpha(state, startSec, { fadeSec } = BLOOM) {
  if (state.phase === 'done') return 1;
  if (state.phase === 'waiting') return 0;
  const x = Math.min(Math.max((state.t - startSec) / fadeSec, 0), 1);
  return x * x * (3 - 2 * x);
}

export function bloomNeedsFrame(state) {
  return state.phase === 'running';
}

/** 言語設定のキーから、同じ地図の「開花を見た」印のキーを作る。 */
export function bloomStorageKey(langKey) {
  return langKey.endsWith(':lang') ? `${langKey.slice(0, -':lang'.length)}:bloom-seen` : `${langKey}:bloom-seen`;
}
