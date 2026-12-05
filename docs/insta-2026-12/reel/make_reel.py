# 오구톡 인스타 릴스 (1080×1920, 30fps) — 글자판(plates.html) + 실제 캡처(../shots) + 오구(brand/main) 를 움직여 MP4 로.
#   python docs/insta-2026-12/reel/make_reel.py          → reel/ogutalk-reel.mp4
#   python docs/insta-2026-12/reel/make_reel.py --still  → 장면별 한 장씩 preview-*.png (검수용)
# 첫·마지막 장면의 움직이는 오구는 힉스필드 컷(clip-s1.mp4 · clip-s6.mp4, 첫 프레임 = make_start.py 의 start-*.png)
import math, pathlib, subprocess, sys
from PIL import Image, ImageDraw, ImageFilter

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
CHROME = r'C:\Program Files\Google\Chrome\Application\chrome.exe'
W, H, FPS = 1080, 1920, 30
PLATES = ['s1', 't58', 't59', 's2', 's3', 's4', 's5', 's6']

# ── 재료 ─────────────────────────────────────────────
def render_plates():
    url = (HERE / 'plates.html').as_uri()
    for n in PLATES:
        subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
                        '--default-background-color=00000000', '--window-size=1080,1920', '--virtual-time-budget=4000',
                        f'--screenshot={HERE / f"plate-{n}.png"}', f'{url}?n={n}'],
                       check=True, capture_output=True, timeout=60)

def background():
    bg = Image.new('RGB', (W, H))
    d = ImageDraw.Draw(bg)
    top, mid, bot = (255, 252, 246), (255, 243, 226), (255, 217, 181)
    for y in range(H):
        t = y / H
        c = [round(top[i] + (mid[i] - top[i]) * t / .7) if t < .7 else round(mid[i] + (bot[i] - mid[i]) * (t - .7) / .3) for i in range(3)]
        d.line((0, y, W, y), fill=tuple(c))
    return bg.convert('RGBA')

def card(path, width, radius=40):
    """캡처를 흰 둥근 액자 + 그림자로 (카드뉴스와 같은 모양)"""
    im = Image.open(path).convert('RGB')
    im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    pad = 60
    out = Image.new('RGBA', (im.width + pad * 2, im.height + pad * 2), (0, 0, 0, 0))
    sh = Image.new('L', out.size, 0)
    ImageDraw.Draw(sh).rounded_rectangle((pad, pad + 22, pad + im.width, pad + im.height + 22), radius, fill=70)
    out.paste(Image.new('RGBA', out.size, (150, 80, 20, 255)), (0, 0), sh.filter(ImageFilter.GaussianBlur(26)))
    m = Image.new('L', im.size, 0); ImageDraw.Draw(m).rounded_rectangle((0, 0, im.width - 1, im.height - 1), radius, fill=255)
    out.paste(im, (pad, pad), m)
    ImageDraw.Draw(out).rounded_rectangle((pad, pad, pad + im.width - 1, pad + im.height - 1), radius, outline=(243, 225, 207), width=3)
    return out

# ── 움직임 ───────────────────────────────────────────
def clip_frames(path):
    """mp4 → 1080×1920 RGBA 프레임 목록 (30fps)"""
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', str(path), '-vf', f'fps={FPS},scale={W}:{H}',
                          '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], check=True, capture_output=True).stdout
    n = W * H * 3
    return [Image.frombytes('RGB', (W, H), raw[i:i + n]).convert('RGBA') for i in range(0, len(raw) - n + 1, n)]

def cutout_clip(frames, src_c, dst_c, scale):
    """힉스필드가 오구를 확대해 버린 컷 → 오구만 오려(배경과 30 이상 다른 칸 + 가장자리와 이어지지 않은 칸) 줄여서 제자리에.
    src_c 는 컷 첫 프레임의 오구 중심, dst_c 는 릴스에서의 중심."""
    import numpy as np
    from scipy.ndimage import binary_fill_holes
    out = []
    for fr in frames:
        a = np.asarray(fr.convert('RGB')).astype(int)
        bg = np.median(np.concatenate([a[:, :20], a[:, -20:]], 1), 1)[:, None, :]   # 줄마다 배경색
        fg = binary_fill_holes(np.abs(a - bg).sum(2) > 30)                     # 흰 얼굴은 테두리 안이라 메워진다
        m = Image.fromarray((fg * 255).astype('uint8')).filter(ImageFilter.GaussianBlur(1.5))
        im = fr.convert('RGB').copy(); im.putalpha(m)
        im = im.resize((round(W * scale), round(H * scale)), Image.LANCZOS)
        out.append((im, (round(dst_c[0] - src_c[0] * scale), round(dst_c[1] - src_c[1] * scale))))
    return out

def clamp(x): return max(0.0, min(1.0, x))
def ease_out(x): x = clamp(x); return 1 - (1 - x) ** 3
def ease_back(x, s=1.6):
    x = clamp(x); x -= 1; return x * x * ((s + 1) * x + s) + 1

def put(frame, img, cx, cy, scale=1.0, alpha=1.0, rot=0.0):
    """img 의 가운데를 (cx, cy) 에 놓는다"""
    if alpha <= 0.01 or scale <= 0.01: return
    if scale != 1.0:
        img = img.resize((max(1, round(img.width * scale)), max(1, round(img.height * scale))), Image.BILINEAR)
    if rot: img = img.rotate(rot, resample=Image.BICUBIC, expand=True)
    if alpha < 1.0:
        a = img.getchannel('A').point(lambda v: round(v * alpha)); img = img.copy(); img.putalpha(a)
    frame.alpha_composite(img, (round(cx - img.width / 2), round(cy - img.height / 2)))

def plate(frame, P, name, t, start):
    """글자판: 0.4초 동안 아래에서 40px 올라오며 나타난다"""
    k = ease_out((t - start) / .4)
    if k <= 0: return
    img = P[name]
    if k < 1:
        img = img.copy(); img.putalpha(img.getchannel('A').point(lambda v: round(v * k)))
    frame.alpha_composite(img, (0, round(40 * (1 - k))))

# ── 장면 (시작, 끝, 그리기) ───────────────────────────
def scenes(P, A):
    ogu, C1, C6 = A['ogu'], A['c1'], A['c6']
    def clip(f, C, t):                              # 오구 컷을 배경째 깐다 (첫 프레임 = 정지 오구와 같은 그림)
        f.paste(C[min(len(C) - 1, round(t * FPS))], (0, 0))
    def s1(f, t):                                   # 0~4초: 훅 — 10:58 → 10:59, 오구 튀어나와 움직임
        if t >= 2.1:
            im, xy = C1[min(len(C1) - 1, round((t - 2.1) * FPS))]; f.alpha_composite(im, xy)
        else:
            k = ease_back((t - 1.6) / .5)
            put(f, ogu, W / 2, 1480, 0.62 * k, clamp((t - 1.6) / .2))
        plate(f, P, 's1', t, 0.1)
        if t < 1.5: plate(f, P, 't58', t, 0.3)
        else:
            k = ease_back((t - 1.5) / .35, 2.2)
            put(f, P['t59'], W / 2, H / 2 + 60 * (1 - k), 0.8 + 0.2 * k, clamp((t - 1.5) / .2))
    def s2(f, t):                                   # 3~6.5초: 59분 알람
        plate(f, P, 's2', t, 0)
        k = ease_back((t - .2) / .6)
        put(f, A['alarm'], W / 2, 1120 + 260 * (1 - k), 1.0 + .03 * t / 3.5, clamp((t - .2) / .3))
        put(f, A['ogu_s'], 930, 1530 + 8 * math.sin(t * 5), ease_back((t - .8) / .4), clamp((t - .8) / .2))
    def s3(f, t):                                   # 6.5~10초: 달력 + 커스텀 알람
        plate(f, P, 's3', t, 0)
        k1 = ease_back((t - .2) / .6); k2 = ease_back((t - .7) / .6)
        put(f, A['cal'], 360 - 500 * (1 - k1), 1110, 1.0, clamp((t - .2) / .3), rot=3)
        put(f, A['custom'], 720 + 500 * (1 - k2), 1250, 1.0, clamp((t - .7) / .3), rot=-3)
    def s4(f, t):                                   # 10~13초: AI
        plate(f, P, 's4', t, 0)
        k = ease_back((t - .2) / .6)
        put(f, A['ai'], W / 2, 1100 + 260 * (1 - k), 1.0 + .03 * t / 3, clamp((t - .2) / .3))
        put(f, A['ogu_s'], 900, 1460 + 8 * math.sin(t * 5), ease_back((t - .9) / .4), clamp((t - .9) / .2))
    def s5(f, t):                                   # 13~16초: 미션
        k = ease_back((t - .2) / .6)
        put(f, A['mission'], W / 2, 960 + 200 * (1 - k), 1.0, clamp((t - .2) / .3))
        plate(f, P, 's5', t, 0)
        put(f, A['ogu_s'], W / 2, 1500 + 8 * math.sin(t * 5), ease_back((t - 1.0) / .4), clamp((t - 1.0) / .2))
    def s6(f, t):                                   # 17~20.5초: 마무리
        if t >= .9: clip(f, C6, t - .9)
        else: put(f, ogu, W / 2, 980, 0.66 * ease_back((t - .3) / .6), clamp((t - .3) / .2))
        plate(f, P, 's6', t, 0)
    return [(0, 4.0, s1), (4.0, 7.5, s2), (7.5, 11.0, s3), (11.0, 14.0, s4), (14.0, 17.0, s5), (17.0, 20.5, s6)]

XF = 0.3                                            # 장면 사이 겹쳐 바뀌는 시간
DUR = 20.5

def frame_at(t, BG, SC, P):
    def draw(s):
        a, b, fn = s; f = BG.copy(); fn(f, t - a); return f
    cur = [s for s in SC if s[0] <= t < s[1]] or [SC[-1]]
    f = draw(cur[0])
    nxt = [s for s in SC if 0 < s[0] - t <= XF]   # 다음 장면이 곧 시작되면 미리 섞는다
    if nxt:
        g = draw(nxt[0]); k = 1 - (nxt[0][0] - t) / XF
        f = Image.blend(f, g, ease_out(k))
    return f.convert('RGB')

def main():
    render_plates()
    P = {n: Image.open(HERE / f'plate-{n}.png').convert('RGBA') for n in PLATES}
    shots = HERE.parent / 'shots'
    ogu = Image.open(ROOT / 'brand/main/ogu-main.png').convert('RGBA')
    A = {'ogu': ogu, 'ogu_s': ogu.resize((230, round(ogu.height * 230 / ogu.width)), Image.LANCZOS),
         'alarm': card(shots / 'alarm-hours.png', 900), 'cal': card(shots / 'calendar.png', 560),
         'custom': card(shots / 'custom-alarms.png', 600), 'ai': card(shots / 'ai-bridge.png', 940),
         'mission': card(shots / 'mission.png', 940),
         'c1': cutout_clip(clip_frames(HERE / 'clip-s1.mp4')[:round(2 * FPS)], (528, 1106), (540, 1480), 0.5), 'c6': clip_frames(HERE / 'clip-s6.mp4')}
    BG, SC = background(), scenes(P, A)

    if '--still' in sys.argv:                       # 장면마다 다 나타난 순간 한 장
        for i, (a, b, _) in enumerate(SC, 1):
            frame_at(b - XF - .05, BG, SC, P).save(HERE / f'preview-{i}.png')
        return

    out = HERE / 'ogutalk-reel.mp4'
    sound = ROOT / 'public/sounds/ogu.mp3'          # 앱의 실제 "오구" 소리 — 10:59 가 되는 순간과 마지막에
    ff = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error',
        '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
        '-i', str(sound), '-i', str(sound),
        '-filter_complex', '[1:a]adelay=1500|1500[a1];[2:a]adelay=17300|17300[a2];[a1][a2]amix=inputs=2:normalize=0,apad[a]',
        '-map', '0:v', '-map', '[a]', '-shortest',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'medium',
        '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', str(out)], stdin=subprocess.PIPE)
    for i in range(round(DUR * FPS)):
        ff.stdin.write(frame_at(i / FPS, BG, SC, P).tobytes())
    ff.stdin.close(); ff.wait()
    print(out.name, 'ok' if ff.returncode == 0 else f'ffmpeg 실패 {ff.returncode}')

if __name__ == '__main__':
    main()
