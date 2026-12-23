# AIエージェントへの案内（map-engine）

このリポジトリは「関連地図」シリーズの共通エンジンです。地図は「エンジン1つ＋データ（CSV）＋設定（config.js）」でできていて、テーマを変えた地図を次々に作れます。このファイルは、新しい地図を作るAIエージェント（Muse など）のための手順書です。

人間の役割は、テーマと線引き（何を載せて、何を載せないか）を決めることです。それ以外の作業は、この手順で進められます。

## 実例（すべて公開中）

- 数と法則: https://ypsilonmeister.github.io/number-law-map/
- 様式と人: https://ypsilonmeister.github.io/art-architecture-map/
- 音楽: https://ypsilonmeister.github.io/music-map/
- 思想と哲学: https://ypsilonmeister.github.io/philosophy-map/
- 言語学: https://ypsilonmeister.github.io/linguistics-map/
- デザイン: https://ypsilonmeister.github.io/design-map/
- AI: https://ypsilonmeister.github.io/ai-map/
- 地図の地図（7枚をつなぐメタマップ）: https://ypsilonmeister.github.io/map-engine/ （このrepoの `meta-map` ブランチ）

## 地図1枚の構成

新しい地図は独立したrepoです。既存地図（例: linguistics-map）のファイル構成をコピーするのが速いです。

- `nodes_merged.csv` / `edges_merged.csv` — データ本体
- `config.js` — 種別・分野のラベル、色、文言（必須項目は後述）
- `stories.js` — ガイドのストーリー定義
- `index.html` — 既存地図のものを土台に、タイトルと og を差し替える（エンジンrepoに index.html は無い）
- `map_config.json` / `palette.json` — 配置モードと色（ノードの材質は `palette.json` の `material`。名前は README の「材質プリセット」）
- `og.png` — index.html の og:image が指す共有用画像
- `data.json` — build_data.py の生成物（コミットして配信する）
- `.github/workflows/ci.yml` — 既存地図のものをコピー（stories 照合を含む）
- `engine/` — このrepo（map-engine）への git submodule

## データの形式

nodes_merged.csv の列:
`id, 名前, 分野, 一言, 発見年, 年確度, 出所W番号, wiki, name_en, desc_en, epoch, nobel, wiki_en, epoch_en, nobel_en`、任意で `link`（一次資料のURL。詳細パネルにリンクとして出る）

edges_merged.csv の列:
`始点, 終点, 種別, 根拠, 出所W番号, 関係発見年, 年確度（エッジ）, basis_en`

- 全ノードに最低1本の辺を付けてください（完全孤立はビルド時の警告対象です）
- 「出所W番号」は作成時の台帳用で、公開データ（data.json）からはビルドが自動で除去します。読者向けの文章（一言・epoch・根拠など）に内部の管理番号を書くとビルドが止まります
- CSV は CRLF 改行です。編集時は改行コードを保持してください

## config.js で必須のもの

- `TYPE_LABELS` — 辺の種別のラベル。**CSVで使う種別をすべて含めること。1つでも欠けると描画が止まります**
- `GROUP_LABELS` / `GROUP_COLORS` — 分野のラベルと色。分野もすべて含めること
- `EDGE_STYLES` — 種別ごとの線の色・太さ・破線
- `STRINGS`（ja / en）— 画面文言。**index.html の data-i18n キーと過不足なく一致させること**（片方だけ変えると起動に失敗します）
- `CONF_LABELS` — 年確度のラベル（ja / en）。エンジンが名前で import するので、欠けると起動自体に失敗します
- `STORAGE_KEY` / `PLAY_STEP` / `EN_GUIDE_CHARS_PER_SEC` / `LINEAGE_TYPES`（「系譜をたどる」でたどる辺種別） / `BROKEN_EDGES`（かすれて消える線にする断絶の辺。`{ s, t, type }` の配列）/ `EDGE_DEFAULT` / `EDGE_DIMMED`
- 任意: `UI_CSS`（地図側CSSで見た目を上書き）、`BACKGROUND_TEXTURE`、`CROSS_MAP_LINKS` と `CROSS_MAP_NAMES`（他地図のノードへのリンク）、`CROSS_MAP_PEERS`（共通ノードを自動でリンクする相手地図の slug 配列）、`INTRO_HIGHLIGHT_NODE` / `START_STORY`

## ビルドと検証

- `python3 engine/build_data.py` で data.json を生成します。ID重複・辺の端点欠落・自己ループ・重複辺はここでビルドが止まります
- `node engine/tools/validate_stories.mjs` で stories.js とデータの照合をします（地図のCIにも入っています）
- 公開は GitHub Pages（repo の Settings で有効化）
- **公開確認は、配信ファイルの到達（HTTP 200）だけで済ませないでください。実描画（スクリーンショット）で球と線が見えることを確認してから「公開できた」と言ってください**

## ハマりどころ（実地で踏んだもの）

- `TYPE_LABELS` に辺種別が無い → `Unknown edge type` で描画が止まる
- index.html と STRINGS のキー不一致 → 起動失敗
- 地図固有の見た目の調整は `UI_CSS`（地図側CSS）でやる。エンジン側に地図固有の値を持ち込まない
- エンジンに日本語の文言を直書きすると、各地図の多言語テストで落ちる。文言は `*_STRINGS`（ja/en）に置く

## 線引きについて

何をノードにし、何を辺にするか（例: 「歴史的に確立した到達点だけ」「製品名だけのノードは作らない」）は、地図ごとのテーマと一緒に人間が決めます。データには出典（source）を残し、根拠の弱い関係は作らないでください。
