# 힉스필드 컷의 첫 프레임: 릴스 배경 + 오구를 장면과 같은 자리에 (s1: y1480·0.62, s6: y980·0.66)
import pathlib
from PIL import Image
import make_reel as R
HERE = pathlib.Path(__file__).resolve().parent
ogu = Image.open(R.ROOT / 'brand/main/ogu-main.png').convert('RGBA')
for name, cy, sc in [('s1', 1480, .62), ('s6', 980, .66)]:
    f = R.background(); R.put(f, ogu, R.W / 2, cy, sc)
    f.convert('RGB').save(HERE / f'start-{name}.png')
