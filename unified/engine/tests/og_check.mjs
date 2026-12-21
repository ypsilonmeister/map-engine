import { readFileSync } from 'node:fs';

const repo = process.argv[2];
if (!repo) throw new Error('Usage: node engine/tests/og_check.mjs <repo>');
const prefix = `https://ypsilonmeister.github.io/${repo}/`;
const html = readFileSync('index.html', 'utf8');
const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
for (const key of ['og:url', 'og:image', 'twitter:image']) {
  const attr = key.startsWith('og:') ? 'property' : 'name';
  const matching = tags.filter(tag => new RegExp(`\\b${attr}\\s*=\\s*["']${key}["']`, 'i').test(tag));
  const url = matching[0]?.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1];
  if (matching.length !== 1 || !url?.startsWith(prefix)) {
    console.error(`${key}: expected one URL under ${prefix}, got ${matching.join(', ') || 'none'}`);
    process.exitCode = 1;
  }
}
