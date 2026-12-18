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

if __name__ == "__main__":
    unittest.main()
