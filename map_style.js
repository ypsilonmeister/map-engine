// 色と線種の既定は各地図の config.js が持つ。配色はデータ側（palette.json →
// data.json の palette）があれば applyPalette で上書きする。ここは受け渡しと変換だけ。
import { GROUP_COLORS as _GC, EDGE_STYLES as _ES } from '../config.js';

export const GROUP_COLORS = _GC;
export const EDGE_STYLES = _ES;

export function hexColor(n) {
  return '#' + n.toString(16).padStart(6, '0');
}

function parseHex(h) {
  return (typeof h === 'string' && /^#[0-9a-fA-F]{6}$/.test(h)) ? parseInt(h.slice(1), 16) : null;
}

// data.json の palette（{"groups": {分野: "#rrggbb"}, "edges": {種別: "#rrggbb"}}）で
// config.js の色を上書きする。線種・太さ・透明度は config 側のまま。
export function applyPalette(palette) {
  if (!palette) return;
  for (const [g, h] of Object.entries(palette.groups ?? {})) {
    const c = parseHex(h);
    if (c !== null && g in GROUP_COLORS) GROUP_COLORS[g] = c;
  }
  for (const [t, h] of Object.entries(palette.edges ?? {})) {
    const c = parseHex(h);
    if (c !== null && EDGE_STYLES[t]) EDGE_STYLES[t].color = c;
  }
}
