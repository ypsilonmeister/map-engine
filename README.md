# map-engine

関連地図シリーズ（数と法則／様式と人／音楽／思想と哲学）共通の描画・再生エンジン。
各地図リポジトリが `engine/` に submodule として取り込み、地図ごとの差分は
各リポジトリの `config.js`（色・線種・文案・ラベル・再生歩幅）と
`map_config.json`（分野→グループ対応）に寄せる。

- app.js / guide.js / epoch.js: 描画と年代再生・ガイド再生
- i18n.js / lang.js: 言語切替の仕組み（文案は config.js）
- map_style.js: 色・線種の受け渡し（実体は config.js）
- stories_lib.js: ストーリー検証（各地図の stories.js はデータのみ）
- build_data.py: CSV → data.json 生成（CWD の map_config.json を読む。各地図側の palette.json を検証し、分野色・線種色を data.json の palette として埋め込む）
- physics_freeze.js: 物理の収束凍結・オンデマンド描画の予約・動きを減らす設定の静止配置・辺バッファ更新・計測カウンタ（純関数）
- style.css / label_opacity.js

## 使っているリポジトリ

| 地図 | リポジトリ | 公開ページ | 規模（2026-12-16時点） |
|---|---|---|---|
| 数と法則の関連地図 | [number-law-map](https://github.com/ypsilonmeister/number-law-map) | https://ypsilonmeister.github.io/number-law-map/ | 327ノード・459エッジ |
| 様式と人の関連地図 | [art-architecture-map](https://github.com/ypsilonmeister/art-architecture-map) | https://ypsilonmeister.github.io/art-architecture-map/ | 423ノード・504エッジ |
| 音楽の関連地図 | [music-map](https://github.com/ypsilonmeister/music-map) | https://ypsilonmeister.github.io/music-map/ | 221ノード・290エッジ |
| 思想と哲学の関連地図 | [philosophy-map](https://github.com/ypsilonmeister/philosophy-map) | https://ypsilonmeister.github.io/philosophy-map/ | 191ノード・252エッジ |

各地図の CI は checkout（submodules: true）のうえで `python3 engine/build_data.py` を実行し、再生成した data.json がコミット済みのものと一致することを検査します。

## 地図ごとの導入設定

各地図の `config.js` から次の定数を任意で export できます。

- `START_STORY` は導入とガイドの両ボタンから開くストーリーの ID です。省略時や未登録の ID を指定したときは、検証済みの `STORIES` の先頭を使います。
- `INTRO_HIGHLIGHT_NODE` は導入で強調するノードの ID です。省略時は開始ストーリーの先頭ノードを使い、`null` で強調を無効にします。ストーリーの検証に失敗した場合はガイドを無効にし、明示指定した実在ノードだけを強調します。

## 開発時の確認

- エンジン直下で `node --test tests/*.test.mjs`、各地図のルートで `node engine/tests/og_check.mjs <リポジトリ名>` を実行します。
- 地図の URL に `?engineDebug` を付けたときだけ、`window.__mapEngineDebug` の `nodeScreenPos(id)`（ビューポート内の CSS px）、`nodeWorldPos(id)`、`dragState()` で座標とドラッグ状態を読み取れます。
- 地図の URL に `?perf=1` を付けたときだけ、`window.__mapPerf.snapshot()` で物理・同期・描画・バッファ更新の累積回数を読み取れます。手順と比較元用パッチは `tools/perf/` にあります。
