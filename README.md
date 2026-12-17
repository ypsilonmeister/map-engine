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
- edge_batch.js / edge_style.js: 辺を「種別 × 細線／太線」の LineSegments2 に束ね、辺ごとの不透明度を属性で持つ
- label_layout.js: ラベルの間引き（衝突判定・画面端への寄せ）とテクスチャの枠
- theme.js / style.css: UI の基調色。label_opacity.js: ラベルの不透明度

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

## テーマと線幅

各地図の `palette.json` に任意の `theme` を書くと、`build_data.py` が検証して `data.json` に埋め込み、背景・霧・星・UI の基調色が変わります。`theme` が無い地図は従来の見た目のままです。

```json
"theme": { "background": "#14100c", "accent": "#e07840", "accent2": "#e9c46a", "stars": null }
```

`background` と `accent` は必須、`accent2` と `stars` は任意です（`stars: null` で星空を消します）。本文色 `#e8eaf2` と背景のコントラストが 7:1 未満、アクセントと背景が 3:1 未満ならビルドが失敗します。

`config.js` に `export const EDGE_WIDTH = { base: 1.5, emphasis: 3 }`（CSS px）を置くと辺の太さを変えられます。`EDGE_STYLES[種別].width` はその種別の細線幅を上書きします。

通常表示の線の不透明度は、`EDGE_STYLES[種別].opacity` に一律の倍率を掛けた値です。`config.js` に `export const EDGE_NORMAL_ALPHA_SCALE = 0.6`（既定 0.6、0〜1）を置くと倍率を変えられます。選択時の強調線とガイド表示の線には掛かりません。

辺の描画は three の `LineMaterial` のシェーダを書き換えるため、各地図の importmap の `three@0.160.0` 固定が前提です。版を上げて目印が消えた場合は読み込み時に例外になります。

## エポックの自動送り

年代再生で出るエポックは `clamp(1.5 + 文字数 / 読み速度, 5, 24)` 秒で次へ進みます（読み速度は ja 7字/秒・en 15字/秒、文字数は表示中の本文）。残り時間はカード下端の帯で示します。カードへのマウスオーバー、別タブへの切り替え、本文のクリック・タップ、⏸ ボタンで止まります。「次へ」で手送りした後は、そのバッチの残りは手動になります。動きを減らす設定では、バッチの先頭が一時停止で始まります。到達の通知はエンジン内の `epochEvents`（`arrive` / `leave`）で、`?engineDebug` では `window.__mapEngineDebug.epochEvents` に直近20件が残ります。

- epoch_auto.js: 滞在時間・カード状態・到達イベント（純関数）

## 開発時の確認

- エンジン直下で `node --test tests/*.test.mjs` と `python3 -m unittest discover -s tests`、各地図のルートで `node engine/tests/og_check.mjs <リポジトリ名>` を実行します。
- 地図の URL に `?engineDebug` を付けたときだけ、`window.__mapEngineDebug` の `nodeScreenPos(id)`（ビューポート内の CSS px）、`nodeWorldPos(id)`、`dragState()` で座標とドラッグ状態、`stats()` でカメラ状態・収まり・描画回数・ラベルの枚数と矩形を読み取れます。
- 地図の URL に `?perf=1` を付けたときだけ、`window.__mapPerf.snapshot()` で物理・同期・描画・バッファ更新の累積回数を読み取れます。手順と比較元用パッチは `tools/perf/` にあります。
