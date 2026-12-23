#!/usr/bin/env node
// 共通ノード（#22）の判定結果を一覧にする。
// 使い方: node tools/list_common_nodes.mjs <slug>=<data.json> <slug>=<data.json> [...]
// 出力（タブ区切り）: 地図A  ID  地図B  ID  記事名（各組は1回だけ）
import { readFileSync } from 'node:fs';
import { findCommonNodes } from '../common_nodes.js';

const maps = process.argv.slice(2).map(arg => {
  const i = arg.indexOf('=');
  if (i < 1) {
    console.error('usage: list_common_nodes.mjs <slug>=<data.json> <slug>=<data.json> [...]');
    process.exit(2);
  }
  return { map: arg.slice(0, i), nodes: JSON.parse(readFileSync(arg.slice(i + 1), 'utf8')).nodes };
});
maps.forEach((self, i) => {
  for (const c of findCommonNodes(self.nodes, maps.slice(i + 1))) {
    console.log([self.map, c.id, c.map, c.node, c.title].join('\t'));
  }
});
