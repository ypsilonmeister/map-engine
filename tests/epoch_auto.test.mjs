import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../epoch_auto.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
const step = (card, n = 10, dt = 1 / 60) => {
  for (let i = 0; i < n; i++) card = A.tick(card, dt).card;
  return card;
};
const card = (opts = {}) => A.createCard({ dwell: 7, ...opts });

test('滞在時間は式と上下限に従う', () => {
  close(A.epochDwellSec(0, 'ja'), 5);
  close(A.epochDwellSec(70, 'ja'), 11.5);
  close(A.epochDwellSec(1000, 'ja'), 24);
  close(A.epochDwellSec(300, 'en'), 21.5);
});

test('文字数の数え方', () => {
  assert.equal(A.countReadingChars(' あ い\n𠮷　', 'ja'), 3);
  assert.equal(A.countReadingChars('  a  b\n\nc ', 'en'), 5);
  assert.equal(A.countReadingChars(null, 'ja'), 0);
  assert.equal(A.countReadingChars(undefined, 'en'), 0);
});

test('進捗は elapsed / dwell で、遷移は1回だけ', () => {
  const uneven = [0.016, 0.033, 0.25, 0.001];
  for (const dtAt of [() => 1 / 60, i => uneven[i % uneven.length]]) {
    let c = card();
    let sum = 0;
    let expected = -1;
    const advanced = [];
    for (let i = 0; i < 600; i++) {
      sum += dtAt(i);
      if (expected < 0 && sum >= c.dwell) expected = i;
      const r = A.tick(c, dtAt(i));
      c = r.card;
      if (r.advance) advanced.push(i);
      assert.ok(Math.abs(A.progress(c) - c.elapsed / c.dwell) < 1e-6);
      assert.ok(A.progress(c) >= 0 && A.progress(c) <= 1);
    }
    assert.deepEqual(advanced, [expected]);
  }
});

test('一時停止の次のフレームから増えない', () => {
  const stops = [
    c => A.hold(c, 'hover'),
    c => A.hold(c, 'hidden'),
    A.pause,
    c => A.setReduced(c, true),
  ];
  for (const stop of stops) {
    const c = stop(step(card()));
    assert.equal(step(c).elapsed, c.elapsed);
  }
  const reducedHead = card(A.nextCardInit({ batchHead: true, reduced: true }));
  assert.equal(step(reducedHead).elapsed, 0);
});

test('再開には猶予があり、保留が残る間は進まない', () => {
  const nearEnd = step(card(), 68, 0.1);
  let c = A.hold(A.hold(nearEnd, 'hover'), 'hidden');
  c = A.release(c, 'hover');
  assert.equal(step(c).elapsed, c.elapsed);
  c = A.release(c, 'hidden');
  close(c.elapsed, 5.5);
  close(A.resume(A.pause(nearEnd)).elapsed, 5.5);
  // 動いている時計への release は巻き戻さない
  assert.equal(A.release(nearEnd, 'hover'), nearEnd);
});

test('ホバー中でもボタンは意図を切り替え、明示の再開が優先する', () => {
  let c = A.hold(card(), 'hover');
  c = A.toggle(c);
  assert.equal(A.intentPlaying(c), false);
  c = A.toggle(c);
  assert.equal(A.intentPlaying(c), true);
  assert.equal(A.running(c), true);
  c = A.hold(A.hold(c, 'hover'), 'hover');
  assert.ok(step(c).elapsed > c.elapsed);
  c = A.hold(A.release(c, 'hover'), 'hover');
  assert.equal(A.running(c), false);

  const manual = A.toggle(A.hold(card({ mode: 'manual' }), 'hover'));
  assert.equal(manual.mode, 'auto');
  assert.equal(manual.elapsed, 0);
  assert.equal(A.running(manual), true);
});

test('保留は冪等', () => {
  const c = A.hold(A.hold(card(), 'hover'), 'hover');
  assert.equal(A.running(A.release(c, 'hover')), true);
});

test('次のカードの初期状態', () => {
  const prev = A.resume(card(A.nextCardInit({ batchHead: true, reduced: true })));
  const next = card(A.nextCardInit({ batchHead: false, reduced: true, prev, prevReason: 'auto' }));
  assert.equal(next.userPaused, false);
  assert.equal(next.hoverWaived, true);
  assert.ok(step(next).elapsed > 0);
  const manual = A.nextCardInit({ batchHead: false, reduced: false, prev, prevReason: 'manual' });
  assert.deepEqual(manual, { mode: 'manual', userPaused: false, hoverWaived: false });
  assert.deepEqual(A.nextCardInit({ batchHead: true, reduced: false, prev }),
    { mode: 'auto', userPaused: false, hoverWaived: false });
});

test('矩形の内外', () => {
  const rect = { left: 10, top: 20, right: 30, bottom: 40 };
  assert.equal(A.pointInRect(15, 25, rect), true);
  assert.equal(A.pointInRect(10, 40, rect), true);
  assert.equal(A.pointInRect(5, 5, rect), false);
});

test('到達イベントの購読と解除', () => {
  const events = A.createEpochEvents();
  const got = [];
  const off = events.on(ev => got.push(ev));
  events.emit(1);
  off();
  events.emit(2);
  assert.deepEqual(got, [1]);
});
