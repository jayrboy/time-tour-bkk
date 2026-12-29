"""Rebuild the static A4 artwork on Windows with ReportLab, HarfBuzz and Poppler.
The admin browser adds the QR and clickable link locally for each destination.
"""
import os
import subprocess
from io import BytesIO
from pathlib import Path
from PIL import Image
from reportlab import rl_config
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

ASSETS = Path(__file__).resolve().parent
ROOT = ASSETS.parents[1]
OUT = ROOT / "public" / "print"
OUT.mkdir(parents=True, exist_ok=True)
PDF = OUT / "day-trips.pdf"
FONTS = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"
for face, file in [
    ("Thai", "LeelawUI.ttf"), ("ThaiBold", "LeelaUIb.ttf"),
    ("Sans", "segoeui.ttf"), ("Bold", "segoeuib.ttf"), ("Serif", "georgiai.ttf"),
]:
    pdfmetrics.registerFont(TTFont(face, str(FONTS / file)))

forest, teal, gold, paper, ink = "#083F38", "#00685B", "#FFCD81", "#F1F6F1", "#163A35"
muted, white = "#43615B", "#FFFFFF"
width, height = A4
rl_config.useA85 = False
c = Canvas(str(PDF), pagesize=A4, invariant=True, pageCompression=1)
c.setTitle("TimeTourBKK | Day trips from Bangkok")
c.setAuthor("TimeTourBKK")


# Use a top-left origin for all positions, in PDF points.
def rect(x, top, w, h, fill, curve=0):
    c.setFillColor(HexColor(fill))
    c.roundRect(x, height - top - h, w, h, curve, fill=1, stroke=0)


def label(x, baseline, text, face, size, color, limit=None, center=False):
    line_width = pdfmetrics.stringWidth(text, face, size)
    if limit and line_width > limit:
        size *= limit / line_width
    c.setFillColor(HexColor(color))
    c.setFont(face, size)
    draw = c.drawCentredString if center else c.drawString
    draw(x, height - baseline, text, shaping=face.startswith("Thai"))


def circle(x, y, r, fill):
    c.setFillColor(HexColor(fill))
    c.circle(x, height-y, r, fill=1, stroke=0)


def compass(x, y):
    c.setStrokeColor(HexColor(white))
    c.setLineWidth(1.6)
    c.circle(x, height-y, 11, stroke=1)
    p = c.beginPath()
    p.moveTo(x-6.5, height-y-6.5)
    for dx, dy in [(-2.5, -2.5), (6.5, -6.5), (2.5, 2.5)]:
        p.lineTo(x+dx, height-y-dy)
    p.close()
    c.setFillColor(HexColor(gold))
    c.drawPath(p, fill=1, stroke=0)
    circle(x, y, 1.6, forest)


# The photo and three screens are from TimeTourBKK. Use a JPEG stream for print.
photo_stream = BytesIO()
with Image.open(ROOT / "public" / "hero.webp") as photo:
    photo.save(photo_stream, "JPEG", quality=90)
hero = ImageReader(photo_stream)
photo_w, photo_h = hero.getSize()
photo_height = width * photo_h / photo_w
c.drawImage(hero, 0, height-photo_height, width, photo_height)
c.saveState()
c.setFillColor(HexColor("#002B25"))
c.setFillAlpha(.009)
for stripe in range(110):
    c.rect(0, height-photo_height, 90 + stripe * 3.8, photo_height, fill=1, stroke=0)
c.restoreState()
compass(45, 38)
label(64, 45, "TimeTourBKK", "Bold", 19, white)
rect(34, 84, 38, 3, gold)
label(32, 133, "เที่ยวหนึ่งวันจากกรุงเทพฯ", "ThaiBold", 32, white, 367)
label(34, 165, "Day trips from Bangkok", "Serif", 22, "#FFF0CE")

# Reserve the clean square described by the poster layout in the web app.
for x, dx in [(31, 1), (219, -1)]:
    for top, dy in [(218, 1), (406, -1)]:
        c.setLineWidth(2.5)
        c.setStrokeColor(HexColor(teal))
        c.setLineCap(1)
        c.line(x, height-top, x + 15*dx, height-top)
        c.line(x, height-top, x, height-top - 15*dy)

label(249, 251, "สแกนเพื่อเลือกทริป", "ThaiBold", 26, forest, 316)
label(250, 276, "Scan to explore", "Bold", 17, teal)
label(250, 308, "เปิดกล้องมือถือ เล็งที่ QR แล้วแตะลิงก์", "Thai", 15, ink, 315)
label(250, 328, "Point your camera at the code and tap the link.", "Sans", 12.3, muted, 315)
rect(250, 347, 310, 1, "#D6E2DB")
label(250, 368, "เปิดในเว็บได้เลย ไม่ต้องติดตั้งแอป", "ThaiBold", 14, teal, 315)
label(250, 385, "Opens in your browser. No app needed.", "Sans", 12, muted)

rect(0, 424, width, height-424, paper)
label(31, 458, "วิธีจองรถเหมา", "ThaiBold", 19, forest)
label(181, 457, "How to book a private car", "Bold", 13, teal)
rect(383, 451, width-414, 1, "#BFCEC5")

steps = [
    ("01-tour", "เลือกทัวร์", "Choose a tour",
     "แตะทัวร์เพื่อดูเส้นทาง", "Tap a tour to see the route."),
    ("02-options", "เช็กราคา", "Check the price",
     "เลือกวัน จุดรับ และจำนวนคน", "Set the date, pickup and group size."),
    ("03-contact", "ยืนยันการจอง", "Confirm your booking",
     "กรอกข้อมูลและตรวจยอดก่อนยืนยัน", "Add contact details and review the total."),
]
for n, (file, title, en, th_detail, en_detail) in enumerate(steps):
    x = 31 + n * ((width - 62 - 165) / 2)
    circle(x + 12, 494, 12, teal)
    label(x+12, 498.5, str(n+1), "Bold", 12.8, white, center=True)
    label(x+32, 491, title, "ThaiBold", 14.7, forest, 134)
    label(x+32, 508, en, "Bold", 10.9, muted, 134)
    rect(x, 523, 165, 196, "#173B36", 13)
    rect(x+3, 526, 159, 190, white, 10)
    shot = ImageReader(str(ASSETS / (file+".jpg")))
    w, h = shot.getSize()
    shot_h = 156 * h / w
    c.saveState()
    crop = c.beginPath()
    crop.roundRect(x+3, height-716, 159, 190, 10)
    c.clipPath(crop, stroke=0)
    c.drawImage(shot, x+4.5, height-621-shot_h/2, 156, shot_h)
    c.restoreState()
    label(x+82.5, 743, th_detail, "ThaiBold", 11.6, ink, 170, True)
    label(x+82.5, 760, en_detail, "Sans", 10.5, muted, 169, True)

rect(0, 781, width, height-781, forest)
label(width/2, 805, "ภาพหน้าจอเป็นตัวอย่าง โปรดตรวจสอบวันเดินทางและราคาบนเว็บไซต์ก่อนจอง", "Thai", 11.7, white, width-48, True)
label(width/2, 822, "Sample screens. Check dates and prices on the website before booking.", "Sans", 10.5, "#E1EEE9", width-48, True)
c.showPage()
c.save()
subprocess.run(["pdftoppm", "-singlefile", "-scale-to", "1600", "-jpeg",
                "-jpegopt", "quality=92", str(PDF), str(PDF.with_suffix(""))], check=True)
