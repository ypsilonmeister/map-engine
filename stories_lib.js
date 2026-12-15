// ストーリーの検証とエッジ探索（各地図の stories.js はデータだけを持つ）。
import { EDGE_STYLES } from './map_style.js';

export function findEdgesBetween(edges, a, b) {
  return edges.filter(e => (e.s === a && e.t === b) || (e.s === b && e.t === a));
}

export function validateStories(stories, data) {
  const errors = [];
  if (!Array.isArray(stories) || stories.length === 0) {
    errors.push('stories must be a non-empty array');
    return errors;
  }
  const nodes = Array.isArray(data?.nodes) ? data.nodes : [];
  const edges = Array.isArray(data?.edges) ? data.edges : [];
  const nodeIdsSet = new Set(nodes.map(n => n.id));
  const seenIds = new Set();

  for (let si = 0; si < stories.length; si++) {
    const s = stories[si];
    const tag = s?.id ? `story ${s.id}` : `story[${si}]`;
    if (!s || typeof s !== 'object') {
      errors.push(`${tag}: invalid story object`);
      continue;
    }
    if (typeof s.id !== 'string' || s.id.trim() === '') {
      errors.push(`${tag}: empty id`);
    } else if (seenIds.has(s.id)) {
      errors.push(`${tag}: duplicate id`);
    } else {
      seenIds.add(s.id);
    }

    if (typeof s.title !== 'string' || s.title.trim() === '') {
      errors.push(`${tag}: empty title`);
    }
    if (s.title_en !== undefined && (typeof s.title_en !== 'string' || s.title_en.trim() === '')) {
      errors.push(`${tag}: empty title_en`);
    }

    if (!Array.isArray(s.text) || s.text.length < 2 || s.text.length > 3) {
      errors.push(`${tag}: text must have 2 to 3 sentences`);
    } else {
      for (let i = 0; i < s.text.length; i++) {
        if (typeof s.text[i] !== 'string' || s.text[i].trim() === '') {
          errors.push(`${tag}: text[${i}] is empty`);
        }
      }
    }

    if (s.text_en !== undefined) {
      if (!Array.isArray(s.text_en) || (Array.isArray(s.text) && s.text_en.length !== s.text.length)) {
        errors.push(`${tag}: text_en must match text length`);
      } else {
        for (let i = 0; i < s.text_en.length; i++) {
          if (typeof s.text_en[i] !== 'string' || s.text_en[i].trim() === '') {
            errors.push(`${tag}: text_en[${i}] is empty`);
          }
        }
      }
    }

    if (!Array.isArray(s.nodeIds) || s.nodeIds.length < 2) {
      errors.push(`${tag}: nodeIds must have at least 2 nodes`);
      continue;
    }

    const expectedSteps = s.nodeIds.length - 1;
    if (!Array.isArray(s.edgeTypes) || s.edgeTypes.length !== expectedSteps) {
      errors.push(`${tag}: edgeTypes length must be ${expectedSteps}`);
    }
    if (!Array.isArray(s.focus) || s.focus.length !== expectedSteps) {
      errors.push(`${tag}: focus length must be ${expectedSteps}`);
    } else if (Array.isArray(s.text)) {
      for (let i = 0; i < s.focus.length; i++) {
        const f = s.focus[i];
        if (!Array.isArray(f) || f.length === 0) {
          errors.push(`${tag}: focus[${i}] must be a non-empty array`);
          continue;
        }
        for (const idx of f) {
          if (!Number.isInteger(idx) || idx < 0 || idx >= s.text.length) {
            errors.push(`${tag}: focus[${i}] index ${idx} out of range`);
          }
        }
      }
    }

    for (const id of s.nodeIds) {
      if (!nodeIdsSet.has(id)) {
        errors.push(`${tag}: node ${id} not found in data`);
      }
    }

    for (let i = 0; i < expectedSteps; i++) {
      const a = s.nodeIds[i];
      const b = s.nodeIds[i + 1];
      const expectedType = Array.isArray(s.edgeTypes) ? s.edgeTypes[i] : undefined;

      if (expectedType !== undefined && !Object.hasOwn(EDGE_STYLES, expectedType)) {
        errors.push(`${tag}: edge ${a}-${b} expected type "${expectedType}" is not in EDGE_STYLES`);
      }

      const matched = findEdgesBetween(edges, a, b);
      if (matched.length === 0) {
        errors.push(`${tag}: edge ${a}-${b} not found in data`);
      } else if (matched.length > 1) {
        errors.push(`${tag}: edge ${a}-${b} has ${matched.length} edges in data (expected 1)`);
      } else {
        const actualType = matched[0].type;
        if (!Object.hasOwn(EDGE_STYLES, actualType)) {
          errors.push(`${tag}: edge ${a}-${b} actual type "${actualType}" is not in EDGE_STYLES`);
        }
        if (expectedType !== undefined && actualType !== expectedType) {
          errors.push(`${tag}: edge ${a}-${b} type mismatch (expected "${expectedType}", actual "${actualType}")`);
        }
      }
    }
  }

  return errors;
}
