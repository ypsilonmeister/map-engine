# 地図間リンクの検査 設計メモ（#59 対象3）

`CROSS_MAP_LINKS = { <自ノードID>: { map, node } }` が指す先の実在と、双方向性を build 時に確認する仕組みの設計。**本メモは設計のみで、実装は下記の別Issueに切る。**

## 原則

- リンクは双方向が原則。A地図の X → B地図の Y があるなら、B地図に Y → A地図の X があること。
- 相手地図のデータは取り込まない（data.json 統合は対象外）。公開済みの `data.json` を読むだけ。
- 地図が `CROSS_MAP_LINKS` を宣言していなければ、検査は何もせず成功する（既存5地図は影響なし）。

## どこで

- `tools/check_cross_map.py`（新規、標準ライブラリのみ）を、各地図 repo の build 手順（`build_data.py` の後）と CI から呼ぶ。エンジン repo にスクリプトを置き、地図側は呼ぶだけ。
- 入力: 自地図の `config.js`（`CROSS_MAP_LINKS` / `CROSS_MAP_NAMES`）、自地図の生成済み `data.json`、自地図の slug。
  - config.js は ES module なので、`node -e` で import して JSON で受けるか、`CROSS_MAP_LINKS` 部分を出力する小さな node スクリプト（`tools/dump_cross_map.mjs`）を経由する。

## 何と突き合わせるか

リンクの相手地図ごとに `https://ypsilonmeister.github.io/<map>/data.json` を1回だけ取得し、次の4項目を確認する。

| # | 検査 | 内容 |
|---|------|------|
| 1 | リンク先IDの実在 | `node` が相手 data.json の nodes[].id にある |
| 2 | 双方向性 | 相手の `config.js` の `CROSS_MAP_LINKS[node]` が自地図の slug と自ノードIDを指す |
| 3 | 自側ID・宣言の健全性 | キーが自 data.json に実在、`map` / `node` が空でない文字列、`CROSS_MAP_NAMES` に `map` の宣言がある（任意。名前未登録は**通知のみ**で、止めも警告もしない。slug 表示になる） |
| 4 | 同一ノード規約 | 錨ノードは両地図で同一ID（地図側の運用）。相互リンクだけでは ID 一致を保証できないため、**同一IDの照合は検査の対象外**（1・2 は各リンクの実在と逆リンクだけを見る） |

- 2 のため、相手の `config.js` も `https://ypsilonmeister.github.io/<map>/config.js` から取得して解釈する（data.json に CROSS_MAP_LINKS は載せない、という凍結事項のため）。取得できない場合は 2 を「確認不能」として扱う。

## 失敗時にどうするか

| 状況 | 扱い |
|------|------|
| 3 の違反（自側の宣言ミス） | **ビルドを止める**（自分で直せるため） |
| 1 リンク先IDが相手に無い（相手は取得できた） | **ビルドを止める** |
| 2 双方向でない（相手に逆リンクが無い） | **警告**（相手地図の公開が後追いになる運用を許す）。`--strict` 指定時はビルドを止める |
| 相手地図に接続できない・404・タイムアウト | **警告**してスキップ（相手の障害で自地図を出せなくしない）。リトライは1回、タイムアウト10秒 |
| 相手地図が未公開（design-map の立ち上げ前） | 上と同じ。警告のみ |

終了コード: 0 = 成功（警告のみを含む）、1 = ビルドを止める違反あり。出力は1行1件で `ERROR|WARN <自ID> -> <map>#<node>: 理由`。

## 別Issueに切る粒度

1. **検査スクリプト本体**: `tools/check_cross_map.py` と `dump_cross_map.mjs`。検査 1・3 と、取得失敗の扱い。受け入れ: 取得部分をスタブにした単体テスト（実在・不在・宣言ミス・接続不能）。
2. **双方向性の検査**: 検査 2 と `--strict`。相手 config.js の解釈を含む。
3. **各地図 repo への組み込み**: build 手順と CI への追加。`CROSS_MAP_LINKS` を宣言する地図（design-map と art-architecture-map）から始める。
