// ポスター書き出し（Issue #28）: いまの地図をタイトル・地図名・年代範囲・凡例入りの PNG にする。
// 凡例の組み立て・倍率・レイアウト・描画を持つ（DOM / three.js / config 非依存）。
// 寸法はすべて地図の CSS px で組み、出力時に倍率を掛ける。

export const POSTER_STRINGS = Object.freeze({
  ja: Object.freeze({
    posterBtn: 'PNG保存',
    posterBtnAria: 'いまの地図をPNG画像で書き出す',
    posterMapName: name => `地図: ${name}`,
    posterYearRange: (from, to) => (from === to ? `年代範囲: ${from}` : `年代範囲: ${from} 〜 ${to}`),
    posterError: '画像を書き出せませんでした',
  }),
  en: Object.freeze({
    posterBtn: 'Save PNG',
    posterBtnAria: 'Export the current map as a PNG image',
    posterMapName: name => `Map: ${name}`,
    posterYearRange: (from, to) => (from === to ? `Period: ${from}` : `Period: ${from} – ${to}`),
    posterError: 'Could not export the image',
  }),
});

export const POSTER = Object.freeze({
  targetLongSide: 2400,      // 地図部分の長辺の目標（出力 px）
  minScale: 2,               // CSS px に対する倍率の下限（文字が読める解像度）
  maxScale: 4,
  maxSide: 4096,             // 地図部分の一辺の上限（GPU の描画バッファ）
  maxArea: 16_000_000,       // 画像全体の画素数の上限（モバイルのキャンバス上限に収める）
});

const TEXT_COLOR = '#e8eaf2';
const SUB_COLOR = '#b8bfd6';
const FONT_FAMILY = 'sans-serif';
const DIM_ALPHA = 0.35; // 画面の凡例 .chip.dim と同じ

/**
 * 画面の凡例とポスターが共有する凡例の内容。
 * mapDefs（config の MAP_FILTER）があれば分野を地図ごとの節に分け、辺種別は共通の節に1つ置く。
 */
export function buildLegendSections({
  mapDefs = null, nodes, groupNames, edgeStyles, lang, edgesLabel, groupItem, edgeItem,
}) {
  const edges = Object.entries(edgeStyles).map(([type, style]) => edgeItem(type, style));
  if (!mapDefs?.length) return [{ label: null, items: [...groupNames.map(g => groupItem(g)), ...edges] }];
  const groupsByMap = new Map();
  for (const n of nodes) {
    if (!groupsByMap.has(n.map)) groupsByMap.set(n.map, new Set());
    groupsByMap.get(n.map).add(n.group);
  }
  const sections = [];
  for (const d of mapDefs) {
    const groups = groupsByMap.get(d.id);
    if (!groups?.size) continue;
    const label = lang === 'en' ? (d.en ?? d.id) : (d.ja ?? d.id);
    sections.push({ label, items: [...groups].map(g => groupItem(g)) });
  }
  sections.push({ label: edgesLabel, items: edges });
  return sections;
}

/** 年代範囲の両端の表示文字列。現在位置が最古より前（再生の冒頭）なら両端とも現在位置の表示 */
export function yearRange(years, current, format) {
  const known = years.filter(y => y !== null && y !== undefined);
  const min = known.length ? Math.min(...known) : current;
  if (current < min) return { from: format(current), to: format(current) };
  return { from: format(min), to: format(current) };
}

/** 地図の CSS 寸法と画像全体の CSS 寸法から出力倍率を決める */
export function posterScale({ mapW, mapH, width, height, maxSide = POSTER.maxSide }) {
  const long = Math.max(mapW, mapH, 1);
  const wanted = Math.min(POSTER.maxScale, Math.max(POSTER.minScale, POSTER.targetLongSide / long));
  return Math.min(wanted, Math.min(maxSide, POSTER.maxSide) / long, Math.sqrt(POSTER.maxArea / (width * height)));
}

// 欧文は単語単位、和文は1文字単位で折り返す
export function wrapText(text, maxWidth, measure) {
  const lines = [];
  let line = '';
  for (const token of String(text).match(/[\x21-\x7e\u00c0-\u024f]+|\s+|./gu) ?? []) {
    if (line.trim() && measure(line + token) > maxWidth) {
      lines.push(line.trimEnd());
      line = token.trimStart();
    } else {
      line += token;
    }
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines;
}

/**
 * 上から「タイトル・地図名と年代範囲」「地図」「凡例」を積む。
 * @param measure (text, font) => 幅
 * @returns { width, height, map: {x, y, w, h}, ops }（ops は描画命令。座標は CSS px）
 */
export function layoutPoster({ mapW, mapH, title, mapName, yearText, sections, measure }) {
  const u = Math.max(1, mapW / 900); // 広い画面では文字も大きくし、全体表示でも読めるようにする
  const pad = 16 * u;
  const inner = Math.max(mapW - pad * 2, 1);
  const ops = [];
  let y = pad;

  const paragraph = (text, size, weight, color) => {
    const font = `${weight} ${size}px ${FONT_FAMILY}`;
    for (const line of wrapText(text, inner, s => measure(s, font))) {
      ops.push({ kind: 'text', text: line, x: pad, y: y + size * 0.65, font, color, maxWidth: inner });
      y += size * 1.3;
    }
  };
  paragraph(title, 26 * u, 800, '#ffffff');
  paragraph(mapName, 13 * u, 400, SUB_COLOR);
  paragraph(yearText, 16 * u, 700, TEXT_COLOR);
  y += pad / 2;

  const map = { x: 0, y, w: mapW, h: mapH };
  y += mapH + pad / 2;

  const size = 13 * u;
  const row = size * 1.8;
  const gap = 14 * u;
  const font = `400 ${size}px ${FONT_FAMILY}`;
  const headFont = `700 ${size}px ${FONT_FAMILY}`;
  for (const section of sections) {
    let x = pad;
    if (section.label) {
      ops.push({ kind: 'text', text: section.label, x, y: y + row / 2, font: headFont, color: TEXT_COLOR, maxWidth: inner });
      y += row;
    }
    for (const item of section.items) {
      const mark = (item.kind === 'edge' ? 22 : 10) * u;
      const lead = mark + 6 * u;
      const w = Math.min(lead + measure(item.label, font), inner);
      if (x > pad && x + w > pad + inner) {
        x = pad;
        y += row;
      }
      const alpha = item.dim ? DIM_ALPHA : 1;
      if (item.kind === 'edge') {
        ops.push({ kind: 'line', x, y: y + row / 2, w: mark, width: 3 * u, dash: lineDash(item.lineStyle, u), color: item.color, alpha });
      } else {
        ops.push({ kind: 'dot', x: x + mark / 2, y: y + row / 2, r: mark / 2, color: item.color, alpha });
      }
      ops.push({ kind: 'text', text: item.label, x: x + lead, y: y + row / 2, font, color: TEXT_COLOR, alpha, maxWidth: inner - lead });
      x += w + gap;
    }
    if (section.items.length) y += row;
  }
  return { width: mapW, height: y + pad, map, unit: u, ops };
}

function lineDash(lineStyle, u) {
  if (lineStyle === 'dashed') return [6 * u, 3 * u];
  if (lineStyle === 'dotted') return [3 * u, 3 * u];
  return [];
}

/** 文字と凡例の描画（ctx は出力倍率を掛けた状態で渡す） */
export function drawPosterOps(ctx, ops) {
  for (const op of ops) {
    ctx.save();
    ctx.globalAlpha = op.alpha ?? 1;
    if (op.kind === 'text') {
      ctx.font = op.font;
      ctx.fillStyle = op.color;
      ctx.textBaseline = 'middle';
      ctx.fillText(op.text, op.x, op.y, op.maxWidth);
    } else if (op.kind === 'dot') {
      ctx.fillStyle = op.color;
      ctx.beginPath();
      ctx.arc(op.x, op.y, op.r, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = op.color;
      ctx.lineWidth = op.width;
      ctx.setLineDash(op.dash);
      ctx.beginPath();
      ctx.moveTo(op.x, op.y);
      ctx.lineTo(op.x + op.w, op.y);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** 保存ファイル名。ファイル名に使えない文字は - にする */
export function posterFileName(mapName, yearLabel) {
  const clean = s => String(s).replace(/[\\/:*?"<>|\x00-\x1f\s]+/g, '-').replace(/^[-.]+|-+$/g, '');
  return `${[clean(mapName), clean(yearLabel)].filter(Boolean).join('_') || 'map'}.png`;
}
