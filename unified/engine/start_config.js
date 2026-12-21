export function resolveStartStory(stories, storiesValid, configured) {
  if (!storiesValid || !Array.isArray(stories) || !stories.length) return null;
  if (configured !== undefined) {
    if (stories.some(s => s.id === configured)) return configured;
    console.warn('Unknown START_STORY, using the first story:', configured);
  }
  return stories[0].id;
}

export function resolveIntroHighlight({ stories, storiesValid, startStoryId, configured, hasNode }) {
  if (configured === null) return null;
  // 明示指定はガイドが使えなくても地図だけで判定できる。
  if (configured !== undefined) {
    if (typeof configured === 'string' && hasNode(configured)) return configured;
    console.warn('Unknown INTRO_HIGHLIGHT_NODE:', configured);
    return null;
  }
  if (!storiesValid || !startStoryId || !Array.isArray(stories)) return null;
  const ids = stories.find(s => s.id === startStoryId)?.nodeIds;
  return Array.isArray(ids) && ids.length && hasNode(ids[0]) ? ids[0] : null;
}
