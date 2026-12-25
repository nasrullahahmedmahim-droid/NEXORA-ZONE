"""Generate synthetic lever and handwritten-style equation evaluation images."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent.parent / 'tests/fixtures/study-vision'


def font(name, size):
    try:
        return ImageFont.truetype('C:/Windows/Fonts/' + name, size)
    except OSError:
        return ImageFont.load_default(size=size)


image = Image.new('RGB', (1100, 650), 'white')
d = ImageDraw.Draw(image)
label = font('arial.ttf', 35)
d.text((45, 25), 'Lever in equilibrium', font=font('arial.ttf', 42), fill='black')
d.line([(130, 300), (950, 300)], fill='#173b70', width=14)
d.polygon([(470, 310), (420, 410), (520, 410)], fill='#a9bacb', outline='black', width=4)
d.line([(395, 420), (545, 420)], fill='black', width=5)
for x, text in [(200, '120 N'), (830, 'F')]:
    d.line([(x, 160), (x, 285)], fill='#b21e22', width=6)
    d.polygon([(x, 295), (x-13, 272), (x+13, 272)], fill='#b21e22')
    d.text((x-35, 110), text, font=label, fill='black')
for start, end, y, text in [(200, 470, 490, '0.5 m'), (470, 830, 565, '1.5 m')]:
    d.line([(start, y), (end, y)], fill='black', width=3)
    for x in (start, end):
        d.line([(x, y-12), (x, y+12)], fill='black', width=3)
    d.text(((start+end)//2-45, y+5), text, font=label, fill='black')
image.save(OUT / 'drawn-lever.png')

image = Image.new('RGB', (900, 340), 'white')
d = ImageDraw.Draw(image)
d.text((80, 100), '3x + 7 = 22', font=font('segoepr.ttf', 76), fill='#153a76')
image.save(OUT / 'handwriting-style-equation.png')
