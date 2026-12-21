import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { validateMap } from '../tools/validate_stories.mjs';

const engineRoot = fileURLToPath(new URL('..', import.meta.url));

async function fixture(story, data) {
  const dir = await mkdtemp(join(tmpdir(), 'vstories-'));
  await mkdir(join(dir, 'engine'));
  for (const f of ['stories_lib.js', 'map_style.js', 'theme.js']) await copyFile(join(engineRoot, f), join(dir, 'engine', f));
  await writeFile(join(dir, 'config.js'),
    "export const GROUP_COLORS = {};\nexport const EDGE_STYLES = { '系譜': {}, '借用': {} };\n");
  await writeFile(join(dir, 'stories.js'), `export const STORIES = ${JSON.stringify([story])};\n`);
  await writeFile(join(dir, 'data.json'), JSON.stringify(data));
  return new URL(pathToFileURL(join(dir, '')).href + '/');
}

const baseStory = {
  id: 'S1', title: 't', nodeIds: ['A', 'B'], edgeTypes: ['系譜'],
  text: ['一文目。', '二文目。'], focus: [[0]],
};
const baseData = {
  nodes: [{ id: 'A' }, { id: 'B' }],
  edges: [{ s: 'A', t: 'B', type: '系譜' }],
};

test('一致するストーリーはエラーなし', async () => {
  const errors = await validateMap(await fixture(baseStory, baseData));
  assert.deepEqual(errors, []);
});

test('edgeTypes が実データとずれるとエラーになる', async () => {
  const errors = await validateMap(await fixture({ ...baseStory, edgeTypes: ['借用'] }, baseData));
  assert.ok(errors.length > 0, 'expected errors');
});
