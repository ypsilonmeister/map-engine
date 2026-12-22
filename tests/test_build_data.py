"""python3 -m unittest discover -s tests"""
import json, os, subprocess, sys, tempfile, unittest

SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "build_data.py")
HEADER_N = "id,名前,分野,一言,発見年,年確度,出所W番号\nA,a,x,d,1,確定,W-1\n"
HEADER_E = "始点,終点,種別,根拠,出所W番号,関係発見年,年確度（エッジ）\n"
THEME = {"background": "#14100c", "accent": "#e07840", "accent2": "#e9c46a", "stars": None}

def build(palette):
    with tempfile.TemporaryDirectory() as d:
        for name, text in (("nodes_merged.csv", HEADER_N), ("edges_merged.csv", HEADER_E)):
            with open(os.path.join(d, name), "w", encoding="utf-8") as f:
                f.write(text)
        if palette is not None:
            with open(os.path.join(d, "palette.json"), "w", encoding="utf-8") as f:
                json.dump(palette, f)
        r = subprocess.run([sys.executable, SCRIPT], cwd=d, capture_output=True, text=True)
        out = None
        if r.returncode == 0:
            with open(os.path.join(d, "data.json"), encoding="utf-8") as f:
                out = json.load(f)
        return r, out

class ThemeTest(unittest.TestCase):
    def test_theme_is_embedded(self):
        r, out = build({"theme": THEME})
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(out["palette"]["theme"], THEME)

    def test_without_theme_output_is_unchanged(self):
        _, out = build({"groups": {"x": "#000000"}})
        self.assertEqual(out["palette"], {"groups": {"x": "#000000"}})
        _, out = build(None)
        self.assertNotIn("palette", out)

    def test_invalid_themes(self):
        for bad in ({**THEME, "accent": "red"}, {**THEME, "acent": "#ffffff"},
                    {"background": "#14100c"}, {**THEME, "background": "#eeeeee"},
                    {**THEME, "accent": "#222222"}):
            r, _ = build({"theme": bad})
            self.assertNotEqual(r.returncode, 0, bad)
            self.assertIn("ValueError", r.stderr)

class ReadmeStatsTest(unittest.TestCase):
    def build_with_readme(self, readme_text):
        d = tempfile.mkdtemp()
        header_n = "id,名前,分野,一言,発見年,年確度,出所W番号,epoch\nA,a,x,d,1,確定,W-1,解説\n"
        for name, text in (("nodes_merged.csv", header_n), ("edges_merged.csv", HEADER_E),
                           ("README.md", readme_text)):
            with open(os.path.join(d, name), "w", encoding="utf-8") as f:
                f.write(text)
        r = subprocess.run([sys.executable, SCRIPT], cwd=d, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        with open(os.path.join(d, "README.md"), encoding="utf-8") as f:
            return f.read(), d

    def test_stats_are_stamped(self):
        text, _ = self.build_with_readme("紹介文。2020-01-01時点で999ノード・999エッジ・エポック999件。続き\n")
        self.assertIn("1ノード・0エッジ・エポック1件", text)
        self.assertNotIn("999ノード", text)

    def test_unchanged_counts_leave_readme_untouched(self):
        original = "紹介文。2020-01-01時点で1ノード・0エッジ・エポック1件。続き\n"
        text, _ = self.build_with_readme(original)
        self.assertEqual(text, original)

    def test_no_pattern_is_noop(self):
        original = "件数の書いていない README\n"
        text, _ = self.build_with_readme(original)
        self.assertEqual(text, original)

class PublishSourceTest(unittest.TestCase):
    def build_nodes(self, node_csv):
        with tempfile.TemporaryDirectory() as d:
            for name, text in (("nodes_merged.csv", node_csv), ("edges_merged.csv", HEADER_E)):
                with open(os.path.join(d, name), "w", encoding="utf-8") as f:
                    f.write(text)
            r = subprocess.run([sys.executable, SCRIPT], cwd=d, capture_output=True, text=True)
            out = None
            if r.returncode == 0:
                with open(os.path.join(d, "data.json"), encoding="utf-8") as f:
                    out = json.load(f)
            return r, out

    def test_w_only_source_is_not_published(self):
        r, out = self.build_nodes(HEADER_N)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIsNone(out["nodes"][0]["source"])

    def test_non_w_fragment_survives(self):
        csv_text = "id,名前,分野,一言,発見年,年確度,出所W番号\nA,a,x,d,1,確定,W-1;2026-12-17補遺\n"
        r, out = self.build_nodes(csv_text)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(out["nodes"][0]["source"], "2026-12-17補遺")

    def test_w_number_in_prose_fails_the_build(self):
        csv_text = "id,名前,分野,一言,発見年,年確度,出所W番号\nA,a,x,説明（W-123を統合）,1,確定,W-1\n"
        r, _ = self.build_nodes(csv_text)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("W 番号", r.stderr)

NH = "id,名前,分野,一言,発見年,年確度,出所W番号\n"

def build_graph(node_rows, edge_rows):
    """node_rows: 'id,名前,分野,一言,発見年,年確度,W' の行、edge_rows: '始点,終点,種別,根拠,W,関係発見年,年確度' の行"""
    with tempfile.TemporaryDirectory() as d:
        for name, text in (("nodes_merged.csv", NH + "".join(r + "\n" for r in node_rows)),
                           ("edges_merged.csv", HEADER_E + "".join(r + "\n" for r in edge_rows))):
            with open(os.path.join(d, name), "w", encoding="utf-8") as f:
                f.write(text)
        return subprocess.run([sys.executable, SCRIPT], cwd=d, capture_output=True, text=True)

def node(i, year="1000"):
    return f"{i},{i},x,d,{year},確定,W-1"

def edge(s, t, kind="影響", year="1000"):
    return f"{s},{t},{kind},b,W-1,{year},確定"

class GraphValidationTest(unittest.TestCase):
    def test_duplicate_node_id_fails(self):
        r = build_graph([node("A"), node("A"), node("B")], [edge("A", "B")])
        self.assertEqual(r.returncode, 1)
        self.assertIn("ノードID重複", r.stderr)
        self.assertIn("'A'", r.stderr)

    def test_missing_endpoint_is_dedicated_message_not_keyerror(self):
        r = build_graph([node("A")], [edge("A", "GHOST")])
        self.assertEqual(r.returncode, 1)
        self.assertIn("端点が存在しない", r.stderr)
        self.assertIn("GHOST", r.stderr)
        self.assertNotIn("KeyError", r.stderr)
        self.assertNotIn("Traceback", r.stderr)

    def test_missing_start_endpoint_fails(self):
        r = build_graph([node("A")], [edge("GHOST", "A")])
        self.assertEqual(r.returncode, 1)
        self.assertIn("始点 'GHOST'", r.stderr)

    def test_self_loop_fails(self):
        r = build_graph([node("A"), node("B")], [edge("A", "A"), edge("A", "B")])
        self.assertEqual(r.returncode, 1)
        self.assertIn("自己ループ", r.stderr)
        self.assertIn("A -[影響]-> A", r.stderr)

    def test_duplicate_edge_fails(self):
        r = build_graph([node("A"), node("B")], [edge("A", "B"), edge("A", "B", year="1001")])
        self.assertEqual(r.returncode, 1)
        self.assertIn("重複エッジ", r.stderr)
        self.assertIn("A -[影響]-> B", r.stderr)

    def test_same_pair_different_type_or_direction_is_ok(self):
        r = build_graph([node("A"), node("B")],
                        [edge("A", "B"), edge("A", "B", "批判"), edge("B", "A")])
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertNotIn("警告", r.stderr)

    def test_isolated_node_warns_but_builds(self):
        r = build_graph([node("A"), node("B"), node("LONE")], [edge("A", "B")])
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("完全孤立ノード: LONE", r.stderr)
        self.assertNotIn("警告: 完全孤立ノード: A", r.stderr)

    def test_temporal_contradiction_warns_but_builds(self):
        r = build_graph([node("A", "1900"), node("B", "1950")], [edge("A", "B", year="1899")])
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("時間矛盾", r.stderr)
        self.assertIn("A -[影響]-> B", r.stderr)

    def test_temporal_uses_min_not_max(self):
        # 関係年が古い方と新しい方の間なら矛盾ではない（max 定義だと誤検出になる）
        r = build_graph([node("A", "1900"), node("B", "1950")], [edge("A", "B", year="1920")])
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertNotIn("時間矛盾", r.stderr)

    def test_temporal_skips_missing_years(self):
        r = build_graph([node("A", ""), node("B", "1950")],
                        [edge("A", "B", year="1800"), edge("B", "A", "批判", year="")])
        self.assertEqual(r.returncode, 0, r.stderr)
        # A に年が無いので B(1950) のみが基準 → 1800 は矛盾。年なしエッジは対象外。
        self.assertEqual(r.stderr.count("時間矛盾"), 1)
        r = build_graph([node("A", ""), node("B", "")], [edge("A", "B", year="1800")])
        self.assertNotIn("時間矛盾", r.stderr)

    def test_clean_graph_has_no_messages(self):
        r = build_graph([node("A"), node("B")], [edge("A", "B")])
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertNotIn("警告", r.stderr)
        self.assertNotIn("整合性エラー", r.stderr)

class MaterialTest(unittest.TestCase):
    def test_known_material_is_passed_through(self):
        r, out = build({"material": "stone"})
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(out["palette"], {"material": "stone"})

    def test_invalid_materials(self):
        for bad in ("wood", "", None, 1):
            r, _ = build({"material": bad})
            self.assertNotEqual(r.returncode, 0, bad)
            self.assertIn("ValueError", r.stderr)

    def test_names_match_engine_presets(self):
        import re
        root = os.path.dirname(SCRIPT)
        with open(os.path.join(root, "node_material.js"), encoding="utf-8") as f:
            js = re.findall(r"^  (\w+): preset\(", f.read(), re.M)
        with open(SCRIPT, encoding="utf-8") as f:
            py = re.search(r"MATERIAL_NAMES = \((.*?)\)", f.read()).group(1)
        self.assertEqual(re.findall(r'"(\w+)"', py), js)

if __name__ == "__main__":
    unittest.main()
