# Issue #18 フォーカス減光 — 修正報告（レビュー指摘 3・6 への対応）

- ブランチ: feat/issue-18-focus-dim（同ブランチへ追加 commit、fast-forward push・PR #56 が更新される）

## 修正内容
### 指摘3: 選択解除で即座に通常表示へ戻る
- 原因: 減光後の値（0.238×0.15=0.0357）が候補の下限 0.05 を割り、ラベルが候補から外れて show が 0 へ。解除で再登録され show が 0 から増加（フェードイン）。
- 対応: `o.tag.opacity`（候補判定用）は減光前の値のまま。減光係数は `o.tag.focus` に別持ちし、表示時（`updateLabels` の material.opacity）にだけ掛ける。下限は `label_opacity.js` の `LABEL_MIN_OPACITY`（0.05）に名前を付けて共有。
- 回帰テスト: `tests/focus_dim.test.mjs` に追加。低次数ラベル（far 0.28×deg1 0.85=0.238）が減光で下限を割る条件で、選択中も候補に残り show=1 のまま、解除の最初のフレームの表示値が選択前と一致することを確認。

### 指摘6: 未選択時の毎フレーム追加処理
- 通常描画ループの `focusFactor` 呼び出しと ×1 の乗算を `if (focusActive)` の中へ移動。未選択ではノードごとの追加処理なし。
- `focusActive = focusKeep !== null` をフレーム冒頭で1回更新。継続判定 `focusFading` も `focusActive &&` で短絡。

## テスト結果
- `node --test tests/*.test.mjs`: 215/215 通過（修正前 214 + 新規 1）
- `python3 -m unittest discover -s tests`: 9/9 通過
- 未実施: 実ブラウザでの N023 解除後フレーム値の再計測（単体テストと構造での確認のみ）。PR 本文の検証／未検証は更新済み。
