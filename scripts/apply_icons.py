"""Заменяет иконки PhantomZaiq на готовый арт пользователя.

Запуск: python scripts/apply_icons.py [путь к 1024x1024 png]
"""
import os
import sys
from pathlib import Path
from PIL import Image, ImageEnhance, ImageOps

FORK = Path(__file__).resolve().parent.parent
ASSETS = FORK / "resources" / "assets"
RENDERER_ASSETS = FORK / "app-extracted" / "dist" / "renderer" / "assets"
LOGO_MARK = RENDERER_ASSETS / "logo-mark-B9eUfk3-.png"

ART = Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("PZ_ICON_ART", ""))
if not str(ART) or not ART.is_file():
    raise SystemExit("Укажите путь к PNG 1024x1024: python scripts/apply_icons.py <файл> (или переменная PZ_ICON_ART)")


def save_png(img, path, size):
    path.parent.mkdir(parents=True, exist_ok=True)
    img.resize((size, size), Image.LANCZOS).save(path, "PNG")


def save_ico(img, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    base = img.resize((256, 256), Image.LANCZOS)
    base.save(
        path,
        format="ICO",
        sizes=[(16, 16), (20, 20), (24, 24), (32, 32), (40, 40), (48, 48), (64, 64), (128, 128), (256, 256)],
    )


def main():
    art = Image.open(ART).convert("RGBA")
    if art.size != (1024, 1024):
        art = ImageOps.contain(art, (1024, 1024), Image.LANCZOS)

    save_png(art, ASSETS / "icon.png", 512)
    save_ico(art, ASSETS / "icon.ico")
    save_png(art, ASSETS / "tray.png", 64)

    off = ImageOps.grayscale(art).convert("RGBA")
    off = ImageEnhance.Brightness(off).enhance(0.62)
    save_png(off, ASSETS / "tray-off.png", 64)

    save_png(art, LOGO_MARK, 256)

    installed_assets = Path(os.environ.get("PZ_INSTALLED_DIR", Path.home() / "Desktop" / "Zaiq")) / "resources" / "assets"
    if installed_assets.exists():
        save_png(art, installed_assets / "icon.png", 512)
        save_ico(art, installed_assets / "icon.ico")
        save_png(art, installed_assets / "tray.png", 64)
        save_png(off, installed_assets / "tray-off.png", 64)
        save_ico(art, installed_assets.parent.parent / "Zaiq.ico")
        save_ico(art, installed_assets.parent.parent / "PhantomZaiq.ico")
    print("icons replaced from", ART)


if __name__ == "__main__":
    main()
