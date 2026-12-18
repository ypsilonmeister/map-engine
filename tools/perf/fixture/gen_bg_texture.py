"""計測用フィクスチャの背景質感（bg_texture.png）を作る。種固定で毎回同じ画像になる。
地図側のテーマ定義の代わりに置く合成データで、エンジンには取り込まない。
usage: python3 gen_bg_texture.py [出力先]
"""
import random
import sys
from PIL import Image, ImageDraw

SIZE = 512
STEP = 64  # 罫の間隔（SIZE の約数にして継ぎ目を出さない）
out = sys.argv[1] if len(sys.argv) > 1 else 'bg_texture.png'
rnd = random.Random(12)
img = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
line = (170, 195, 255, 150)
for i in range(0, SIZE, STEP):
    d.line([(i, 0), (i, SIZE - 1)], fill=line)
    d.line([(0, i), (SIZE - 1, i)], fill=line)
for _ in range(90):
    x, y = rnd.randrange(SIZE), rnd.randrange(SIZE)
    a = rnd.randrange(120, 255)
    d.point((x, y), fill=(230, 238, 255, a))
img.save(out, optimize=True)
