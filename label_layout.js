// ラベルの間引き：表示したい集合を決める layoutLabels と、表示状態をそれに合わせる labelStore。
// DOM / three.js 非依存（テクスチャの作成・破棄はコールバックで受け取る）。

export const LABEL_MIN_PX = 14;      // 表示するラベルの画面上の最小高さ（CSS px）
export const LABEL_CULL_PX = 5;      // 通常層はこれより小さく投影されるなら出さない
export const LABEL_EDGE_PX = 4;      // 画面端から空ける余白
export const SEARCH_FORCE_MAX = 12;  // 検索ヒットがこの件数以下なら全件を強制表示
export const LABEL_SHOW_MAX = 100;
export const LABEL_TEX_ACTIVE_MAX = 117;
export const LABEL_TEX_IDLE_MAX = 43;
export const TIER = { force: 0, priority: 1, major: 2, normal: 3 };

const GAP = 3;
const CELL = 64;
const SHOWN_BONUS = 1.5; // 同じ層の中で、前回表示していた候補を少し優先する

/** 検索ヒットの強制表示は、年代内のヒット数で決める */
export function forcesSearchHits(nodes) {
  let hits = 0;
  for (const o of nodes) if (o.searchHit && o.timeVisible) hits++;
  return hits <= SEARCH_FORCE_MAX;
}

/** 通常表示でのラベルの層。年代外で退場中の検索ヒットは強制枠に入れない */
export function labelTier({
  hovered, selected, intro, searchHit, timeVisible, forceHits, neighbor, spawnLeft, major,
}) {
  if (hovered || selected || intro || (timeVisible && searchHit && forceHits)) return TIER.force;
  if (searchHit || neighbor || spawnLeft > 0) return TIER.priority;
  return major ? TIER.major : TIER.normal;
}

export function labelScale(hNat) {
  return Math.max(1, LABEL_MIN_PX / Math.max(hNat, 1e-6));
}

// 1軸分の寄せ：収まらない長さなら中央、そうでなければはみ出す分だけ平行移動
function nudge(c, half, size) {
  if (half * 2 > size - 2 * LABEL_EDGE_PX) return size / 2;
  return Math.min(Math.max(c, LABEL_EDGE_PX + half), size - LABEL_EDGE_PX - half);
}

/**
 * @param candidates [{ id, x, y, halfW, halfH, hNat, depth, tier, degree, wasShown }]
 *   near / far はカメラの描画範囲。範囲外の深度の候補は描かれないので配置しない。
 * @returns { shown: [{id, tier}]（優先度順）, placed: Map<id, {dx, dy, rect}>（全候補）, cellVisits }
 */
export function layoutLabels(candidates, {
  width, height, showMax = LABEL_SHOW_MAX, activeMax = LABEL_TEX_ACTIVE_MAX, near = 0, far = Infinity,
}) {
  const placed = new Map();
  const list = [];
  for (const c of candidates) {
    if (!(c.depth > near && c.depth < far)) continue;
    if (c.tier === TIER.normal && c.hNat < LABEL_CULL_PX) continue;
    const x = nudge(c.x, c.halfW, width);
    const y = nudge(c.y, c.halfH, height);
    const rect = { left: x - c.halfW, right: x + c.halfW, top: y - c.halfH, bottom: y + c.halfH };
    placed.set(c.id, { dx: x - c.x, dy: y - c.y, rect });
    list.push(c);
  }
  const score = c => c.degree + (c.wasShown ? SHOWN_BONUS : 0);
  list.sort((a, b) => a.tier - b.tier || score(b) - score(a) || a.depth - b.depth
    || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const grid = new Map();
  // 拡大すると矩形は画面の何百倍にもなるので、走査は画面と余白のセルに限る
  const span = (lo, hi, size) => [
    Math.floor((Math.max(lo, 0) - GAP) / CELL),
    Math.floor((Math.min(hi, size) + GAP) / CELL),
  ];
  let cellVisits = 0;
  const cells = (r, fn) => {
    const [i0, i1] = span(r.left, r.right, width);
    const [j0, j1] = span(r.top, r.bottom, height);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        cellVisits++;
        if (fn(i * 4096 + j)) return true;
      }
    }
    return false;
  };
  const add = r => cells(r, k => {
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(r);
    return false;
  });
  const hits = r => cells(r, k => (grid.get(k) ?? []).some(o =>
    r.left < o.right + GAP && r.right > o.left - GAP && r.top < o.bottom + GAP && r.bottom > o.top - GAP));

  const forced = list.filter(c => c.tier === TIER.force).length;
  const budget = Math.min(showMax, activeMax - forced);
  const shown = [];
  let used = 0;
  for (const c of list) {
    const { rect } = placed.get(c.id);
    if (c.tier !== TIER.force) {
      if (used >= budget) break;
      if (hits(rect)) continue;
      used++;
    }
    add(rect);
    shown.push({ id: c.id, tier: c.tier });
  }
  return { shown, placed, cellVisits };
}

/**
 * 選択解除の最初のフレームを検出し、選択前に表示していた集合を覚える。
 * 選択中は階層（選択・近傍）が変わって表示集合から外れるラベルがあり、そのまま解除すると
 * show が 0 から増える。解除フレームでは選択前の集合を wasShown とし、配置後に finish() で確定する。
 */
export function createReleaseMemory() {
  let pre = new Set();
  let wasFocus = false;
  return {
    frame(store, focusing) {
      const released = wasFocus && !focusing;
      // 集合の保存は選択開始の初回だけ。frame() は配置の前に呼ばれるため、この時点の
      // store.active は選択直前の表示集合を保持している。未選択が続く間はコピーしない。
      if (focusing && !wasFocus) {
        pre = new Set();
        for (const [id, r] of store.active) if (r.target === 1) pre.add(id);
      }
      wasFocus = focusing;
      return {
        released,
        wasShown: id => (released ? pre.has(id) : store.active.get(id)?.target === 1),
      };
    },
  };
}

/**
 * 系譜（#10）に選択を変えずに入る直前の表示集合を、選択ノードと組にして覚える。
 * 系譜を Esc やボタンで解除して選択が残るとき、解除フレームの wasShown にこの集合を使うと、
 * 系譜の前に読めた近傍ラベルが前回表示の加点つきで戻る。
 */
export function createLineageLabelMemory() {
  let saved = null; // { id, set }
  return {
    enter(store, selectedId) {
      const set = new Set();
      for (const [id, r] of store.active) if (r.target === 1) set.add(id);
      saved = { id: selectedId, set };
    },
    /** 系譜を表示したまま選択が移った。古い選択の集合は使わない */
    retarget(selectedId) {
      if (saved && saved.id !== selectedId) saved = null;
    },
    /** 選択を残す解除の最初の配置で一度だけ呼ぶ。記憶は消す */
    release(selectedId) {
      const set = saved && saved.id === selectedId ? saved.set : new Set();
      saved = null;
      return set;
    },
    clear() { saved = null; },
  };
}

/** フェードの1ステップ。差が 0.005 未満になったら目標値に固定する。 */
export function stepLabelShow(show, target, dt, reduced = false) {
  if (reduced) return target;
  const next = show + (target - show) * (1 - Math.exp(-dt * 10));
  return Math.abs(target - next) < 0.005 ? target : next;
}

/**
 * ラベルの表示状態とテクスチャの枠。「使用中 ≤ activeMax」「待機 ≤ idleMax」を
 * どの操作の直後でも保つ。
 * create(id) はテクスチャを作り、dispose(tex) は破棄し、bind(id, tex|null) は見た目へ反映する。
 */
export function createLabelStore({
  create, dispose, bind = () => {},
  activeMax = LABEL_TEX_ACTIVE_MAX, idleMax = LABEL_TEX_IDLE_MAX,
}) {
  const active = new Map(); // id -> { tex, show, target, tier }
  const idle = new Map();   // id -> tex（挿入順 = 古い順）
  const stats = { created: 0, maxActive: 0, maxIdle: 0, maxTotal: 0 };
  function observe() {
    stats.maxActive = Math.max(stats.maxActive, active.size);
    stats.maxIdle = Math.max(stats.maxIdle, idle.size);
    stats.maxTotal = Math.max(stats.maxTotal, active.size + idle.size);
  }
  function release(id) {
    const rec = active.get(id);
    active.delete(id);
    bind(id, null);
    // 待機が満杯なら先に最古を破棄して、上限を一瞬も超えない
    while (idle.size >= idleMax) {
      const [oldId, tex] = idle.entries().next().value;
      idle.delete(oldId);
      dispose(tex);
    }
    idle.set(id, rec.tex);
    observe();
  }
  function evict() {
    let pick = null;
    for (const [id, r] of active) {
      if (r.target !== 0) continue;
      if (!pick || r.show < pick.r.show
        || (r.show === pick.r.show && (r.tier > pick.r.tier || (r.tier === pick.r.tier && id < pick.id)))) {
        pick = { id, r };
      }
    }
    if (!pick) return false;
    release(pick.id);
    return true;
  }
  function settle() {
    for (const [id, r] of active) if (r.show === 0 && r.target === 0) release(id);
  }
  return {
    active,
    idle,
    stats,
    /** entries は表示集合 D を優先度順に並べた [{id, tier}] */
    reconcile(entries) {
      const wanted = new Map(entries.map(e => [e.id, e.tier]));
      // 1. 使用中の目標を先に合わせる（退場中に戻ったものはここで 1 に戻る）
      for (const [id, r] of active) {
        r.target = wanted.has(id) ? 1 : 0;
        if (wanted.has(id)) r.tier = wanted.get(id);
      }
      // 2. 入場の確保
      for (const { id, tier } of entries) {
        if (active.has(id)) continue;
        if (active.size >= activeMax && !evict()) break;
        let tex = idle.get(id);
        if (tex !== undefined) idle.delete(id);
        else {
          tex = create(id);
          stats.created++;
        }
        active.set(id, { tex, show: 0, target: 1, tier });
        bind(id, tex);
        observe();
      }
      // 3. 消え切ったものを待機へ
      settle();
    },
    step(dt, reduced = false) {
      let pending = 0;
      for (const r of active.values()) {
        r.show = stepLabelShow(r.show, r.target, dt, reduced);
        if (r.show !== r.target) pending++;
      }
      settle();
      return pending;
    },
    /** 全ラベルを目標値へ即時確定する */
    finish() {
      for (const r of active.values()) r.show = r.target;
      settle();
    },
    /** 言語切替：待機は捨て、使用中だけ作り直す */
    rebuild() {
      for (const tex of idle.values()) dispose(tex);
      idle.clear();
      for (const [id, r] of active) {
        dispose(r.tex);
        r.tex = create(id);
        stats.created++;
        bind(id, r.tex);
      }
    },
  };
}
