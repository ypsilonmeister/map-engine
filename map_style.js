// 色と線種の実体は各地図の config.js が持つ。ここは受け渡しと変換だけ。
export { GROUP_COLORS, EDGE_STYLES } from '../config.js';

export function hexColor(n) {
  return '#' + n.toString(16).padStart(6, '0');
}
