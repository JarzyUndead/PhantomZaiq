"""Генерирует графику и лицензию для установщика PhantomZaiq (фиолетовый стиль)."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops

FORK = Path(__file__).resolve().parent.parent
OUT = FORK / "installer"
OUT.mkdir(exist_ok=True)
ART = FORK / "resources" / "assets" / "icon.png"
if not ART.exists():
    ART = FORK / "app-extracted" / "dist" / "renderer" / "assets" / "logo-mark-B9eUfk3-.png"

FONT_BOLD = r"C:\Windows\Fonts\segoeuib.ttf"
FONT_REG = r"C:\Windows\Fonts\segoeui.ttf"
FONT_SEMI = r"C:\Windows\Fonts\seguisb.ttf"


def font(path, size):
    for p in (path, FONT_BOLD, FONT_REG):
        try:
            return ImageFont.truetype(p, size)
        except Exception:
            continue
    return ImageFont.load_default()


def lerp(a, b, t):
    return int(round(a + (b - a) * t))


def gradient_bg(w, h, top=(26, 15, 46), bottom=(8, 5, 15)):
    img = Image.new("RGB", (w, h))
    px = img.load()
    for y in range(h):
        t = y / max(1, h - 1)
        c = tuple(lerp(top[i], bottom[i], t) for i in range(3))
        for x in range(w):
            px[x, y] = c
    return img


def add_glow(img, cx, cy, radius, color=(160, 107, 232), strength=70):
    w, h = img.size
    glow = Image.new("RGB", (w, h), (0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([cx - radius, cy - radius, cx + radius, cy + radius], fill=color)
    glow = glow.filter(ImageFilter.GaussianBlur(radius * 0.55)).point(lambda p: int(p * strength / 255))
    img.paste(ImageChops.add(img.convert("RGB"), glow))


def rounded_art(size, radius_ratio=0.22):
    art = Image.open(ART).convert("RGBA").resize((size, size), Image.LANCZOS)
    mask = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(mask)
    r = int(size * radius_ratio)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=r, fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(art, (0, 0), mask)
    return out


def draw_center(draw, y, text, fnt, fill, width):
    box = draw.textbbox((0, 0), text, font=fnt)
    tw = box[2] - box[0]
    draw.text(((width - tw) // 2, y), text, font=fnt, fill=fill)


def make_welcome():
    w, h = 164, 314
    img = gradient_bg(w, h).convert("RGBA")
    add_glow(img, 82, 86, 90, color=(120, 70, 210), strength=120)
    add_glow(img, 30, 250, 80, color=(80, 45, 150), strength=80)
    art = rounded_art(132)
    img.alpha_composite(art, ((w - 132) // 2, 20))
    draw = ImageDraw.Draw(img)
    # тонкая фиолетовая рамка вокруг арта
    draw.rounded_rectangle([(w - 132) // 2, 20, (w - 132) // 2 + 131, 151], radius=29, outline=(160, 107, 232, 110), width=1)
    draw_center(draw, 170, "PhantomZaiq", font(FONT_BOLD, 17), (245, 243, 255), w)
    draw_center(draw, 197, "авто-обход сайтов и игр", font(FONT_REG, 9), (196, 181, 253), w)
    draw.line([(30, 220), (134, 220)], fill=(160, 107, 232, 90), width=1)
    draw_center(draw, 234, "РАЗРАБОТЧИК ФОРКА", font(FONT_REG, 6), (143, 127, 174), w)
    draw_center(draw, 246, "JarzyUndead", font(FONT_BOLD, 11), (233, 213, 255), w)
    draw_center(draw, 266, "github.com/JarzyUndead", font(FONT_REG, 7), (167, 139, 250), w)
    draw_center(draw, 288, "на базе Zaiq · © Andrey Morozov (andmz)", font(FONT_REG, 6), (130, 116, 158), w)
    img.convert("RGB").save(OUT / "welcome.bmp", "BMP")


def make_header():
    w, h = 150, 57
    img = gradient_bg(w, h, top=(24, 14, 44), bottom=(11, 7, 20)).convert("RGBA")
    add_glow(img, 28, 28, 40, color=(140, 90, 230), strength=110)
    art = rounded_art(44)
    img.alpha_composite(art, (6, (h - 44) // 2))
    draw = ImageDraw.Draw(img)
    draw.text((56, 13), "PhantomZaiq", font=font(FONT_BOLD, 11), fill=(245, 243, 255))
    draw.text((56, 30), "fork by JarzyUndead", font=font(FONT_REG, 7), fill=(196, 181, 253))
    draw.line([(0, h - 1), (w, h - 1)], fill=(160, 107, 232), width=1)
    img.convert("RGB").save(OUT / "header.bmp", "BMP")


def rtf_escape(text):
    out = []
    for ch in text:
        if ch in "\\{}":
            out.append("\\" + ch)
        elif ch == "\n":
            out.append("\\par\n")
        elif ord(ch) < 128:
            out.append(ch)
        else:
            code = ord(ch)
            if code > 32767:
                code -= 65536
            out.append(f"\\u{code}?")
    return "".join(out)


def make_license():
    text = (FORK / "resources" / "assets" / "license.txt").read_text(encoding="utf-8")
    paragraphs = [p.strip() for p in text.replace("\r\n", "\n").split("\n\n") if p.strip()]
    body_parts = []
    for i, p in enumerate(paragraphs):
        esc = rtf_escape(p)
        if i <= 2:
            body_parts.append("{\\b\\fs20 " + esc + "\\par}\\par\n")
        else:
            body_parts.append("{\\fs18 " + esc + "\\par}\\par\n")
    rtf = (
        "{\\rtf1\\ansi\\ansicpg1251\\deff0{\\fonttbl{\\f0\\fnil\\fcharset204 Segoe UI;}}"
        "{\\colortbl;\\red160\\green107\\blue232;\\red226\\green232\\blue240;\\red148\\green163\\blue184;}"
        "\\viewkind4\\uc1\\pard\\cf2\\f0\\fs18\n" + "".join(body_parts) + "}"
    )
    (OUT / "license.rtf").write_text(rtf, encoding="ascii")


def main():
    make_welcome()
    make_header()
    make_license()
    print("installer assets generated in", OUT)


if __name__ == "__main__":
    main()
