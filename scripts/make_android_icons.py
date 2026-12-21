"""Builds the Android launcher icons from resources/kyu-icon.jpg (the Kilele tuition block).

Run from the repo root after `cap add android`:  python3 scripts/make_android_icons.py
"""
import pathlib
import sys

from PIL import Image, ImageDraw

SOURCE = pathlib.Path('resources/kyu-icon.jpg')
RES = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'android/app/src/main/res')
SIZES = {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}

source = Image.open(SOURCE).convert('RGB')
side = min(source.size)
square = source.crop((0, 0, side, side))  # left side: the building

for density, size in SIZES.items():
    folder = RES / f'mipmap-{density}'
    folder.mkdir(parents=True, exist_ok=True)
    icon = square.resize((size, size), Image.LANCZOS)
    icon.save(folder / 'ic_launcher.png')
    icon.save(folder / 'ic_launcher_foreground.png')
    mask = Image.new('L', (size * 4, size * 4), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, size * 4 - 1, size * 4 - 1), fill=255)
    mask = mask.resize((size, size), Image.LANCZOS)
    round_icon = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    round_icon.paste(icon, (0, 0), mask)
    round_icon.save(folder / 'ic_launcher_round.png')

# Newer Android versions prefer the adaptive-icon XML, which would hide these photos; remove it
# so the photo icon is used on every Android version.
for xml in (RES / 'mipmap-anydpi-v26').glob('ic_launcher*.xml'):
    xml.unlink()
print('Android icons written to', RES)
