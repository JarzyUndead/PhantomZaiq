"""Compose the installer artwork from the project's original icon, at 2x DPI."""
from math import sin, pi
from pathlib import Path
from random import Random
from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
S = 4
W, H = 352 * S, 540 * S


def disc(draw, x, y, radius, color):
    draw.ellipse(((x-radius)*S, (y-radius)*S, (x+radius)*S, (y+radius)*S), fill=color)


def artwork():
    rng = Random(31)
    dark = Image.new("RGB", (W, H), "#0d0c19")
    for x, y, radius, color in [(70, 0, 100, "#231644"), (192, 196, 132, "#462488"),
                                 (0, 300, 58, "#48228d"), (356, 122, 54, "#6632aa"),
                                 (325, 534, 86, "#1c1441")]:
        light = Image.new("RGB", dark.size)
        disc(ImageDraw.Draw(light), x, y, radius, color)
        dark = ImageChops.add(dark, light.filter(ImageFilter.GaussianBlur(radius * S * .73)))
    stars = ImageDraw.Draw(dark, "RGBA")
    for _ in range(310):
        x, y = rng.randrange(352), rng.randrange(540)
        if y < 338 or x < 42 or x > 310:
            disc(stars, x, y, rng.uniform(.14, .9), (229, 216, 255, rng.randint(55, 205)))
    for radius in (135, 146, 174):
        stars.ellipse(((176-radius)*S, (190-radius)*S, (176+radius)*S, (190+radius)*S),
                      outline=(208, 186, 255, 54), width=2)
    for i in range(26):
        line = []
        for x in range(0, W+4, 4):
            u = x / W
            y = 247 - 68*u + 32*sin(u*pi*2.7 + i*.027) + (i-12)*2.1*sin(u*6+1.6)
            line.append((x, int(y*S)))
        stars.line(line, (201, 168, 255, 44 + int(55 * (i/25)**3)), 2)

    # Feather away the icon's original square frame, retaining its fine wisps.
    ghost = Image.open(ROOT / "resources/assets/icon.png").convert("RGB")
    mask = Image.new("L", ghost.size)
    ImageDraw.Draw(mask).rounded_rectangle((60, 58, 454, 449), radius=87, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(12))
    ghost = Image.composite(ghost, Image.new("RGB", ghost.size), mask)
    ghost = ghost.crop((38, 38, 474, 474)).resize((252*S, 252*S), Image.Resampling.LANCZOS)
    layer = Image.new("RGB", dark.size)
    layer.paste(ghost, (50*S, 64*S))
    shade = Image.new("L", dark.size)
    disc(ImageDraw.Draw(shade), 176, 190, 110, 228)
    dark = Image.composite(Image.new("RGB", dark.size, "#080418"), dark, shade.filter(ImageFilter.GaussianBlur(18*S)))
    dark = ImageChops.screen(dark, layer)
    for x, y, r in [(52, 94, 4), (271, 79, 2), (303, 261, 5), (89, 306, 3), (310, 32, 2)]:
        light = Image.new("RGB", (30*S, 30*S))
        disc(ImageDraw.Draw(light), 15, 15, r, "#b46aff")
        box = ((x-15)*S, (y-15)*S, (x+15)*S, (y+15)*S)
        dark.paste(ImageChops.screen(dark.crop(box), light.filter(ImageFilter.GaussianBlur(r*S))), box)
        draw = ImageDraw.Draw(dark)
        draw.line(((x-r)*S, y*S, (x+r)*S, y*S), "#eadbff", 3)
        draw.line((x*S, (y-r)*S, x*S, (y+r)*S), "#eadbff", 3)
        disc(draw, x, y, 1, "white")
    return dark.resize((W//2, H//2), Image.Resampling.LANCZOS)


if __name__ == "__main__":
    stage = ROOT / "installer/stage"
    stage.mkdir(exist_ok=True)
    artwork().save(stage / "art.png")
