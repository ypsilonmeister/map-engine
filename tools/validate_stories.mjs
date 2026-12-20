// ストーリー定義（地図側 stories.js）と実データ（data.json）の照合 CLI（Issue #63）。
// 地図 repo の CI から `node engine/tools/validate_stories.mjs` として呼ぶ。
// 照合本体は stories_lib.js の validateStories（実行時の警告表示と同じもの）。
// stories_lib は地図側 config.js に依存するため、地図ルート基準で解決する。
import { readFile } from 'node:fs/promises';

export async function validateMap(rootUrl) {
  const { validateStories } = await import(new URL('engine/stories_lib.js', rootUrl));
  const storiesMod = await import(new URL('stories.js', rootUrl));
  const data = JSON.parse(await readFile(new URL('data.json', rootUrl), 'utf8'));
  return validateStories(storiesMod.STORIES, data);
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  // 既定は地図 repo のルート（このファイルの2つ上）。引数で別地図のルートも指定できる。
  const rootUrl = process.argv[2]
    ? new URL(`file://${process.argv[2].replace(/\/?$/, '/')}`)
    : new URL('../../', import.meta.url);
  try {
    const errors = await validateMap(rootUrl);
    if (errors.length > 0) {
      console.error('stories validation failed:');
      for (const e of errors) console.error(`- ${e}`);
      process.exit(1);
    }
    console.log('stories validation OK');
  } catch (err) {
    console.error(`stories validation error: ${err.message}`);
    process.exit(1);
  }
}
