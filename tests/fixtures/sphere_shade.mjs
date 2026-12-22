// テスト用: three.js r160 の MeshStandardMaterial を app.js の照明で見たときの、球の平均色（sRGB '#rrggbb'）。
// 直接光2灯＋環境光＋自己発光、トーンマッピングなし。霧・ハロー・flatShading は含めない
// （実際の描画画素での確認は tools/perf/materials.mjs）。
const toLinear = s => (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
const toSrgb = v => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const linear = hex => [1, 3, 5].map(i => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255));
const norm = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sat = x => Math.min(1, Math.max(0, x));

const AMBIENT = linear('#8899bb').map(c => c * 0.55);
const LIGHTS = [['#ffffff', 1.6, [80, 120, 60]], ['#6ea8ff', 0.7, [-90, -40, -80]]]
  .map(([hex, k, p]) => ({ color: linear(hex).map(c => c * k), dir: norm(p) }));
const VIEW = [0, 0, 1];
const EMISSIVE_INTENSITY = 0.22;

const NORMALS = [];
for (let i = -20; i <= 20; i++) {
  for (let j = -20; j <= 20; j++) {
    const x = i / 21;
    const y = j / 21;
    if (x * x + y * y < 1) NORMALS.push([x, y, Math.sqrt(1 - x * x - y * y)]);
  }
}

export function shadedHex(hex, { roughness, metalness, emissive }) {
  const base = linear(hex);
  const diffuse = base.map(c => (c * (1 - metalness)) / Math.PI);
  const f0 = base.map(c => 0.04 + (c - 0.04) * metalness);
  const a2 = Math.max(roughness, 0.0525) ** 4;
  const sum = [0, 0, 0];
  for (const n of NORMALS) {
    const out = base.map((c, i) => c * emissive * EMISSIVE_INTENSITY + AMBIENT[i] * diffuse[i]);
    const nv = sat(dot(n, VIEW));
    for (const { color, dir } of LIGHTS) {
      const nl = sat(dot(n, dir));
      if (nl === 0) continue;
      const h = norm([dir[0] + VIEW[0], dir[1] + VIEW[1], dir[2] + VIEW[2]]);
      const fresnel = 2 ** ((-5.55473 * sat(dot(VIEW, h)) - 6.98316) * sat(dot(VIEW, h)));
      const vis = 0.5 / Math.max(nl * Math.sqrt(a2 + (1 - a2) * nv * nv) + nv * Math.sqrt(a2 + (1 - a2) * nl * nl), 1e-6);
      const d = a2 / (Math.PI * (sat(dot(n, h)) ** 2 * (a2 - 1) + 1) ** 2);
      for (let i = 0; i < 3; i++) {
        out[i] += nl * color[i] * (diffuse[i] + (f0[i] * (1 - fresnel) + fresnel) * vis * d);
      }
    }
    for (let i = 0; i < 3; i++) sum[i] += sat(out[i]);
  }
  return '#' + sum.map(v => Math.round(toSrgb(v / NORMALS.length) * 255).toString(16).padStart(2, '0')).join('');
}
