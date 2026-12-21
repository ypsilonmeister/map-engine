// 時代の明暗: 分野色の色相・彩度を保ち、OKLCH の明度だけを年の順位で動かす（純関数）。
import { contrastRatio } from './theme.js';
import { yearRankT } from './year_rank.js';

/** dark: 最古側へ下げる明度の上限、light: 最新側へ上げる上限、minContrast: 背景との比の下限。 */
export const ERA_SHADE = Object.freeze({ dark: 0.18, light: 0.04, minContrast: 3 });

const GAMUT_EPS = 1e-6;
const SEARCH_STEPS = 30;

const toLinear = s => (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
const toSrgb = v => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

export function hexToOklch(hex) {
  const [r, g, b] = [1, 3, 5].map(i => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L, C: Math.hypot(A, B), h: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360 };
}

/** 線形 sRGB（色域外の値もそのまま返す）。 */
export function oklchToLinear({ L, C, h }) {
  const A = C * Math.cos((h * Math.PI) / 180);
  const B = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export function inGamut(color) {
  return oklchToLinear(color).every(v => v >= -GAMUT_EPS && v <= 1 + GAMUT_EPS);
}

/** '#rrggbb'。色域外は null。 */
export function oklchToHex(color) {
  if (!inGamut(color)) return null;
  return '#' + oklchToLinear(color)
    .map(v => Math.round(toSrgb(Math.min(1, Math.max(0, v))) * 255).toString(16).padStart(2, '0'))
    .join('');
}

// ok(inside) が真のとき、inside から outside へ向けて ok を保てる限界の値
function limit(inside, outside, ok) {
  if (ok(outside)) return outside;
  let a = inside;
  let b = outside;
  for (let i = 0; i < SEARCH_STEPS; i++) {
    const m = (a + b) / 2;
    if (ok(m)) a = m; else b = m;
  }
  return a;
}

/** 分野色の明度の両端（Lmin=最古、Lmax=最新）。C と h は元の値。 */
export function shadeRange(hex, opts) {
  const { background, dark, light, minContrast } = { ...ERA_SHADE, ...opts };
  const { L: L0, C, h } = hexToOklch(hex);
  let Lmax = limit(L0, L0 + light, L => inGamut({ L, C, h }));
  // 色域の許容誤差で生じる、色に表れない伸びは捨てる
  if (Lmax - L0 < 1e-4) Lmax = L0;
  const readable = L => {
    const c = oklchToHex({ L, C, h });
    return c !== null && contrastRatio(c, background) >= minContrast;
  };
  // 元の色がすでに下限未満なら暗くしない
  const Lmin = contrastRatio(hex, background) >= minContrast ? limit(L0, L0 - dark, readable) : L0;
  return { L0, Lmin, Lmax, C, h };
}

function shadeIn(hex, { L0, Lmin, Lmax, C, h }, t) {
  if (t == null) return { hex, L: L0 };
  const L = Lmin + (Lmax - Lmin) * t;
  return { hex: oklchToHex({ L, C, h }), L };
}

/** 年の順位 t（0=最古、1=最新、null=年なし）の陰影色と、丸め前の明度。 */
export function shadeColor(hex, t, opts) {
  return shadeIn(hex, shadeRange(hex, opts), t);
}

/** ノード id → 色（0xrrggbb）。groupColors は 分野 → 0xrrggbb。分野色が無いノードは白。 */
export function eraNodeColors(nodes, groupColors, opts) {
  const rank = yearRankT(nodes);
  const ranges = new Map();
  return new Map(nodes.map(n => {
    const color = groupColors[n.group];
    if (color == null) return [n.id, 0xffffff];
    const hex = '#' + color.toString(16).padStart(6, '0');
    if (!ranges.has(n.group)) ranges.set(n.group, shadeRange(hex, opts));
    return [n.id, parseInt(shadeIn(hex, ranges.get(n.group), rank.get(n.id)).hex.slice(1), 16)];
  }));
}
