# map-engine

関連地図シリーズ（数と法則／様式と人／音楽）共通の描画・再生エンジン。
各地図リポジトリが `engine/` に submodule として取り込み、地図ごとの差分は
各リポジトリの `config.js`（色・線種・文案・ラベル・再生歩幅）と
`map_config.json`（分野→グループ対応）に寄せる。

- app.js / guide.js / epoch.js: 描画と年代再生・ガイド再生
- i18n.js / lang.js: 言語切替の仕組み（文案は config.js）
- map_style.js: 色・線種の受け渡し（実体は config.js）
- stories_lib.js: ストーリー検証（各地図の stories.js はデータのみ）
- build_data.py: CSV → data.json 生成（CWD の map_config.json を読む）
- style.css / label_opacity.js
