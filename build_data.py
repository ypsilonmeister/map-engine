import re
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
                "source": r["出所W番号"],
                "step": step_of(r["出所W番号"]),
                "wiki": (r.get("wiki") or "").strip() or None,
                "wiki_en": (r.get("wiki_en") or "").strip() or None,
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
                "source": r["出所W番号"],
                "year": int(eyear) if eyear.lstrip("-").isdigit() else None,
                "yearConf": (r.get("年確度（エッジ）") or "").strip(),
                "step": max(by_id[s]["step"], by_id[t]["step"]),
            })
    missing = [e for e in edges if e["s"] not in by_id or e["t"] not in by_id]
    if missing:
        print("端点が存在しないエッジ:", missing, file=sys.stderr); sys.exit(1)
    with open("data.json", "w", encoding="utf-8") as f:
        out = {"nodes": nodes, "edges": edges}
        palette_path = os.path.join(os.getcwd(), "palette.json")
        if os.path.exists(palette_path):
            with open(palette_path, encoding="utf-8") as pf:
                palette = json.load(pf)
            for section in ("groups", "edges"):
                for key, val in palette.get(section, {}).items():
                    if not (isinstance(val, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", val)):
                        raise ValueError(f"palette.json {section}.{key}: bad color {val!r}")
            out["palette"] = palette
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(f"nodes={len(nodes)} edges={len(edges)}")

if __name__ == "__main__":
    main()
