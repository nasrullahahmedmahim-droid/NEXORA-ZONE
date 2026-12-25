"""Draw a synthetic geometry test image using the existing NVIE Pillow dependency."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

image = Image.new('RGB', (1000, 760), 'white')
draw = ImageDraw.Draw(image)
try:
    font = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 36)
except OSError:
    font = ImageFont.load_default(size=36)
points = [(250, 130), (250, 590), (770, 590)]
draw.line(points + [points[0]], fill='#174a85', width=7, joint='curve')
draw.line([(250, 550), (290, 550), (290, 590)], fill='#174a85', width=5)
draw.text((175, 335), '3 cm', font=font, fill='black')
draw.text((450, 615), '4 cm', font=font, fill='black')
draw.text((540, 305), 'x', font=font, fill='black')
draw.text((210, 75), 'A', font=font, fill='black')
draw.text((200, 595), 'B', font=font, fill='black')
draw.text((785, 585), 'C', font=font, fill='black')
target = Path(__file__).resolve().parent.parent / 'tests/fixtures/study-vision/drawn-triangle.png'
image.save(target)
print(target)
