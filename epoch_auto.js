// エポックの自動送り: 滞在時間・カード状態・到達イベント。純関数のみ（DOM / config / three.js 非依存）。

export const EPOCH_AUTO = Object.freeze({
  base: 1.5,
  min: 5,
  max: 24,
  grace: 1.5,
  rate: Object.freeze({ ja: 7, en: 15 }),
});

export const EPOCH_AUTO_STRINGS = Object.freeze({
  ja: Object.freeze({ epochAutoPause: '自動送りを一時停止', epochAutoResume: '自動送りを再開' }),
  en: Object.freeze({ epochAutoPause: 'Pause auto-advance', epochAutoResume: 'Resume auto-advance' }),
});

export function countReadingChars(text, lang) {
  const s = String(text ?? '');
  if (lang === 'ja') return [...s.replace(/\s+/g, '')].length;
  return s.replace(/\s+/g, ' ').trim().length;
}

export function epochDwellSec(chars, lang) {
  const { base, min, max, rate } = EPOCH_AUTO;
  return Math.min(max, Math.max(min, base + chars / rate[lang]));
}

export function createCard({ dwell, mode = 'auto', userPaused = false, hoverWaived = false }) {
  return { dwell, elapsed: 0, mode, userPaused, transient: [], hoverWaived };
}

// 停止で始めるのはバッチの先頭だけ。バッチ内は直前のカードの閉じ方と再生状態を引き継ぐ。
export function nextCardInit({ batchHead, reduced, prev, prevReason }) {
  if (batchHead) return { mode: 'auto', userPaused: Boolean(reduced), hoverWaived: false };
  if (prevReason !== 'auto') return { mode: 'manual', userPaused: false, hoverWaived: false };
  return { mode: 'auto', userPaused: prev.userPaused, hoverWaived: prev.hoverWaived };
}

export function running(card) {
  return card.mode === 'auto' && !card.userPaused && card.transient.length === 0;
}

export function intentPlaying(card) {
  return card.mode === 'auto' && !card.userPaused;
}

export function progress(card) {
  return card.elapsed / card.dwell;
}

export function tick(card, dt) {
  if (!running(card) || !(dt > 0)) return { card, advance: false };
  const elapsed = Math.min(card.elapsed + dt, card.dwell);
  if (elapsed >= card.dwell) return { card: { ...card, elapsed, mode: 'done' }, advance: true };
  return { card: { ...card, elapsed }, advance: false };
}

// 止まっていた時計が動き出すときは、直後に送られないよう残りを grace 以上にする。
function withGrace(before, after) {
  if (running(before) || !running(after)) return after;
  return { ...after, elapsed: Math.min(after.elapsed, Math.max(0, after.dwell - EPOCH_AUTO.grace)) };
}

export function hold(card, reason) {
  if (reason === 'hover' && card.hoverWaived) return card;
  if (card.transient.includes(reason)) return card;
  return { ...card, transient: [...card.transient, reason] };
}

export function release(card, reason) {
  const waived = reason === 'hover' && card.hoverWaived;
  if (!waived && !card.transient.includes(reason)) return card;
  return withGrace(card, {
    ...card,
    transient: card.transient.filter(r => r !== reason),
    hoverWaived: reason === 'hover' ? false : card.hoverWaived,
  });
}

export function pause(card) {
  return card.mode === 'auto' ? { ...card, userPaused: true } : card;
}

// 利用者の明示的な再開は、ポインタがカードを出るまでホバー保留より優先する。
export function resume(card) {
  if (card.mode === 'done') return card;
  return withGrace(card, {
    ...card,
    mode: 'auto',
    elapsed: card.mode === 'manual' ? 0 : card.elapsed,
    userPaused: false,
    hoverWaived: true,
    transient: card.transient.filter(r => r !== 'hover'),
  });
}

export function toggle(card) {
  return intentPlaying(card) ? pause(card) : resume(card);
}

export function setReduced(card, reduced) {
  return reduced ? pause(card) : card;
}

export function pointInRect(x, y, rect) {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

export function createEpochEvents() {
  const subs = new Set();
  return {
    on(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    emit(ev) {
      for (const fn of subs) fn(ev);
    },
  };
}
