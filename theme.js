// UI の基調色。theme が無ければ現行の値そのもの、あれば3色から派生する（純関数）。

export const DEFAULT_THEME_VARS = Object.freeze({
  '--bg': '#070a14',
  '--bg-rgb': '7, 10, 20',
  '--accent': '#4da3ff',
  '--accent-rgb': '77, 163, 255',
  '--accent-2': '#6ee7d8',
  '--accent-2-rgb': '110, 231, 216',
  '--line-rgb': '120, 140, 200',
  '--line-2-rgb': '130, 155, 220',
  '--surface-rgb': '24, 32, 58',
  '--panel-rgb': '18, 23, 42',
  '--surface-deep-rgb': '14, 18, 32',
  '--sheet-rgb': '14, 18, 34',
  '--field-rgb': '10, 13, 24',
  '--intro-rgb': '12, 16, 30',
  '--tag-rgb': '10, 14, 28',
  '--title-a': '#9fc6ff',
  '--title-b': '#ffc98a',
  '--shade-rgb': '4, 7, 16',
  '--on-accent': '#081018',
});

const HEX = /^#[0-9a-fA-F]{6}$/;
const parse = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const hex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
const rgb = c => c.map(Math.round).join(', ');
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const WHITE = [255, 255, 255];

export function luminance(color) {
  const [r, g, b] = parse(color).map(v => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export function isTheme(theme) {
  return Boolean(theme) && HEX.test(theme.background) && HEX.test(theme.accent);
}

export function themeVars(theme) {
  if (!isTheme(theme)) return { ...DEFAULT_THEME_VARS };
  const bg = parse(theme.background);
  const accent = parse(theme.accent);
  const accent2 = HEX.test(theme.accent2 ?? '') ? parse(theme.accent2) : mix(accent, WHITE, 0.3);
  const surface = mix(mix(bg, accent, 0.08), WHITE, 0.05);
  const line = mix(accent, bg, 0.45);
  const deep = mix(bg, accent, 0.04);
  return {
    '--bg': hex(bg),
    '--bg-rgb': rgb(bg),
    '--accent': hex(accent),
    '--accent-rgb': rgb(accent),
    '--accent-2': hex(accent2),
    '--accent-2-rgb': rgb(accent2),
    '--line-rgb': rgb(line),
    '--line-2-rgb': rgb(line),
    '--surface-rgb': rgb(surface),
    '--panel-rgb': rgb(mix(bg, accent, 0.06)),
    '--surface-deep-rgb': rgb(deep),
    '--sheet-rgb': rgb(deep),
    '--field-rgb': rgb(deep),
    '--intro-rgb': rgb(deep),
    '--tag-rgb': rgb(deep),
    '--title-a': hex(mix(accent, WHITE, 0.4)),
    '--title-b': hex(mix(accent2, WHITE, 0.4)),
    '--shade-rgb': rgb(mix(bg, [0, 0, 0], 0.4)),
    '--on-accent': contrastRatio(theme.accent, '#081018') >= contrastRatio(theme.accent, '#ffffff')
      ? '#081018' : '#ffffff',
  };
}
