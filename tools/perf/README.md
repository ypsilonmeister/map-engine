# 静止時の処理回数の計測

物理の収束凍結とオンデマンド描画（Issue #3）の効果を、同じ手順で取り直すための道具。

## カウンタ

変更版の `app.js` は `?perf=1` を付けたときだけ計測を有効にし、`window.__mapPerf.snapshot()` で累積値を返す（付けなければ no-op）。

| 名前 | 数える箇所 |
| --- | --- |
| `frame` | rAF のフレーム処理 |
| `render` | `renderer.render` |
| `stepPhysics` | 物理のサブステップ |
| `syncPositions` | 座標同期（変更版は移動候補があるフレームだけ） |
| `edgePositionUpload` / `edgeDistanceUpload` | 通常の辺の position / lineDistance 属性に `needsUpdate` を立てた回数 |
| `guidePositionUpload` / `guideDistanceUpload` | ガイドの Line2 の同上 |
| `computeLineDistances` / `lineDistanceAlloc` | 距離属性の生成（変更版は辺の生成時のみ） |
| `physicsMs` | 積分した物理時間（ミリ秒） |
| `layoutMs` / `settleMs` | 動きを減らす設定の起動時に、変更版は静止配置、比較元は同期 1,200 ステップにかかった実時間（ミリ秒） |
| `dirty.*` | 変更版で描画した理由（座標同期・導入・カメラ補間・追従・OrbitControls・再描画要求・出現）の回数 |

`marks.firstRender` は初回描画、`marks.freeze` / `marks.wake` は凍結・再開の時刻（`performance.now()`）。
変更版の `snapshot()` には `physicsFrozen`、`scheduled`（rAF の予約があるか）、`autoRotate` も入る。

## 比較元への適用

比較元（`main` の `c982856`。各地図の engine は `7aa8a6b` で app.js は同一）には同じ名前のカウンタを足すパッチ `baseline-counters.patch` を当てる（`?perf` の有無にかかわらず有効）。

```sh
git -C <比較元の engine> apply tools/perf/baseline-counters.patch
```

## 手順

1. 地図リポジトリの検証用コピーを2つ作り、`engine/` をそれぞれ比較元（パッチ適用）と変更版に差し替える。
   例: `<root>/base/<map>/` と `<root>/new/<map>/`。
2. `<root>` で `python3 -m http.server 8000`。
3. 別ディレクトリで `npm i playwright` し、`measure_idle.mjs` を実行する。

```sh
MAP_BASE_URL=http://localhost:8000 node measure_idle.mjs new music-map 3
MAP_BASE_URL=http://localhost:8000 BASE_WAIT=60000 node measure_idle.mjs base music-map 3
MAP_BASE_URL=http://localhost:8000 node measure_idle.mjs new music-map 1 reduced
```

変更版は「凍結・予約なし・自動回転なし」になるまで待ち、その後10秒間の差分を出す。比較元は `BASE_WAIT` ミリ秒待ってから同じ10秒差分を出す。
ヘッドレス Chromium（SwiftShader）は数 fps しか出ず、物理時間は1フレーム 0.05 秒で頭打ちになる。そのため実時間の収束時刻は実機より長く出る。実機の目安は `physicsMs` で見る。

## 操作シナリオ

`interact.mjs` は変更版で、凍結後の各操作（カメラ・ホバー・検索・選択・種別・言語・ドラッグ・キャンセル・年代・再生・ガイド・動きを減らす設定の切替）が物理と描画を正しく再開し、再び静止するかを確かめる。結果は `OK`／`NG` の行と JSON で出る。`SECTIONS` で区間を選べる（`display,drag,time,play,guide,runtime,reduced,f4`）。

```sh
MAP_BASE_URL=http://localhost:8000 MAP_ROOT=<root> OUT_DIR=out node interact.mjs music-map
```

ヘッドレスでは主スレッドが詰まり、カメラ補間や `prefers-reduced-motion` の change イベントが実時間で遅れることがある。並列に動かすと待ち時間の判定が外れやすいので、地図は1つずつ流すのがよい。

## 光点フロー（`flow.mjs`）

`?edgeFlow=off` と既定（ON）を交互に開き、N000 を選択して一定回転させたときのフレーム時間 p95 の比（合格は ON/OFF ≤ 1.10）を 4 ビューポートで比べる。

```sh
PLAYWRIGHT=<playwright の index.mjs> node tools/perf/flow.mjs
```

入力は `fixture_flow/data.json`（500 ノード・600 辺・N000 の次数 30）で、本番最大の地図（492 ノード・580 辺）を上回る。生成手順は `fixture/gen_fixture.py` の冒頭。計測区間の前後で、ON は光点が出ていて 72 粒以上、OFF は 0 粒であることを確かめ、外れた回があれば失敗する。

粒数は辺長で決まる。`EDGE_FLOW` の `speed=14`・`spacing=10` では、この入力の 24 辺は上限の 96 粒には届かないため、下限を 72 粒にしている（粒数は配置の微差で数粒揺れる）。辺長の中央値は約 28 で、周期約 2 秒・粒 3 個。
