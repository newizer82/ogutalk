# 원본 포스터(챗GPT 생성)의 "OGUTOK" 오기를 "OGUTALK" 로 고친다. 그 띠만 하늘색으로 덮고 다시 쓴다.
from PIL import Image, ImageDraw, ImageFont
im = Image.open('ogu-main-poster-src.webp').convert('RGB')
x0, x1, y0, y1 = 826, 1150, 296, 340
d = ImageDraw.Draw(im)
for y in range(y0, y1):                       # 행마다 띠 바깥 좌우 색을 이어 칠한다
    l = im.getpixel((x0 - 4, y)); r = im.getpixel((x1 + 4, y))
    for x in range(x0, x1):
        t = (x - x0) / (x1 - x0)
        d.point((x, y), tuple(round(l[i] * (1 - t) + r[i] * t) for i in range(3)))
brown = (122, 86, 66)
f = ImageFont.truetype(r'C:\Windows\Fonts\seguibl.ttf', 34)
txt = 'O G U T A L K'.replace(' ', '')
# 글자 사이 간격을 원본처럼 넓게
w = sum(d.textlength(c, font=f) for c in txt) + 6 * (len(txt) - 1)
cx = (x0 + x1) / 2; x = cx - w / 2; y = 300
for c in txt:
    d.text((x, y), c, font=f, fill=brown); x += d.textlength(c, font=f) + 6
cy = 319
d.rounded_rectangle((cx - w / 2 - 66, cy - 2, cx - w / 2 - 16, cy + 2), 2, fill=brown)
d.rounded_rectangle((cx + w / 2 + 16, cy - 2, cx + w / 2 + 66, cy + 2), 2, fill=brown)
im.save('ogu-main-poster.png')
