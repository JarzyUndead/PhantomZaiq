"""Генерирует баннеры и превью для GitHub-репозитория PhantomZaiq."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops

FORK = Path(__file__).resolve().parent.parent
DOCS = FORK / "docs"
DOCS.mkdir(exist_ok=True)
ART = FORK / "resources" / "assets" / "icon.png"
FONT_BOLD = r"C:\Windows\Fonts\segoeuib.ttf"
FONT_SEMI = r"C:\Windows\Fonts\seguisb.ttf"
FONT_REG = r"C:\Windows\Fonts\segoeui.ttf"


def font(path, size):
    for p in (path, FONT_BOLD, FONT_REG):
        try:
            return ImageFont.truetype(p, size)
        except Exception:
            continue
    return ImageFont.load_default()


def gradient(w, h, top=(24, 12, 44), bottom=(8, 5, 15)):
    img = Image.new("RGB", (w, h))
    px = img.load()
    for y in range(h):
        t = y / max(1, h - 1)
        c = tuple(int(round(top[i] + (bottom[i] - top[i]) * t)) for i in range(3))
        for x in range(w):
            px[x, y] = c
    return img


def glow(img, cx, cy, radius, color=(140, 90, 230), strength=150):
    w, h = img.size
    g = Image.new("RGB", (w, h), (0, 0, 0))
    d = ImageDraw.Draw(g)
    d.ellipse([cx - radius, cy - radius, cx + radius, cy + radius], fill=color)
    g = g.filter(ImageFilter.GaussianBlur(radius * 0.55)).point(lambda p: int(p * strength / 255))
    img.paste(ImageChops.add(img.convert("RGB"), g))


def rounded_art(size, radius_ratio=0.22):
    art = Image.open(ART).convert("RGBA").resize((size, size), Image.LANCZOS)
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * radius_ratio), fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(art, (0, 0), mask)
    return out


def draw_text_spaced(draw, x, y, text, fnt, fill, spacing=0):
    cx = x
    for ch in text:
        draw.text((cx, y), ch, font=fnt, fill=fill)
        box = draw.textbbox((0, 0), ch, font=fnt)
        cx += (box[2] - box[0]) + spacing


def make_banner(path, w, h, scale=1.0):
    img = gradient(w, h).convert("RGBA")
    glow(img, int(w * 0.24), int(h * 0.45), int(h * 0.62), color=(120, 70, 215), strength=175)
    glow(img, int(w * 0.82), int(h * 0.72), int(h * 0.5), color=(90, 50, 175), strength=120)
    # тонкие точки-звёзды
    d = ImageDraw.Draw(img)
    import random
    random.seed(42)
    for _ in range(int(90 * scale)):
        x = random.randint(0, w - 1)
        y = random.randint(0, h - 1)
        r = random.choice([0, 0, 1])
        a = random.randint(40, 120)
        d.ellipse([x - r, y - r, x + r, y + r], fill=(200, 170, 255, a))

    art_size = int(h * 0.66)
    art = rounded_art(art_size)
    ax = int(w * 0.075)
    ay = (h - art_size) // 2
    img.alpha_composite(art, (ax, ay))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([ax, ay, ax + art_size - 1, ay + art_size - 1], radius=int(art_size * 0.22), outline=(160, 107, 232, 160), width=2)

    tx = ax + art_size + int(w * 0.045)
    title_size = int(h * 0.17)
    sub_size = int(h * 0.058)
    small_size = int(h * 0.042)
    d.text((tx, int(h * 0.21)), "PhantomZaiq", font=font(FONT_BOLD, title_size), fill=(248, 246, 255))
    d.text((tx, int(h * 0.46)), "Авто-обход сайтов и игр · Telegram-прокси · Роутер по SSH", font=font(FONT_SEMI, sub_size), fill=(196, 181, 253))
    d.line([(tx, int(h * 0.60)), (w - int(w * 0.06), int(h * 0.60))], fill=(160, 107, 232, 90), width=2)
    d.text((tx, int(h * 0.67)), "fork by JarzyUndead  ·  github.com/JarzyUndead", font=font(FONT_REG, small_size), fill=(203, 213, 225))
    d.text((tx, int(h * 0.79)), "на базе оригинального Zaiq — Andrey Morozov (andmz)", font=font(FONT_REG, small_size - 2), fill=(148, 136, 174))
    img.convert("RGB").save(path, "PNG")


def make_installer_preview():
    import shutil
    import subprocess
    subprocess.run(["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
                    str(FORK / "scripts/build-wizard.ps1"), "-PreviewOnly"], check=True)
    shutil.copyfile(FORK / "installer/stage/installer-preview.png", DOCS / "installer-preview.png")


def main():
    make_banner(DOCS / "banner.png", 1280, 420, scale=1.0)
    make_banner(DOCS / "social-preview.png", 1280, 640, scale=1.15)
    make_installer_preview()
    print("docs assets generated")


if __name__ == "__main__":
    main()
