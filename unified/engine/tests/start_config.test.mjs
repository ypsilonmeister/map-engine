import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveStartStory, resolveIntroHighlight } from '../start_config.js';

const stories = [{ id: 'first', nodeIds: ['a', 'b'] }, { id: 'second', nodeIds: ['b', 'a'] }];
const highlight = options => resolveIntroHighlight({
  stories, storiesValid: true, startStoryId: 'second', hasNode: id => ['a', 'b'].includes(id),
  ...options,
});

test('start with the first story unless a valid alternative is specified', t => {
  const warn = t.mock.method(console, 'warn', () => {});
  assert.equal(resolveStartStory(stories, true), 'first');
  assert.equal(resolveStartStory(stories, true, 'second'), 'second');
  assert.equal(warn.mock.callCount(), 0);
  assert.equal(resolveStartStory(stories, true, 'missing'), 'first');
  assert.equal(warn.mock.callCount(), 1);
});

test('invalid or absent stories disable the guide', () => {
  assert.equal(resolveStartStory(stories, false, 'second'), null);
  assert.equal(resolveStartStory([], true), null);
  assert.equal(resolveStartStory(null, true), null);
});

test('intro defaults to the selected story and accepts an explicit node or null', t => {
  const warn = t.mock.method(console, 'warn', () => {});
  assert.equal(highlight(), 'b');
  assert.equal(highlight({ configured: 'a' }), 'a');
  assert.equal(highlight({ configured: null }), null);
  assert.equal(warn.mock.callCount(), 0);
  assert.equal(highlight({ configured: 'missing' }), null);
  assert.equal(warn.mock.callCount(), 1);
});

test('only a valid explicit node survives story validation failure', () => {
  assert.equal(highlight({ storiesValid: false }), null);
  assert.equal(highlight({ storiesValid: false, configured: 'a', stories: [] }), 'a');
  assert.equal(highlight({ stories: [{ id: 'second' }] }), null);
  assert.equal(highlight({ startStoryId: null }), null);
  assert.equal(highlight({ hasNode: () => false }), null);
});
