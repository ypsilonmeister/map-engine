import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Z_SCALE_2D, Z_ANIM_SEC, createViewMode, targetZScale, toggleViewMode, stepViewMode,
} from '../view_mode.js';

test('初期状態は 3D・zScale 1・遷移なし', () => {
  const s = createViewMode();
  assert.equal(s.mode, '3d');
  assert.equal(s.zScale, 1);
  assert.equal(s.anim, null);
  assert.equal(targetZScale('3d'), 1);
  assert.equal(targetZScale('2d'), Z_SCALE_2D);
});

test('切替で 2D へ遷移が始まり、factor の積が Z_SCALE_2D に一致する', () => {
  let s = toggleViewMode(createViewMode());
  assert.equal(s.mode, '2d');
  let product = 1;
  let guard = 0;
  while (true) {
    const step = stepViewMode(s, 1 / 60);
    s = step.state;
    product *= step.factor;
    if (step.done) break;
    assert.ok(++guard < 600, '遷移が終わらない');
  }
  assert.ok(Math.abs(product - Z_SCALE_2D) < 1e-9);
  assert.ok(Math.abs(s.zScale - Z_SCALE_2D) < 1e-12);
  assert.equal(s.anim, null);
});

test('2D から 3D へ戻すと zScale が 1 に戻る', () => {
  let s = toggleViewMode(createViewMode());
  s = stepViewMode(s, Z_ANIM_SEC, true).state;
  assert.equal(s.zScale, Z_SCALE_2D);
  s = toggleViewMode(s);
  assert.equal(s.mode, '3d');
  const step = stepViewMode(s, Z_ANIM_SEC, true);
  assert.ok(Math.abs(step.state.zScale - 1) < 1e-12);
  assert.ok(Math.abs(step.factor - 1 / Z_SCALE_2D) < 1e-9);
});

test('遷移の途中で逆方向へ切り替えると現在値から張り直す', () => {
  let s = toggleViewMode(createViewMode());
  s = stepViewMode(s, Z_ANIM_SEC / 2).state;
  const mid = s.zScale;
  assert.ok(mid < 1 && mid > Z_SCALE_2D);
  s = toggleViewMode(s);
  assert.equal(s.mode, '3d');
  assert.equal(s.anim.from, mid);
  assert.equal(s.anim.to, 1);
});

test('reduced では1ステップで完了する', () => {
  const s = toggleViewMode(createViewMode());
  const step = stepViewMode(s, 0, true);
  assert.equal(step.done, true);
  assert.equal(step.state.zScale, Z_SCALE_2D);
  assert.equal(step.state.anim, null);
});

test('遷移が無ければ factor は 1 で done', () => {
  const s = createViewMode();
  const step = stepViewMode(s, 1 / 60);
  assert.equal(step.factor, 1);
  assert.equal(step.done, true);
  assert.equal(step.state, s);
});
