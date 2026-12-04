# -*- coding: utf-8 -*-
"""Play 그래픽 이미지(1024x500) — 스토어 상단에 걸리는 한 장.

python scripts/store_feature.py <출력png> [a|b|c|d]

2026-12-04 부터 메인 캐릭터는 3D 윙크 오구(brand/main/ogu-main.png)다 — 대표가 직접 골랐다.
예전에는 "귀여운 그림은 알림 장난감으로 읽힌다" 며 마스코트를 뺐는데, 그래서 d 안은
캐릭터를 실제 앱 화면 옆에 둔다. 귀여움은 캐릭터가, 쓸모는 화면이 말한다.
캐릭터는 다시 그리지 않고 오려 둔 컷을 그대로 합성한다.

오른쪽 자리를 넷 중 하나로 채운다 (기본 d):
  a  큰 59 숫자 — 첫 칩("매시 59분 알람")과 같은 말을 두 번 한다
  b  시계 눈금 — 깔끔하지만 추상적인 문구에 추상적인 그림이라 남는 게 없다
  c  실제 앱 화면 — "생산성 UP" 이 무엇으로 뒷받침되는지 옆에서 바로 보인다
  d  c + 메인 캐릭터 — 화면 카드 왼쪽 아래에 오구가 걸터앉는다

문구는 능동형으로 쓴다. "시간 가는 줄 모르는 당신에게" 는 사용자를
탓하는 말이고, 설치 버튼을 누를 이유가 되지 못한다.
"""
import sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter

W, H = 1024, 500
CREAM    = (255, 252, 248)
INK      = (26, 18, 8)
INK_SUB  = (138, 106, 85)
ORANGE   = (216, 83, 27)
ORANGE_L = (255, 107, 44)
LINE     = (236, 236, 239)

TITLE = '오구톡'
SUB   = '능동적 시간관리, 생산성 UP'
# 제목이 브랜드명이라 59분이 빠진다 → 첫 칩이 그 자리를 메운다
CHIPS = ('매시 59분 알람', '자동 기록', 'AI 질문')

SHOT = 'store/s2-home-src.png'   # scripts/store-capture.mjs 로 찍은 홈 (1080×2340)
CROP = (52, 224, 1028, 1164)     # 그 안의 하루 시계 카드. 홈 레이아웃이 바뀌면 같이 고친다
OGU  = 'brand/main/ogu-main.png'  # 메인 캐릭터 (투명 배경)

FONT_BD = r'C:\Windows\Fonts\malgunbd.ttf'
FONT_RG = r'C:\Windows\Fonts\malgun.ttf'


def glow(size, center, radius, color, strength=70):
    """오른쪽 아래 은은한 주황 — 평평한 크림만 있으면 심심하다"""
    layer = Image.new('L', size, 0)
    d = ImageDraw.Draw(layer)
    d.ellipse([center[0] - radius, center[1] - radius,
               center[0] + radius, center[1] + radius], fill=strength)
    layer = layer.filter(ImageFilter.GaussianBlur(radius * 0.5))
    return layer, Image.new('RGB', size, color)


def right_number(canvas):
    """a — 59. 앱 이름이 곧 기능이라 숫자 하나가 제일 많이 말한다.
    제목 뒤로 들어가지 않게 오른쪽 아래로 내린다 (글자와 겹치면 둘 다 안 읽힌다)"""
    f = ImageFont.truetype(FONT_BD, 250)
    layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    x0, y0, x1, y1 = d.textbbox((0, 0), '59', font=f)
    d.text((W - (x1 - x0) - 64 - x0, H - (y1 - y0) - 40 - y0),
           '59', font=f, fill=ORANGE_L + (40,))
    canvas.alpha_composite(layer)


def right_dial(canvas):
    """b — 시계 눈금. 59 자리만 길고 진하게 (정각 1분 전)"""
    import math
    cx, cy, r = W - 196, H // 2, 150
    layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for m in range(60):
        a = math.radians(m * 6 - 90)
        hit = (m == 59)
        inner = r - (40 if hit else 16)
        wdt = 7 if hit else (3 if m % 5 == 0 else 2)
        col = ORANGE + (255,) if hit else (
            (176, 176, 182, 255) if m % 5 == 0 else (214, 214, 220, 255))
        d.line([cx + inner * math.cos(a), cy + inner * math.sin(a),
                cx + r * math.cos(a), cy + r * math.sin(a)], fill=col, width=wdt)
    # 분침 — 눈금만 있으면 "시계" 고, 바늘이 59 를 가리켜야 "1분 전" 이 된다
    a = math.radians(59 * 6 - 90)
    d.line([cx, cy, cx + (r - 46) * math.cos(a), cy + (r - 46) * math.sin(a)],
           fill=ORANGE + (255,), width=9)
    d.ellipse([cx - 11, cy - 11, cx + 11, cy + 11], fill=ORANGE + (255,))
    canvas.alpha_composite(layer)


def right_screen(canvas, h=400):
    """c — 실제 화면. 지어낸 그림보다 쌓인 점수가 설득력이 있다"""
    src = Image.open(SHOT).convert('RGB')
    shot = src.crop(CROP)                                   # 홈 히어로 — 하루 시계 카드 한 장
    shot = shot.resize((round(shot.width * h / shot.height), h), Image.LANCZOS)

    mask = Image.new('L', shot.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, shot.width - 1, shot.height - 1], 22, fill=255)
    card = shot.convert('RGBA')
    card.putalpha(mask)

    x, y = W - shot.width - 40, (H - h) // 2
    shadow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        [x + 4, y + 10, x + shot.width + 4, y + h + 10], 22, fill=(180, 120, 80, 70))
    canvas.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(14)))
    canvas.alpha_composite(card.convert('RGBA'), (x, y))
    return x


def right_screen_ogu(canvas):
    """d — 화면 카드 + 오구. 카드 왼쪽 아래 모서리에 겹쳐 둔다 (카드 안 숫자를 가리지 않는 자리)"""
    card_x = right_screen(canvas, h=360)
    ogu = Image.open(OGU).convert('RGBA')
    h = 205
    ogu = ogu.resize((round(ogu.width * h / ogu.height), h), Image.LANCZOS)
    # 왼쪽 글자 묶음(~470px)과 카드 사이 — 카드 모서리에 반쯤 걸친다
    x, y = card_x - round(ogu.width * 0.62), H - h - 18
    a = ogu.getchannel('A').filter(ImageFilter.GaussianBlur(10))
    shadow = Image.new('RGBA', ogu.size, (150, 80, 30, 0))
    shadow.putalpha(a.point(lambda v: v * 0.35))
    canvas.alpha_composite(shadow, (x + 6, y + 10))
    canvas.alpha_composite(ogu, (x, y))


RIGHT = {'a': right_number, 'b': right_dial, 'c': right_screen, 'd': right_screen_ogu}


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else 'store/feature-1024x500.png'
    variant = (sys.argv[2] if len(sys.argv) > 2 else 'd').lower()

    base = Image.new('RGB', (W, H), CREAM)
    a, tint = glow((W, H), (900, 470), 420, (255, 150, 80))
    canvas = Image.composite(tint, base, a).convert('RGBA')

    RIGHT[variant](canvas)

    draw = ImageDraw.Draw(canvas)
    draw.text((56, 132), TITLE, font=ImageFont.truetype(FONT_BD, 96), fill=INK)
    # d 안은 캐릭터 자리가 필요해 부제·칩을 조금 줄인다 (글자 묶음이 470px 안에 들어오게)
    small = variant == 'd'
    draw.text((60, 258), SUB, font=ImageFont.truetype(FONT_RG, 33 if small else 40), fill=INK_SUB)

    f = ImageFont.truetype(FONT_BD, 21 if small else 25)
    x, cy, ch, pad, gap = 58, 330, (42 if small else 48), (14 if small else 17), (9 if small else 11)
    for label in CHIPS:
        x0, y0, x1, y1 = draw.textbbox((0, 0), label, font=f)
        w = (x1 - x0) + pad * 2
        draw.rounded_rectangle([x, cy, x + w, cy + ch], ch // 2, fill=(255, 255, 255), outline=LINE)
        draw.text((x + pad - x0, cy + (ch - (y1 - y0)) / 2 - y0), label, font=f, fill=ORANGE)
        x += w + gap

    canvas.convert('RGB').save(out, 'PNG', optimize=True)
    print(out, variant)


if __name__ == '__main__':
    main()
