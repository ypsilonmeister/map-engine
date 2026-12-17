import test from 'node:test';
import assert from 'node:assert/strict';
import { stepDuration } from '../guide.js';

const story = (chars, charsPerSec) => ({ focus: [[0]], text: ['あ'.repeat(chars)], charsPerSec });

test('ガイドの stepDuration は変わらない', () => {
  assert.equal(stepDuration(story(0), 0), 8);
  assert.equal(stepDuration(story(70), 0), 10);
  assert.equal(stepDuration(story(160, 16), 0), 10);
});
