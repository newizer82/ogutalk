# 포스터에서 오구만 투명 배경으로 오려낸다 (PIL 만 쓴다).
# 주황 몸을 씨앗으로 잡고, 가장자리에서 들어오는 배경을 지운 뒤, 얼굴 중심과 이어진 덩어리만 남긴다.
from PIL import Image, ImageDraw, ImageFilter
import numpy as np

BOX = (130, 140, 990, 1015)              # 포스터 안 오구 범위
SPROUT = (330, 140, 760, 420)            # 새싹 (초록이라 따로 살린다)
src = Image.open('ogu-main-poster.png').convert('RGB').crop(BOX)
a = np.asarray(src).astype(int); r, g, b = a[..., 0], a[..., 1], a[..., 2]

orange = (r > 140) & (r - b > 90) & (r - g > 35)
sx0, sy0, sx1, sy1 = (SPROUT[0] - BOX[0], SPROUT[1] - BOX[1], SPROUT[2] - BOX[0], SPROUT[3] - BOX[1])
green = np.zeros_like(orange); green[sy0:sy1, sx0:sx1] = ((g > r + 10) & (g > b + 30))[sy0:sy1, sx0:sx1]
seed = Image.fromarray(((orange | green) * 255).astype('uint8'))

# 가장자리에서 씨앗이 아닌 곳을 타고 들어온 곳 = 배경(128)
seed = seed.copy(); W, H = seed.size
for x in range(0, W, 4):
    for y in (0, H - 1):
        if seed.getpixel((x, y)) == 0: ImageDraw.floodfill(seed, (x, y), 128, thresh=0)
for y in range(0, H, 4):
    for x in (0, W - 1):
        if seed.getpixel((x, y)) == 0: ImageDraw.floodfill(seed, (x, y), 128, thresh=0)
fg = Image.fromarray(((np.asarray(seed) != 128) * 255).astype('uint8')).copy()   # fromarray 는 읽기 전용이라 floodfill 이 먹지 않는다

# 얼굴 중심과 이어진 덩어리만 남긴다 (떠 있는 하트·잎 제거)
ImageDraw.floodfill(fg, (560 - BOX[0], 640 - BOX[1]), 200, thresh=0)
m = Image.fromarray((((np.asarray(fg) == 200) | green) * 255).astype('uint8'))   # 새싹은 가는 줄기로만 이어져 덩어리 판정에서 떨어진다 → 다시 붙인다
m = m.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(5)).filter(ImageFilter.GaussianBlur(1.2))
out = src.convert('RGBA'); out.putalpha(m)
out = out.crop(out.getbbox())
out.save('ogu-main.png'); print(out.size)
