// エポックダイアログと科学史再生の純関数（DOM / three.js 非依存）

export const START_YEAR = -Infinity; // 何も発見されていない状態
export const PROLOGUE_TICKS = 20;    // 60ms × 20 ≒ 1.2秒
import { PLAY_STEP } from '../config.js';
export { PLAY_STEP };

export function formatYear(year, lang = 'ja') {
  if (year === null || year === undefined) return '—';
  if (lang === 'en') {
    if (year < 0) return `${-year} BCE`;
    return `${year}`;
  }
  if (year < 0) return `紀元前${-year}年`;
  return `${year}`;
}

export function timeLabelText(year, lang = 'ja') {
  if (lang === 'en') {
    if (year === START_YEAR) return 'Beginnings';
    if (year < 0) return `${-year} BCE`;
    return `Up to ${year}`;
  }
  if (year === START_YEAR) return 'はじまり';
  if (year < 0) return `紀元前${-year}年`;
  return `${year} 年まで`;
}

export function epochTimeline(nodes) {
  return nodes
    .filter(n => Boolean(n.epoch) && n.year !== null && n.year !== undefined)
    .sort((a, b) => a.year - b.year);
}

export function playStartYear(year, { min, max }) {
  if (year < min) return year;
  if (year === min || year >= max) return START_YEAR;
  return year;
}

export function nextPlayYear(year, timeline, { min, max }) {
  if (year >= max) return max;
  const cap = year < min ? min : Math.min(year + PLAY_STEP, max);
  const nextEpoch = timeline.find(n => n.year > year);
  if (nextEpoch && nextEpoch.year < cap) return nextEpoch.year;
  return cap;
}

export function epochsBetween(timeline, prev, next) {
  if (next <= prev) return [];
  return timeline.filter(n => n.year > prev && n.year <= next);
}

export function epochCardView(queueLength, batchTotal, lang = 'ja') {
  const total = Math.max(0, Math.floor(Number(batchTotal) || 0));
  const remaining = Math.max(0, Math.floor(Number(queueLength) || 0));
  const actionLabel = lang === 'en'
    ? (remaining > 1 ? 'Next' : 'Continue')
    : (remaining > 1 ? '次へ' : 'つづける');
  if (total <= 1) return { counter: '', actionLabel };
  const position = Math.min(total, Math.max(1, total - remaining + 1));
  return { counter: `${position} / ${total}`, actionLabel };
}
