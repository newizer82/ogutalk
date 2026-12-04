# cards.html 의 7장을 1080×1350 PNG 로 뽑는다 (크롬 헤드리스).  python docs/insta-2026-12/render.py
import pathlib, subprocess

CHROME = r'C:\Program Files\Google\Chrome\Application\chrome.exe'
here = pathlib.Path(__file__).resolve().parent
url = (here / 'cards.html').as_uri()

for n in range(1, 8):
    out = here / f'card-{n}.png'
    subprocess.run([
        CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
        '--window-size=1080,1350', '--virtual-time-budget=4000', '--allow-file-access-from-files',
        f'--screenshot={out}', f'{url}?n={n}',
    ], check=True, capture_output=True, timeout=60)
    print(out.name)
