"""性能計測用の合成地図を作る。usage: python3 gen_fixture.py <music-map の data.json>

music-map（8b2804b）のノードとエッジを属性ごと抜き出し、ID と名前を付け替えて
400 ノード・500 エッジの data.json をこのディレクトリに書く（種は固定）。
エッジの 6 割は一方の端をハブ 40 ノードに付ける。
"""
import json
import pathlib
import random
import sys

NODES, EDGES, HUBS = 400, 500, 40

src = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding='utf-8'))
rng = random.Random(20)

nodes = []
for i in range(NODES):
    node = dict(rng.choice(src['nodes']))
    node.update(id=f'N{i:03d}', name=f'ノード{i:03d}', name_en=f'Node {i:03d}', wiki=None, wiki_en=None)
    nodes.append(node)

ids = [n['id'] for n in nodes]
hubs = rng.sample(ids, HUBS)
edges, seen = [], set()
while len(edges) < EDGES:
    s = rng.choice(hubs) if len(edges) % 10 < 6 else rng.choice(ids)
    t = rng.choice(ids)
    if s == t or frozenset((s, t)) in seen:
        continue
    seen.add(frozenset((s, t)))
    edge = dict(rng.choice(src['edges']))
    edge.update(s=s, t=t)
    edges.append(edge)

out = pathlib.Path(__file__).with_name('data.json')
out.write_text(json.dumps({'nodes': nodes, 'edges': edges, 'palette': src['palette']},
                          ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
degree = {i: 0 for i in ids}
for e in edges:
    degree[e['s']] += 1
    degree[e['t']] += 1
print(f'{len(nodes)} nodes, {len(edges)} edges, degree>=6: {sum(d >= 6 for d in degree.values())}')
