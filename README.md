# map-engine

関連地図シリーズ（数と法則／様式と人／音楽／思想と哲学／言語学／デザイン）共通の描画・再生エンジン。
各地図リポジトリが `engine/` に submodule として取り込み、地図ごとの差分は
各リポジトリの `config.js`（色・線種・文案・ラベル・再生歩幅）と
`map_config.json`（分野→グループ対応）に寄せる。

- app.js / guide.js / epoch.js: 描画と年代再生・ガイド再生
- i18n.js / lang.js: 言語切替の仕組み（文案は config.js）
- map_style.js: 色・線種の受け渡し（実体は config.js）
- stories_lib.js: ストーリー検証（各地図の stories.js はデータのみ）
- build_data.py: CSV → data.json 生成（CWD の map_config.json を読む。各地図側の palette.json を検証し、分野色・線種色・材質名を data.json の palette として埋め込む）。データ整合性も検証し、ノードIDの重複・エッジ端点の欠落・自己ループ・重複エッジはビルドを止め、完全孤立ノードと時間矛盾（関係年が両端の年の早い方より前）は警告する
- cross_map.js / common_nodes.js: 地図間リンク（手書き）と、共通ノードの機械判定
- tools/list_common_nodes.mjs: 地図の data.json どうしの共通ノード一覧
- tools/validate_stories.mjs: 地図側 CI から stories.js と data.json の照合を行う検証ツール（実行時の検証と同じ関数で判定する）
- physics_freeze.js: 物理の収束凍結・オンデマンド描画の予約・動きを減らす設定の静止配置・辺バッファ更新・計測カウンタ（純関数）
- physics_sim.js: 力の計算と積分・局所密度に応じた適応斥力・初期配置のシード付き乱数（DOM / three.js 非依存）。オフラインの計測は `node tools/perf/adaptive_sim.mjs <地図ディレクトリ>...`
- edge_batch.js / edge_style.js: 辺を「種別 × 細線／太線」の LineSegments2 に束ね、辺ごとの不透明度を属性で持つ
- label_layout.js: ラベルの間引き（衝突判定・画面端への寄せ）とテクスチャの枠
- bloom.js: 導入演出「年代順の開花」の時刻表と状態（純関数）
- quality_auto.js: 描画品質の段階表と、フレーム時間による自動切り替え（純関数）
- epoch_pulse.js: エポック表示中の脈動の対象・倍率・上書き規則（純関数）
- edge_flow.js: 選択ノードに接する辺を流れる光点の対象・位置・描画継続（純関数）
- lineage.js: 系譜の道（選択ノードの系譜の抽出・段ごとの描き出しの時刻表。純関数）
- pair_compare.js: 二点の照合台（2ノードの直接の関係と根拠文の表示内容・タップの扱い。純関数）
- year_rank.js: 年の順位（ノード単位のパーセンタイル）の正規化（純関数。年代の明暗と #8 で共有）
- era_shade.js: 年代の明度勾配（純関数）
- year_hist.js: 年代ヒストグラムのビン分け・表示条件（純関数）
- poster.js: ポスター書き出しの凡例・倍率・レイアウト・描画（DOM / three 非依存）
- sheet_offset.js: スマホの詳細ボトムシートの段階と、選択球をシートの上に保つ表示オフセット（純関数）
- background_texture.js: 背景の静止した質感の設定検証・容量上限・画像の読み込み検査（URL 構築の失敗も reject）
- ui_css.js: 地図側 UI CSS（UI_CSS）の設定検証と、style.css の後に1回読み込む処理
- node_shape.js: ノード種別ごとの形の定義・割り当て・凡例の行・球の当たり判定（純関数）
- theme.js / style.css: UI の基調色。label_opacity.js: ラベルの不透明度

## AIエージェントへ

このエンジンで新しい地図を作る手順は [AGENTS.md](AGENTS.md) にまとめました。地図1枚の構成、データ（CSV）の形式、config.js の必須項目、ビルドと検証の手順、実地で踏んだハマりどころまで書いてあります。テーマと線引き（何を載せて何を載せないか）を決めれば、AIエージェントがそのまま地図を作れます。

## 使っているリポジトリ

| 地図 | リポジトリ | 公開ページ | 規模（2026-12-21時点） |
|---|---|---|---|
| 数と法則の関連地図 | [number-law-map](https://github.com/ypsilonmeister/number-law-map) | https://ypsilonmeister.github.io/number-law-map/ | 366ノード・520エッジ |
| 様式と人の関連地図 | [art-architecture-map](https://github.com/ypsilonmeister/art-architecture-map) | https://ypsilonmeister.github.io/art-architecture-map/ | 576ノード・710エッジ |
| 音楽の関連地図 | [music-map](https://github.com/ypsilonmeister/music-map) | https://ypsilonmeister.github.io/music-map/ | 397ノード・572エッジ |
| 思想と哲学の関連地図 | [philosophy-map](https://github.com/ypsilonmeister/philosophy-map) | https://ypsilonmeister.github.io/philosophy-map/ | 347ノード・487エッジ |
| 言語学の関連地図 | [linguistics-map](https://github.com/ypsilonmeister/linguistics-map) | https://ypsilonmeister.github.io/linguistics-map/ | 176ノード・207エッジ |
| デザインと人の関連地図 | [design-map](https://github.com/ypsilonmeister/design-map) | https://ypsilonmeister.github.io/design-map/ | 172ノード・210エッジ |

7枚目「AIの関連地図」（モデルと論文の系譜）を準備中です。

このリポジトリの `meta-map` ブランチには、7枚の地図をつなぐ「地図の地図」のサイト一式が置かれ、GitHub Pages で https://ypsilonmeister.github.io/map-engine/ として公開されています（エンジン本体は main が正本で、meta-map 側の `engine/` はそのコピーです）。

各地図の CI は checkout（submodules: true）のうえで `python3 engine/build_data.py` を実行し、再生成した data.json がコミット済みのものと一致することを検査します。あわせて `node engine/tools/validate_stories.mjs` で stories.js と data.json の照合も検査します。

## 地図ごとの導入設定

各地図の `config.js` から次の定数を任意で export できます。

- `START_STORY` は導入とガイドの両ボタンから開くストーリーの ID です。省略時や未登録の ID を指定したときは、検証済みの `STORIES` の先頭を使います。
- `INTRO_HIGHLIGHT_NODE` は導入で強調するノードの ID です。省略時は開始ストーリーの先頭ノードを使い、`null` で強調を無効にします。ストーリーの検証に失敗した場合はガイドを無効にし、明示指定した実在ノードだけを強調します。

ノード CSV の任意列 `link`（一次資料の URL）は data.json へそのまま通り、詳細パネルに「一次資料を読む」リンクとして表示されます。列が無い地図では表示されません。文言はエンジン側の既定文字列を持ち、地図側 `config.js` の STRINGS で上書きできます。

## テーマと線幅

各地図の `palette.json` に任意の `theme` を書くと、`build_data.py` が検証して `data.json` に埋め込み、背景・霧・星・UI の基調色が変わります。`theme` が無い地図は従来の見た目のままです。

```json
"theme": { "background": "#14100c", "accent": "#e07840", "accent2": "#e9c46a", "stars": null }
```

`background` と `accent` は必須、`accent2` と `stars` は任意です（`stars: null` で星空を消します）。本文色 `#e8eaf2` と背景のコントラストが 7:1 未満、アクセントと背景が 3:1 未満ならビルドが失敗します。

`config.js` に `export const EDGE_WIDTH = { base: 1.5, emphasis: 3 }`（CSS px）を置くと辺の太さを変えられます。`EDGE_STYLES[種別].width` はその種別の細線幅を上書きします。

通常表示の線の不透明度は、`EDGE_STYLES[種別].opacity` に一律の倍率を掛けた値です。`config.js` に `export const EDGE_NORMAL_ALPHA_SCALE = 0.6`（既定 0.6、0〜1）を置くと倍率を変えられます。選択時の強調線とガイド表示の線には掛かりません。

ノードの球と脇役の点は、分野色の色相と彩度を保ったまま、古いほど暗く新しいほど明るくします（OKLCH の明度のみ。年のないノードは分野色のまま、グロー・凡例・辺は変わりません）。最古の色も背景とのコントラスト比 3:1 を保ちます。`config.js` に `export const ERA_SHADE = false` を置くと無効に、`{ dark: 0.18, light: 0.04 }`（既定）で下げ幅と上げ幅の上限を変えられます。色域の都合で、幅は分野ごとに異なります。

辺の描画は three の `LineMaterial` のシェーダを書き換えるため、各地図の importmap の `three@0.160.0` 固定が前提です。版を上げて目印が消えた場合は読み込み時に例外になります。

## 材質プリセット

各地図の `palette.json` に `material` を書くと、ノードの球とハブのハローの材質が変わります。分野色そのものは変わりません。指定しない地図は従来の見た目のままです。

```json
{ "material": "stone", "groups": { "絵画": "#d94f70" } }
```

| 名前 | 見た目 |
| --- | --- |
| `standard` | 従来の見た目（指定なしと同じ） |
| `crystal` | 面の立った光沢（結晶） |
| `stone` | つや消しの石材。ハローは控えめ |
| `brass` | 金属感のある広めの照り（真鍮） |
| `halo` | ハブの周りに同心の輪（共鳴ハロー） |

指定は地図全体に1つです。`build_data.py` は未知の名前を見つけると止まります（`data.json` を直接書き換えて未知の名前になった場合、画面は警告を出して `standard` で描きます）。反映には `data.json` の作り直しと、`engine/` submodule の更新が必要です。

プリセットの値は `node_material.js` にあります。追加・変更するときは `build_data.py` の `MATERIAL_NAMES` も揃え、`node --test tests/node_material.test.mjs` と `node tools/perf/materials.mjs color` で分野色の色差を確かめてください。

## ノードの形

ノードの種別ごとに形を変えられます。エンジンは形の描き方だけを持ち、割り当ては地図の `config.js` が決めます。宣言が無い地図はすべて球です。

```js
// 種別名 → 形と凡例の表示名
export const TYPE_SHAPES = {
  '人物': { shape: 'sphere', ja: '人物', en: 'Person' },
  '著作': { shape: 'plate', ja: '著作', en: 'Work' },
  '概念': { shape: 'octahedron', ja: '概念', en: 'Concept' },
  '学派': { shape: 'ring', ja: '学派', en: 'School' },
};
// ノードの種別を返す。データに種別の列は無いので、どこから読むかも地図が決める（例は名前末尾の（…））
export const NODE_TYPE_OF = n => /（([^（）]*)）$/.exec(n.name)?.[1] ?? null;
```

- 形の名前は `sphere`（球）・`plate`（板）・`octahedron`（八面体）・`ring`（リング）です。
- `TYPE_SHAPES` に無い種別、種別の無いノード、未知の形の名前は球になります（宣言の誤りはコンソールに警告します）。
- 凡例には、データにある種別と形の対応が出ます。球に落ちるノードがあれば「その他」の行が付きます。見出しと「その他」は地図側 STRINGS の `legendShapes` / `legendShapeOther` で上書きできます。
- 形は種別だけから決めてください（年や分野で変えない）。大きさ・色の規則、ラベル位置は球と同じで、選択・タップの当たり判定はどの形も球で行います。
- 板とリングは、真横から見て線にならないよう、少し傾けた向きでカメラに向けます。

## 背景の質感

背景に、テーマに合わせた微細なグリッド・粒子を静止で重ねます。エンジンは読み込み・描画・ON/OFF だけを持ち、絵柄は各地図の画像とその設定が決めます。`config.js` に次を置くと有効になり、置かない地図は従来の見た目のままです。

```js
export const BACKGROUND_TEXTURE = { src: 'bg_texture.png', opacity: 0.05, tile: 256 };
```

- `src` はページからの相対 URL の PNG（透過可）。1枚・512KB 以下・GPU 容量（幅×高さ×4バイト）4MB 以下。超えると警告を出して質感なしで動きます。
- `opacity` は 0 より大きく 0.06 以下（超えた値は 0.06 に丸めます）。
- `tile`（任意、既定 256）は画像1枚の画面上の一辺（CSS px、64〜1024）。画面の大きさが変わっても見かけの大きさは同じです。
- キャンバスの奥の DOM 層（CSS の繰り返し背景）に1枚置きます。WebGL では描かないので、フレームごとの全画面描画は増えません。質感のある地図ではキャンバスが透明になり、背景色は `#stage` が持ちます。時間変化はありません。
- 地図の URL に `?bgTexture=off` を付けると無効にできます（計測用）。`?engineDebug` では `window.__mapEngineDebug.bgTexture()` で読み込み状態・寸法・GPU 容量を確認できます。
- `tools/perf/bg_texture.mjs` が、OFF/ON のフレーム時間 p95 の比・ラベルのコントラスト比・容量を測ります（合成地図 `tools/perf/fixture`、画像は `gen_bg_texture.py`）。

## 地図ごとの UI スタイル上書き

ボタンの色・パネル・枠・文字色など UI（DOM/CSS 側）の見た目は、地図側の CSS ファイル1枚で上書きできます。`config.js` に次を置くと有効になり、置かない地図は従来の見た目のままです。

```js
export const UI_CSS = 'ui.css';
```

- `UI_CSS` はページからの相対 URL の文字列。文字列でない・空は警告を出して無視します。ファイルが読めなくても警告だけで地図は動きます。
- エンジンは `<link rel="stylesheet">` を `<head>` の末尾（`engine/style.css` の後）に1つ足すだけです。同じ詳細度なら地図側が勝ちます。起動時に1回だけで、毎フレームの処理はありません。
- `style.css` の CSS 変数（`--accent` など）を `:root { ... }` で再定義すると、ボタンの色などがまとめて変わります。変数の名前と意味は変えません。
- `palette.json` に `theme` がある地図では、基調色の変数がエンジンによって `<html>` の style 属性に書かれるため、地図側 CSS の `:root` 再定義では上書きできません（色は `theme` で決めてください）。それ以外の変数・ルールは上書きできます。
- 地図の URL に `?uiCss=off` を付けると無効にできます（見比べ用）。

## エポックの自動送り

年代再生で出るエポックは `clamp(1.5 + 文字数 / 読み速度, 5, 24)` 秒で次へ進みます（読み速度は ja 7字/秒・en 15字/秒、文字数は表示中の本文）。残り時間はカード下端の帯で示します。カードへのマウスオーバー、別タブへの切り替え、本文のクリック・タップ、⏸ ボタンで止まります。「次へ」で手送りした後は、そのバッチの残りは手動になります。動きを減らす設定では、バッチの先頭が一時停止で始まります。到達の通知はエンジン内の `epochEvents`（`arrive` / `leave`）で、`?engineDebug` では `window.__mapEngineDebug.epochEvents` に直近20件が残ります。

表示中は、エポックのノードと直接つながる描画中のノード（次数の多い順に合計12まで）が周期2秒・明るさ+25%までで脈動し、それ以外のノードと辺は薄くなります。その間は選択・検索・ホバーの強調を使わず、閉じると元に戻ります。動きを減らす設定では脈動せず、減光とラベルの優先表示だけになります。`?engineDebug` では `window.__mapEngineDebug.epochPulse()` で対象と倍率を確認できます。

- epoch_auto.js: 滞在時間・カード状態・到達イベント（純関数）

## 線の証拠票

線をタップ／クリックすると、両端のノード（データの `s` → `t`）・関係の種別・根拠文（`basis`、英語表示は `basis_en`）・出所（公開データに残っている場合）を短い札で表示します。根拠文のない線は「根拠文がありません」と出し、表示中の言語の文だけが無い場合は別の文言にします。札は ×・Esc・何もない所のタップで消え、ノードの選択とは同時に出ません。

- 球の判定が常に先です。さらに球の縁から外側の帯（マウス 4px・タッチ 10px）では線を選びません。
- 線の当たりは中心から マウス 6px・ペン 8px・タッチ 12px で、複数あれば最も近い線です。
- 減光・非表示の線（通常表示の不透明度の 25% 未満）は選べません。ガイド中とエポック表示中は無効です。
- 文言は `edgeCard*`（地図側 STRINGS で上書き可）。地図側の変更は不要です。

`?engineDebug` では `window.__mapEngineDebug.selectedEdge()` で選択中の線を確認できます。実画面の確認は `tools/perf/edge_card.mjs` です。
- edge_pick.js / edge_card.js: 線の当たり判定と札の中身（純関数）／札の DOM

## 光点フロー

ノードを選択している間だけ、そのノードに接する表示中の辺の上を光の粒が流れます。向きはデータの `s`（始点＝根拠）から `t`（終点＝帰結）で、選択ノードがどちら側でも変わりません。辺は最大 24 本（超える場合は相手ノードの次数が多い順）、粒は 1 本あたり 1〜4 個です。辺の色と太さは変わりません。

未選択・ガイド中・エポック表示中と、動きを減らす設定では出ません。流れている間は描画を続け、消えるとオンデマンド描画に戻ります。地図の URL に `?edgeFlow=off` を付けると無効にできます（計測用）。`?engineDebug` では `window.__mapEngineDebug` の `edgeFlow()`（描画バッファの粒）、`select(id)`、`clearSelection()` を使えます。

## 二点の照合台

2つのノードの直接の関係（辺の有無・種別・向き・根拠文）だけを詳細パネルに並べます（#23）。

- 操作: ノードを選ぶ → 詳細の「二点を照合」 → 次にタップした球が相手。通常の1タップ選択は変わりません。
- 相手待ちの間は、空白や起点の球をタップしても何も起きません。やめるには「照合をやめる」か Esc（起点の詳細へ戻る）、× （選択ごと閉じる）。
- 結果表示中のタップは通常の操作（球なら選択、空白なら解除）です。
- 辺がなければ「直接の関係なし」と表示します。共通の隣接ノードは、あるときだけ名前を畳んで出します。
- 判定はデータ全体が対象で、年代スライダー・種別フィルターの影響を受けません。
- 文言は `compare*`（地図側 STRINGS で上書き可）。ブラウザでの確認は `tools/perf/pair_compare.mjs`。

## 系譜の道

ノードを選ぶと詳細パネルに「系譜をたどる」ボタンが出ます。押すと、地図側が系譜として列挙した種類の辺だけをたどり、上流（`t → s`）と下流（`s → t`）を別々の BFS で各 6 段まで、ノードは最大 80 個（近い段 → 次数が多い順 → id 順）を、段ごとに順に光らせます（最長 2.42 秒）。それ以外のノードは不透明度 0.15、辺は薄い細線に沈みます。途中で向きが変わる経路や、列挙していない種類の辺はたどりません。今描いている辺（時間スライダー・種類フィルタの結果）だけが対象です。

```js
// config.js（任意）
export const LINEAGE_TYPES = ['系譜', '師弟'];
```

- 宣言が無ければ機能は無効でボタンも出ません（既定値は持ちません）。文字列の配列でない・空は警告して無効、`EDGE_STYLES` に無い種類名は警告してその名前だけ除きます。
- 近傍ハイライト・光点フローとは同時に出さず、系譜の表示中は止まります。ボタンをもう一度押すか Esc、選択の解除、ガイド・エポック・年代ヒストグラムの開始で解除し、通常表示へ即座に戻ります（復帰のアニメーションはしません）。動きを減らす設定では最初から描ききった状態で出ます。
- ボタンの文言は `lineageBtn`（地図側 STRINGS で上書き可）。`?lineage=off` で無効にできます（見比べ用）。`?engineDebug` では `lineage()` / `setLineage(on)` を使えます。

## 断絶の淵

途絶えた技法・系譜にあたる辺を、かすれて消える線にします。どの辺が断絶かは機械判定せず、地図側で1本ずつ宣言します。

```js
// config.js（任意）
export const BROKEN_EDGES = [
  { s: '始点id', t: '終点id', type: '種別' },
];
```

- 始点・終点・種別の完全一致（向きも区別）です。データに無い辺・不正な項目は警告して無視します。宣言の無い地図は変わりません。
- 始点側からちぎれながら薄れて中ほどで消え、終点の手前でかすかに戻ります。色と太さは種別のままで、種別の破線指定は使いません。ガイドで主役になったときも同じです。
- 動きを減らす設定では、中ほどに向かって短くなる静的な破線になります。
- 変えるのは線だけで、ノードと配置は変えません。`?broken=off` で無効にできます（見比べ用）。

## 年代ヒストグラム

地図の下端に、時代ごとの密度を示す帯を出します。横軸は年の順位で等分し、棒の高さはその区間の年幅あたりの件数です。帯をタップ／ドラッグすると、その区間のノードを強調してカメラがその重心へ 0.4 秒で移動します。帯で強調している間は、検索の薄暗さより帯の強調を優先します。年スライダーで隠れているノードを含む区間では、スライダーを最新に戻します。キーボードでは帯にフォーカスして ←→・Home・End で移動、Esc で強調を解除します。

強調は、ノードの選択・地図の空クリック・「全体へ戻る」・ガイド開始・再生開始でも解除します。帯は、導入表示中・年代再生中・エポック表示中・ガイド中は隠れます。

`config.js` に `export const YEAR_HISTOGRAM = false` を置くと地図ごとに無効になります。URL の `?yearHist=off` でも無効にできます（計測用）。`?engineDebug` では `window.__mapEngineDebug` の `yearHist()`（帯・ビン・直近の移動の記録）と `jumpToBin(k)` を使えます。寸法・当たり判定・移動時間・性能の確認は `node tools/perf/histogram.mjs` です。

## 導入演出（年代順の開花）

初回表示では、配置が凍結して最初のカメラ fit が終わるまでノードを隠し（辺は表示）、その後 2.5 秒で古い年代から点灯します。年のないノードは最後です。タップ・キー入力・ホイールで即座に全表示になります。一度待機を抜けると localStorage の `<地図>:bloom-seen` に印が付き、以後は省略します。動きを減らす設定でも省略します。起動から 77 秒で開始条件が揃わなければ全表示にします。やり直すには印を削除します。

## 描画品質の自動調整

連続して描画したフレームの間隔を見て、重い端末では品質段階を下げます。手動の設定 UI はありません。

| 段階 | 描画 DPR の上限 | 球の分割 | グロー |
|---|---|---|---|
| 0 high | 2 | 26×18 | あり |
| 1 medium | 1.5 | 16×12 | あり |
| 2 low | 1 | 12×8 | あり |
| 3 lowest | 1 | 12×8 | なし（0.4 秒でフェード） |

直近の窓（10 サンプル以上かつ 1 秒以上）の p95 が 25ms を超えたら 1 段下げ、18ms 未満が 8 秒続いたら 1 段上げます。切り替え間隔は 2 秒以上で、上げてすぐ下がると次の上げの待ちは倍（最大 64 秒）になります。最下段まで下げても p95 が（下げる途中の最大値と比べて）10% 以上改善しなければ（CPU 律速や 30fps 固定の端末）段階 0 に戻し、60 秒、120 秒の間隔をおいて再試行します。3 回効かなければ、そのページ表示中は下げません。静止中は描画しないので段階は変わりません。

演出を段階に結びつけるときは、`quality_auto.js` の `QUALITY_TIERS` に列を足し、`app.js` の `applyQuality` で `quality.settings` の値を反映します。実効設定が同じになる段階は自動で畳まれます。

## ポスター書き出し

地図の左上の「PNG保存」で、いまの視点の地図をタイトル・地図名・年代範囲・凡例入りの PNG にして保存します。選択や年代位置など、描画中の状態がそのまま写ります。画面の表示は変わりません。地図側の設定や `index.html` の変更は要りません。

- タイトルは STRINGS の `siteTitle`、地図名は `docTitle`。年代範囲はデータの最古の年から年代スライダーの現在位置までです。凡例は画面の凡例と同じ内容です。
- 倍率は、地図部分の長辺が 2400px になる値を 2〜4 倍に収めたものです。画像全体が 1600 万画素、地図の一辺が 4096px（GPU の上限がそれより小さければその値）を超える場合は下げます。
- 文言（`posterBtn` / `posterBtnAria` / `posterMapName` / `posterYearRange` / `posterError`）はエンジン側の既定を持ち、地図側 `config.js` の STRINGS で上書きできます。
- 詳細パネル・ガイドの本文・エポックのカードは画像に入りません（ガイド中の辺の種別の札は入ります）。
## 地図間ワープ（共通ノード）

地図の `config.js` に `export const CROSS_MAP_PEERS = ['<相手地図の slug>', ...]` を置くと、相手地図にも同じノードがある場合に、詳細カードへ「○○で見る →」のリンクを出します。飛び先は `#node=<ID>` で、そのノードが選択された状態で開きます。表示名は `CROSS_MAP_NAMES`（未登録なら slug）です。宣言しない地図と、共通ノードのないノードの表示は変わりません。

- 相手の公開 `data.json` は、最初にノードを選んだときに読みます。読めなかった地図のリンクは出さず、次の選択で取り直します。
- 判定は `common_nodes.js` です。キーは `wiki` 列（日本語版 Wikipedia の記事名か記事URL）で、同じ記事名のノードのうち同じIDのもの、同じIDが無ければ両地図で1つずつのときだけ結びます。`wiki` が空のノードは対象外です。
- 手書きの `CROSS_MAP_LINKS` がある相手地図については、手書きだけを出します。
- 判定結果の一覧: `node tools/list_common_nodes.mjs <slug>=<data.json> <slug>=<data.json> ...`

## 開発時の確認

- エンジン直下で `node --test tests/*.test.mjs` と `python3 -m unittest discover -s tests`、各地図のルートで `node engine/tests/og_check.mjs <リポジトリ名>` を実行します。
- 地図の URL に `?engineDebug` を付けたときだけ、`window.__mapEngineDebug` の `nodeScreenPos(id)`（ビューポート内の CSS px）、`nodeWorldPos(id)`、`dragState()` で座標とドラッグ状態、`stats()` でカメラ状態・収まり・描画回数・ラベルの枚数と矩形を読み取れます。`setQualityTier(n)` は品質段階を固定し、`spin(radPerSec)` はカメラを注視点の周りに回し続けます。
- 地図の URL に `?quality=off`（段階 0 固定）または `?quality=0`〜`3` を付けると、自動調整を止めて比較できます（計測用）。
- 地図の URL に `?perf=1` を付けたときだけ、`window.__mapPerf.snapshot()` で物理・同期・描画・バッファ更新の累積回数を読み取れます。手順と比較元用パッチは `tools/perf/` にあります。
