#!/usr/bin/env python3
"""nodes_merged.csv / edges_merged.csv から data.json を生成する。

- group: 表示用の粗い分野グループ（対応表は各地図の map_config.json）。
  元の「分野」欄は field としてそのまま保持する。
- step: プロジェクト史モード用の出現順。出典 W 番号の最小値で決める
  （W-253=1, W-254=2, W-255=3, W-256=4）。
- エッジの year は edges_merged.csv の「関係発見年」（W-316 で全件付与、
  RECONCILIATION.md §9.1）をそのまま使う。年確度は yearConf として出す。
"""
import csv, json, re, sys
from datetime import date

import os
_cfg_path = os.path.join(os.getcwd(), "map_config.json")
_cfg = json.load(open(_cfg_path, encoding="utf-8")) if os.path.exists(_cfg_path) else {}
DEFAULT_GROUP = _cfg.get("default_group", "物理")
FIELD_TO_GROUP: dict[str, str] = _cfg.get("field_to_group", {})
FIELD_EN: dict[str, str] = _cfg.get("field_en", {})

def group_of(field, conf) -> tuple[str, bool]:
    if conf == "表示用ハブ":
        return "ハブ", False
    key = (field or "").strip()
    if key in FIELD_TO_GROUP:
        return FIELD_TO_GROUP[key], False
    return DEFAULT_GROUP, True

STEP_RANK = {}

def build_step_rank(rows):
    ws = set()
    for r in rows:
        ws.update(int(x) for x in re.findall(r"W-(\d+)", r.get("出所W番号") or ""))
    return {w: i + 2 for i, w in enumerate(sorted(ws))}

STEP_MODE = _cfg.get("step_mode", "rank")
STEP_OFFSET = int(_cfg.get("step_offset", 252))

def step_of(source):
    ws = [int(x) for x in re.findall(r"W-(\d+)", source or "")]
    if not ws:
        return 1
    if STEP_MODE == "offset":
        return min(ws) - STEP_OFFSET
    return STEP_RANK[min(ws)]

def publish_source(raw):
    """公開データ用の出所。作業台帳の W 番号は内部の台帳情報なので公開側には載せない
    （CSV の「出所W番号」欄にだけ残る）。W 番号以外の断片があれば、それだけを残す。"""
    rest = re.sub(r"W-\d+", "", raw or "")
    parts = [p.strip() for p in re.split(r"[;,/]", rest)]
    parts = [p for p in parts if any(ch.isalnum() for ch in p)]
    return ";".join(parts) or None

LABEL_TEXT_COLOR = "#e8eaf2"
THEME_KEYS = {"background", "accent", "accent2", "stars"}

def is_hex_color(val):
    return isinstance(val, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", val) is not None

def contrast_ratio(a, b):
    """WCAG の相対輝度によるコントラスト比。"""
    def lum(h):
        def lin(v):
            s = v / 255
            return s / 12.92 if s <= 0.04045 else ((s + 0.055) / 1.055) ** 2.4
        r, g, bl = (lin(int(h[i:i + 2], 16)) for i in (1, 3, 5))
        return 0.2126 * r + 0.7152 * g + 0.0722 * bl
    hi, lo = sorted((lum(a), lum(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)

# engine/node_material.js の MATERIAL_PRESETS と同じ名前（tests/test_build_data.py が照合する）
MATERIAL_NAMES = ("standard", "crystal", "stone", "brass", "halo")

def validate_palette(palette):
    for section in ("groups", "edges"):
        for key, val in palette.get(section, {}).items():
            if not is_hex_color(val):
                raise ValueError(f"palette.json {section}.{key}: bad color {val!r}")
    if "material" in palette and palette["material"] not in MATERIAL_NAMES:
        raise ValueError(f"palette.json material: unknown preset {palette['material']!r} "
                         f"(one of {', '.join(MATERIAL_NAMES)})")
    if "theme" not in palette:
        return
    theme = palette["theme"]
    if not isinstance(theme, dict):
        raise ValueError("palette.json theme: must be an object")
    unknown = set(theme) - THEME_KEYS
    if unknown:
        raise ValueError(f"palette.json theme: unknown keys {sorted(unknown)}")
    for key in ("background", "accent"):
        if key not in theme:
            raise ValueError(f"palette.json theme.{key}: required")
    for key, val in theme.items():
        if not (is_hex_color(val) or (key == "stars" and val is None)):
            raise ValueError(f"palette.json theme.{key}: bad color {val!r}")
    for label, color, minimum in (("label text", LABEL_TEXT_COLOR, 7), ("accent", theme["accent"], 3)):
        ratio = contrast_ratio(color, theme["background"])
        if ratio < minimum:
            raise ValueError(f"palette.json theme: {label} contrast {ratio:.2f} < {minimum}")

STATS_RE = re.compile(r"\d{4}-\d{2}-\d{2}時点で\d+ノード・\d+エッジ・エポック\d+件")

def stamp_readme_stats(nodes, edges, path="README.md", today=None):
    """README の「YYYY-MM-DD時点でNノード・Mエッジ・エポックK件」を実数で書き直す。

    件数が変わっていないときは日付も含めて一切触らない（CI の再生成チェックで
    日付だけが揺れるのを防ぐ）。README が無い・パターンが無い場合は何もしない。
    """
    if not os.path.exists(path):
        return False
    text = open(path, encoding="utf-8").read()
    m = STATS_RE.search(text)
    if not m:
        return False
    epochs = sum(1 for n in nodes if n.get("epoch"))
    current = f"{len(nodes)}ノード・{len(edges)}エッジ・エポック{epochs}件"
    if m.group(0).endswith(current):
        return False
    today = today or date.today().isoformat()
    stamped = STATS_RE.sub(f"{today}時点で{current}", text, count=1)
    with open(path, "w", encoding="utf-8") as f:
        f.write(stamped)
    return True

def validate_graph(nodes, edges):
    """グラフの整合性を検査する。(errors, warnings) を返す。

    errors（ビルドを止める）: ノードID重複／端点欠落／自己ループ／重複エッジ（始点・終点・種別）
    warnings（表示のみ）: 完全孤立ノード／時間矛盾（関係年 < min(両端の年)）
    年が無いノード・エッジは時間矛盾の対象外。max 定義は制作開始年＜完成年などで誤検出するため使わない。
    """
    errors, warnings = [], []
    seen = {}
    for n in nodes:
        seen[n["id"]] = seen.get(n["id"], 0) + 1
    for nid, c in seen.items():
        if c > 1:
            errors.append(f"ノードID重複: {nid!r} が {c} 件")
    by_id = {n["id"]: n for n in nodes}
    triples = {}
    connected = set()
    for e in edges:
        s, t, k = e["s"], e["t"], e["type"]
        label = f"{s} -[{k}]-> {t}"
        ok = True
        for role, end in (("始点", s), ("終点", t)):
            if end not in by_id:
                errors.append(f"端点が存在しないエッジ: {label}（{role} {end!r} が nodes にない）")
                ok = False
        if s == t:
            errors.append(f"自己ループ: {label}")
        triples[(s, t, k)] = triples.get((s, t, k), 0) + 1
        connected.update((s, t))
        if not ok:
            continue
        ys = [by_id[x]["year"] for x in (s, t) if by_id[x]["year"] is not None]
        if e["year"] is not None and ys and e["year"] < min(ys):
            warnings.append(f"時間矛盾: {label} 関係年{e['year']} < 両端の古い方{min(ys)}")
    for (s, t, k), c in triples.items():
        if c > 1:
            errors.append(f"重複エッジ: {s} -[{k}]-> {t} が {c} 件")
    for n in nodes:
        if n["id"] not in connected:
            warnings.append(f"完全孤立ノード: {n['id']} ({n['name']})")
    return errors, warnings

def main():
    global STEP_RANK
    with open("nodes_merged.csv", encoding="utf-8") as f:
        STEP_RANK = build_step_rank(list(csv.DictReader(f)))
    with open("edges_merged.csv", encoding="utf-8") as f:
        STEP_RANK.update(build_step_rank(list(csv.DictReader(f))))
    nodes = []
    fallback_nodes = []
    with open("nodes_merged.csv", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            year = r["発見年"].strip()
            group, fell_back = group_of(r["分野"], r["年確度"])
            if fell_back:
                fallback_nodes.append((r["id"], r["名前"], r["分野"]))
            nodes.append({
                "id": r["id"],
                "name": r["名前"],
                "field": r["分野"],
                "group": group,
                "desc": r["一言"],
                "year": int(year) if year.lstrip("-").isdigit() else None,
                "yearConf": r["年確度"],
                "source": publish_source(r["出所W番号"]),
                "step": step_of(r["出所W番号"]),
                "wiki": (r.get("wiki") or "").strip() or None,
                "wiki_en": (r.get("wiki_en") or "").strip() or None,
                "link": (r.get("link") or "").strip() or None,
                "field_en": FIELD_EN.get((r["分野"] or "").strip()),
                "name_en": (r.get("name_en") or "").strip() or None,
                "epoch": (r.get("epoch") or "").strip() or None,
                "epoch_en": (r.get("epoch_en") or "").strip() or None,
                "nobel": (r.get("nobel") or "").strip() or None,
                "nobel_en": (r.get("nobel_en") or "").strip() or None,
                "desc_en": (r.get("desc_en") or "").strip() or None,
            })
    if fallback_nodes:
        print(f"既定値（{DEFAULT_GROUP}）に落ちたノード ({len(fallback_nodes)}件):", file=sys.stderr)
        for nid, name, field in fallback_nodes:
            print(f"  - {nid} ({name}): 分野={field!r}", file=sys.stderr)
    by_id = {n["id"]: n for n in nodes}
    edges = []
    with open("edges_merged.csv", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            s, t = r["始点"], r["終点"]
            eyear = (r.get("関係発見年") or "").strip()
            edges.append({
                "s": s, "t": t, "type": r["種別"], "basis": r["根拠"], "basis_en": (r.get("basis_en") or "").strip() or None,
                "source": publish_source(r["出所W番号"]),
                "year": int(eyear) if eyear.lstrip("-").isdigit() else None,
                "yearConf": (r.get("年確度（エッジ）") or "").strip(),
            })
    # 整合性検査は step 計算より前（端点欠落を KeyError でなく専用メッセージにする）
    errors, warnings = validate_graph(nodes, edges)
    for w in warnings:
        print(f"警告: {w}", file=sys.stderr)
    if errors:
        print(f"データ整合性エラー ({len(errors)}件):", file=sys.stderr)
        for m in errors:
            print(f"  - {m}", file=sys.stderr)
        sys.exit(1)
    for e in edges:
        e["step"] = max(by_id[e["s"]]["step"], by_id[e["t"]]["step"])
    # 読者向けの文（説明・根拠・エポック）に作業台帳の W 番号が混入していたら止める
    prose_leaks = []
    for n in nodes:
        for f in ("desc", "desc_en", "epoch", "epoch_en"):
            if n.get(f) and re.search(r"W-\d+", n[f]):
                prose_leaks.append(f"node {n['id']}.{f}")
    for e in edges:
        for f in ("basis", "basis_en"):
            if e.get(f) and re.search(r"W-\d+", e[f]):
                prose_leaks.append(f"edge {e['s']}->{e['t']}.{f}")
    if prose_leaks:
        print("公開文に W 番号が混入しています:", prose_leaks, file=sys.stderr); sys.exit(1)
    with open("data.json", "w", encoding="utf-8") as f:
        out = {"nodes": nodes, "edges": edges}
        palette_path = os.path.join(os.getcwd(), "palette.json")
        if os.path.exists(palette_path):
            with open(palette_path, encoding="utf-8") as pf:
                palette = json.load(pf)
            validate_palette(palette)
            out["palette"] = palette
        json.dump(out, f, ensure_ascii=False, indent=1)
    if stamp_readme_stats(nodes, edges):
        print("README.md の件数を更新しました")
    print(f"nodes={len(nodes)} edges={len(edges)}")

if __name__ == "__main__":
    main()
