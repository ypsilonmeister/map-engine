// 年代ヒストグラム（#8）の計算（純関数）。DOM・入力・カメラの配線は app.js が持つ。
import { yearRankT } from './year_rank.js';

export const HIST = { bandH: 48, hitH: 44, minBinPx: 4, maxBins: 48, sidePad: 8, minBarPx: 2, moveSec: 0.4 };

export const HIST_STRINGS = {
  ja: { yearHistAria: '年代ヒストグラム' },
  en: { yearHistAria: 'Year histogram' },
};

/** 帯の内幅 px からビン数を決める。年の種類数は超えない。 */
export function histBinCount(innerWidthPx, distinctYears) {
  return Math.max(1, Math.min(HIST.maxBins, Math.floor(innerWidthPx / HIST.minBinPx), distinctYears));
}

export function easeOutCubic(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return 1 - (1 - t) ** 3;
}

/** 年の順位で等分したビン。高さ（height01）は年幅あたりの件数を最大 1 に正規化した値。 */
export function yearHistogram(nodes, binCount) {
  const rank = yearRankT(nodes);
  const bins = Array.from({ length: binCount }, (_, index) => ({
    index, ids: [], count: 0, yearMin: null, yearMax: null, yearLo: null, yearHi: null,
    span: 0, density: 0, height01: 0,
  }));
  for (const n of nodes) {
    const t = rank.get(n.id);
    if (t == null) continue;
    const bin = bins[Math.min(binCount - 1, Math.floor(t * binCount))];
    bin.ids.push(n.id);
    bin.count++;
    bin.yearMin = bin.yearMin === null ? n.year : Math.min(bin.yearMin, n.year);
    bin.yearMax = bin.yearMax === null ? n.year : Math.max(bin.yearMax, n.year);
  }
  const filled = bins.filter(b => b.count > 0);
  filled.forEach((bin, i) => {
    bin.yearLo = bin.yearMin;
    // 年の空白は手前のビンの幅に含める
    bin.yearHi = i + 1 < filled.length ? filled[i + 1].yearMin : bin.yearMax + 1;
    bin.span = Math.max(bin.yearHi - bin.yearLo, 1);
    bin.density = bin.count / bin.span;
  });
  const max = Math.max(0, ...filled.map(b => b.density));
  for (const bin of filled) bin.height01 = bin.density / max;
  return bins;
}

/** 内幅の左端を 0 とした x（CSS px）のビン番号。範囲外は端に丸める。 */
export function binAtX(x, innerWidthPx, binCount) {
  const k = Math.floor(x / (innerWidthPx / binCount));
  return Math.max(0, Math.min(binCount - 1, k || 0));
}

/** ids の座標の算術平均。座標の無い id は除き、1件も無ければ null。 */
export function centroid(ids, posOf) {
  let x = 0, y = 0, z = 0, count = 0;
  for (const id of ids) {
    const p = posOf(id);
    if (!p) continue;
    x += p.x; y += p.y; z += p.z;
    count++;
  }
  return count ? { x: x / count, y: y / count, z: z / count } : null;
}

export function histVisible({ enabled, playing, epochOpen, guideActive, introShown }) {
  return Boolean(enabled && !playing && !epochOpen && !guideActive && !introShown);
}
