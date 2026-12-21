// 統合ビューの関係フィルター（Issue #70 試作B2）: 地図を選ぶと、その地図を芯に
// 辺でつながる範囲だけが残り、他は沈む。focus_dim.js と同じく純関数と係数のみを持ち、
// 呼び出し側が既存の不透明度へ掛けて合成する（上書きしない）。
import { focusFactor } from './focus_dim.js';

/** 2ホップ先の係数（半減光） */
export const MAP_FILTER_MID = 0.5;
/** 範囲外の係数（#18 のフォーカス減光と同じ値） */
export const MAP_FILTER_DIM = 0.15;

/**
 * フィルターを有効にするかを決める唯一の場所。
 * 系譜の道（#10）が表示中は系譜が最優先のため無効。ガイド中も無効（#18 と同じ規則）。
 */
export function mapFilterEnabled({ selected = null, lineageActive = false, guideActive = false } = {}) {
  return selected !== null && selected !== undefined && !lineageActive && !guideActive;
}

/**
 * 選択した地図からの BFS 距離で係数表を作る（選択変更時のみ計算し、毎フレームは持たない）。
 * 距離0（自地図）と1ホップは 1、2ホップは MAP_FILTER_MID、それ以外は MAP_FILTER_DIM。
 * 辺は無向としてたどる（同定辺を含む全種別）。
 *
 * @param nodes [{ id, map }]
 * @param edges [{ s, t }]
 * @param selected 選択中の地図キー（ノードの map の値）。null なら null を返す
 * @param key ノードの所属を表す項目名（既定 'map'）
 * @returns Map<id, number> | null
 */
export function mapFilterCoefficients(nodes, edges, selected, key = 'map') {
  if (selected === null || selected === undefined) return null;
  const dist = new Map();
  const queue = [];
  for (const n of nodes) {
    if (n[key] === selected) { dist.set(n.id, 0); queue.push(n.id); }
  }
  const adj = new Map();
  for (const e of edges) {
    if (!adj.has(e.s)) adj.set(e.s, []);
    if (!adj.has(e.t)) adj.set(e.t, []);
    adj.get(e.s).push(e.t);
    adj.get(e.t).push(e.s);
  }
  for (let head = 0; head < queue.length; head++) {
    const id = queue[head];
    const d = dist.get(id);
    if (d >= 2) continue;
    for (const nb of adj.get(id) ?? []) {
      if (!dist.has(nb)) { dist.set(nb, d + 1); queue.push(nb); }
    }
  }
  const out = new Map();
  for (const n of nodes) {
    const d = dist.get(n.id);
    out.set(n.id, d === undefined ? MAP_FILTER_DIM : d <= 1 ? 1 : MAP_FILTER_MID);
  }
  return out;
}

/** ノード1個のフィルター係数。係数表が無ければ 1 */
export function mapFilterFactor(coef, id) {
  if (!coef) return 1;
  return coef.get(id) ?? MAP_FILTER_DIM;
}

/** 辺1本のフィルター係数（両端の小さい方。橋は両端が残れば 1 のまま） */
export function mapFilterEdgeFactor(coef, e) {
  if (!coef) return 1;
  return Math.min(mapFilterFactor(coef, e.s), mapFilterFactor(coef, e.t));
}

/**
 * フィルターとフォーカス減光（#18）の合成。優先順位は 系譜 ＞ 統合フィルタ ＞ フォーカス。
 * フィルターで沈んだ（MAP_FILTER_DIM）ノードにはフォーカスを重ねない
 * （二重に沈めて真っ暗にしないため）。それ以外は係数の積で合成する。
 */
export function composeDimFactor({ coef = null, focusKeep = null, focusLevel = 0, id }) {
  const base = mapFilterFactor(coef, id);
  if (focusKeep === null || focusLevel <= 0) return base;
  if (coef && base <= MAP_FILTER_DIM) return base;
  return base * focusFactor(focusKeep, id, focusLevel);
}

/** チップの文言（エンジン既定。地図側 STRINGS の同名キーで上書きできる） */
export const MAP_FILTER_STRINGS = {
  ja: { mapFilterAll: 'すべて', legendToggle: '凡例', legendEdges: '関係の種類' },
  en: { mapFilterAll: 'All', legendToggle: 'Legend', legendEdges: 'Relation types' },
};

/**
 * 凡例の分野チップを淡くするか（B3）。フィルター係数表があるとき、
 * その分野のノードの最大係数が 1 未満（全部が半減光以下）なら淡くする。
 */
export function legendGroupDimmed(coef, nodes, group) {
  if (!coef) return false;
  let max = 0;
  for (const n of nodes) {
    if (n.group !== group) continue;
    const f = coef.get(n.id) ?? MAP_FILTER_DIM;
    if (f > max) max = f;
    if (max >= 1) return false;
  }
  return max < 1;
}
