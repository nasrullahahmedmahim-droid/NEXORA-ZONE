"""Generate small deterministic educational fixtures locally. Requires Pillow."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

out = Path("tests/fixtures/nvie")
out.mkdir(parents=True, exist_ok=True)
font = ImageFont.load_default(size=26)

def canvas():
    image = Image.new("RGB", (900, 600), "white")
    return image, ImageDraw.Draw(image)

image, draw = canvas()
draw.text((60, 60), "Solve 2x + 3 = 11", fill="black", font=font)
draw.text((60, 130), "2x = 8", fill="black", font=font)
draw.text((60, 200), "x = 4", fill="black", font=font)
image.save(out / "equation.png")
image.resize((120, 80)).filter(ImageFilter.GaussianBlur(2)).save(out / "blurry.png")

image, draw = canvas()
draw.line([(140, 80), (140, 480), (800, 480)], fill="black", width=4)
for y, value in [(480, "0"), (380, "10"), (280, "20"), (180, "30")]:
    draw.text((65, y-15), value, fill="black", font=font)
for x, top, label in [(220, 380, "A"), (400, 280, "B"), (580, 180, "C")]:
    draw.rectangle((x, top, x+90, 477), outline="black", width=4)
    draw.text((x+30, 490), label, fill="black", font=font)
draw.text((160, 25), "Sales", fill="black", font=font)
image.save(out / "bars.png")
