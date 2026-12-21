# 地図の地図（meta-map ブランチ）

このブランチは map-engine リポジトリの `meta-map` ブランチで、関連地図シリーズ
7枚（数と法則／様式と人／音楽／思想と哲学／言語学／デザイン／AI）をつなぐ
「地図の地図」のサイト一式です。GitHub Pages の配信元になっています。

公開URL: https://ypsilonmeister.github.io/map-engine/

- ノードは「地図」7件と、複数の地図に同じIDで登場する共有ノード（錨）12件。
- 地図ノードの link はその地図へ、錨ノードの link は代表地図の `#node=` ディープリンクへ。
- `engine/` は main ブランチのエンジンのコピーです。エンジン更新時は
  `./sync-engine.sh <mainのチェックアウト>` で同期し、data.json の再生成と
  ストーリー照合まで行います。
- データ（nodes_merged.csv / edges_merged.csv）の規模の数字は 2026-12-21 時点の
  各地図の公開 data.json 実測です。
