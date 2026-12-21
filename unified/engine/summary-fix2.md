# Issue #18 フォーカス減光 — 修正報告 2（再レビュー項目3への対応）

- ブランチ: feat/issue-18-focus-dim（同ブランチへ追加 commit、fast-forward push）

## 修正内容
- 原因: 選択・近傍で階層（force / priority）が変わり、候補に残っても配置の衝突・枠で表示集合から外れる。外れたラベルは show が 0 まで落ち、解除後に 0 からフェードインしていた。
- 対応: `label_layout.js` に `createReleaseMemory` を追加。選択していないフレームで「表示中（target=1）の集合」を覚え、解除の最初のフレームではそれを `wasShown` として配置し、その直後に `labelStore.finish()` で目標値へ即時確定する。表示集合から外れていたラベルも、解除の最初のフレームで選択前の表示値（show=1）に戻る。`app.js` の `updateLabels` に組み込み（選択中判定は `focusActive || selectedId !== null`）。
- 回帰テスト: `tests/focus_dim.test.mjs` に、実際の `layoutLabels` + `createLabelStore` を通すテストを追加。選択中に次数1の通常ラベルが配置から外れて消え、解除の最初のフレームで show=1 に戻ることを確認。解除時の `finish()` を外すと失敗する。

## テスト結果
- `node --test tests/*.test.mjs`: 216/216 通過
- `python3 -m unittest discover -s tests`: 9/9 通過
- 未実施: 実ブラウザでの N002 の解除後フレーム値の再計測（1280x720 DPR1/DPR2/360x800）。単体テストと構造での確認のみ。
