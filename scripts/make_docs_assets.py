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
    welcome = Image.open(FORK / "installer" / "welcome.bmp").convert("RGB")
    header = Image.open(FORK / "installer" / "header.bmp").convert("RGB")
    w, h = 920, 520
    img = Image.new("RGB", (w, h), (18, 12, 30))
    glow(img, 200, 260, 320, color=(100, 60, 180), strength=90)
    # «окно» установщика
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([40, 40, w - 40, h - 40], radius=18, fill=(244, 244, 248), outline=(160, 107, 232), width=2)
    d.rectangle([40, 40, w - 40, 78], fill=(28, 18, 46))
    d.text((62, 52), "Установка PhantomZaiq", font=font(FONT_SEMI, 14), fill=(238, 233, 255))
    # левая панель welcome
    img.paste(welcome.resize((164, 314), Image.LANCZOS), (40, 134))
    # шапка справа
    img.paste(header, (w - 40 - 150, 40 + 8))
    # текст-заглушка страницы
    x = 250
    d.text((x, 130), "Установка PhantomZaiq", font=font(FONT_BOLD, 24), fill=(28, 18, 46))
    lines = [
        "PhantomZaiq — форк Zaiq с авто-обходом сайтов и игр,",
        "встроенным Telegram-прокси (TgWsProxy) и управлением",
        "обходом на роутере по SSH.",
        "",
        "• фиолетовая тема и иконка-призрак;",
        "• авто-подбор стратегий обхода (zapret2 v1.0.9);",
        "• встроенный Telegram-прокси TgWsProxy v1.12.0;",
        "• определение роутера и переключение обхода по SSH.",
        "",
        "Разработчик форка: JarzyUndead (github.com/JarzyUndead)",
        "Оригинал: Zaiq — Andrey Morozov (andmz)",
    ]
    y = 185
    for line in lines:
        d.text((x, y), line, font=font(FONT_REG, 14), fill=(55, 48, 72) if line else (55, 48, 72))
        y += 24
    # декоративные кнопки
    d.rounded_rectangle([w - 280, h - 100, w - 180, h - 68], radius=8, fill=(160, 107, 232))
    d.text((w - 263, h - 92), "Далее >", font=font(FONT_SEMI, 13), fill=(255, 255, 255))
    d.rounded_rectangle([w - 168, h - 100, w - 80, h - 68], radius=8, outline=(190, 180, 205), width=1, fill=(250, 250, 252))
    d.text((w - 150, h - 92), "Отмена", font=font(FONT_REG, 13), fill=(60, 52, 80))
    d.text((60, h - 48), "PhantomZaiq Setup · purple edition", font=font(FONT_REG, 11), fill=(120, 108, 148))
    img.save(DOCS / "installer-preview.png", "PNG")


def main():
    make_banner(DOCS / "banner.png", 1280, 420, scale=1.0)
    make_banner(DOCS / "social-preview.png", 1280, 640, scale=1.15)
    make_installer_preview()
    print("docs assets generated")


if __name__ == "__main__":
    main()
