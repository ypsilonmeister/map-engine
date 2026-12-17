"""性能計測用の合成地図を作る。usage: python3 gen_fixture.py <music-map の data.json>
    [--nodes N] [--edges N] [--hubs N] [--star N] [--out DIR]

music-map（8b2804b）のノードとエッジを属性ごと抜き出し、ID と名前を付け替えて
400 ノード・500 エッジの data.json をこのディレクトリに書く（種は固定）。
エッジの 6 割は一方の端をハブ 40 ノードに付ける。

光点フロー計測用（tools/perf/fixture_flow。入力は既存の fixture でよい）:
    python3 tools/perf/fixture/gen_fixture.py tools/perf/fixture/data.json \
      --nodes 500 --edges 600 --hubs 48 --star 24 --out tools/perf/fixture_flow/
--star N は最初に N000 から相異なる N ノードへの辺を作る。指定時は本番最大
（492 ノード・580 辺）以上と N000 の次数 N 以上を確かめる。
"""
import argparse
import json
import pathlib
import random

ap = argparse.ArgumentParser()
ap.add_argument('source', type=pathlib.Path)
ap.add_argument('--nodes', type=int, default=400)
ap.add_argument('--edges', type=int, default=500)
ap.add_argument('--hubs', type=int, default=40)
ap.add_argument('--star', type=int, default=0)
ap.add_argument('--out', type=pathlib.Path, default=pathlib.Path(__file__).parent)
args = ap.parse_args()
NODES, EDGES, HUBS = args.nodes, args.edges, args.hubs

src = json.loads(args.source.read_text(encoding='utf-8'))
rng = random.Random(20)

nodes = []
for i in range(NODES):
    node = dict(rng.choice(src['nodes']))
    node.update(id=f'N{i:03d}', name=f'ノード{i:03d}', name_en=f'Node {i:03d}', wiki=None, wiki_en=None)
    nodes.append(node)

ids = [n['id'] for n in nodes]
hubs = rng.sample(ids, HUBS)
edges, seen = [], set()
for t in rng.sample(ids[1:], args.star):
    seen.add(frozenset((ids[0], t)))
    edge = dict(rng.choice(src['edges']))
    edge.update(s=ids[0], t=t)
    edges.append(edge)
while len(edges) < EDGES:
    s = rng.choice(hubs) if len(edges) % 10 < 6 else rng.choice(ids)
    t = rng.choice(ids)
    if s == t or frozenset((s, t)) in seen:
        continue
    seen.add(frozenset((s, t)))
    edge = dict(rng.choice(src['edges']))
    edge.update(s=s, t=t)
    edges.append(edge)

args.out.mkdir(parents=True, exist_ok=True)
out = args.out / 'data.json'
out.write_text(json.dumps({'nodes': nodes, 'edges': edges, 'palette': src['palette']},
                          ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
degree = {i: 0 for i in ids}
for e in edges:
    degree[e['s']] += 1
    degree[e['t']] += 1
print(f'{len(nodes)} nodes, {len(edges)} edges, degree>=6: {sum(d >= 6 for d in degree.values())}')
if args.star:
    assert len(nodes) >= 492 and len(edges) >= 580 and degree[ids[0]] >= args.star, 'fixture too small'
    print(f'deg({ids[0]})={degree[ids[0]]}')
