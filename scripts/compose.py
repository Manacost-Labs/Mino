"""Composite the original assets and project the in-game Windfury mesh."""

import math

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont, ImageOps

from .assets import SOURCES

SCALE = 2
SIZE = (300 * SCALE, 350 * SCALE)


def sprite(cache, name):
    with Image.open(cache / "sprites" / f"{name}.png") as image:
        return image.convert("RGBA")


def portrait_mask(frame):
    # The hole in the supplied texture defines the original aperture.
    alpha = frame.getchannel("A").point(lambda value: 255 if value > 145 else 0)
    ImageDraw.floodfill(alpha, (150, 160), 128)
    mask = alpha.point(lambda value: 255 if value == 128 else 0)
    bounds = mask.getbbox()
    if bounds is None or not 60 < bounds[0] < 80:
        raise ValueError(f"Unexpected portrait frame aperture: {bounds}")
    return mask


def load_art(cache, card):
    with Image.open(cache / "art" / f"{card}.webp") as source:
        image = source.convert("RGB")
    pixels = np.asarray(image)
    blank = np.min(pixels, axis=2) >= 244
    left, top = 0, 0
    right, bottom = image.size
    while left < 100 and blank[:, left].mean() > 0.94:
        left += 1
    while right > image.width - 100 and blank[:, right - 1].mean() > 0.94:
        right -= 1
    while top < 60 and blank[top, :].mean() > 0.94:
        top += 1
    while bottom > image.height - 60 and blank[bottom - 1, :].mean() > 0.94:
        bottom -= 1
    return image.crop((left, top, right, bottom)).convert("RGBA")


def render_mesh_wind(cache):
    vertices, uv, faces = [], [], []
    for line in (cache / "client" / "wind-curl.obj").read_text(encoding="utf-8").splitlines():
        if line.startswith("v "):
            vertices.append([float(x) for x in line.split()[1:]])
        elif line.startswith("vt "):
            uv.append([float(x) for x in line.split()[1:]])
        elif line.startswith("f "):
            faces.append([[int(i)-1 for i in v.split("/")[:2]] for v in line.split()[1:]])
    verts = np.asarray(vertices)
    coords = np.asarray(uv)
    with Image.open(cache / "client" / "wind1.png") as image:
        texture = np.asarray(image.convert("L"))
    layer = np.zeros(SIZE[::-1], dtype=np.float64)
    projection = np.column_stack((verts[:, 0], -verts[:, 2] - 0.30 * verts[:, 1]))
    for turn, offset, opacity in ((-0.31, (-0.045, -0.07), 0.90), (math.pi - 0.31, (0.03, 0.11), 0.68)):
        rotation = np.array(((math.cos(turn), -math.sin(turn)), (math.sin(turn), math.cos(turn))))
        points = ((projection @ rotation.T + offset) * (92, 113) + (150, 156)) * SCALE
        for face in faces:
            triplet = points[[pair[0] for pair in face]]
            uv_triplet = coords[[pair[1] for pair in face]]
            l, t = np.maximum(0, np.floor(triplet.min(axis=0)).astype(int))
            r, b = np.minimum(SIZE, np.ceil(triplet.max(axis=0)).astype(int) + 1)
            if l >= r or t >= b:
                continue
            basis = (triplet[1:] - triplet[0]).T
            if abs(np.linalg.det(basis)) < 0.01:
                continue
            y, x = np.mgrid[t:b, l:r]
            rel = np.stack((x + 0.5 - triplet[0, 0], y + 0.5 - triplet[0, 1]), axis=-1)
            weights = rel @ np.linalg.inv(basis).T
            inside = (weights >= 0).all(axis=-1) & (weights.sum(axis=-1) <= 1)
            uvs = uv_triplet[0] + weights @ (uv_triplet[1:] - uv_triplet[0])
            sample_x = ((uvs[..., 0] % 1) * (texture.shape[1] - 1)).astype(int)
            sample_y = ((1 - np.clip(uvs[..., 1], 0, 1)) * (texture.shape[0] - 1)).astype(int)
            patch = layer[t:b, l:r]
            np.maximum(patch, inside * texture[sample_y, sample_x] * opacity, out=patch)
    wind = Image.new("RGBA", SIZE, (255, 255, 255))
    wind.putalpha(Image.fromarray(np.uint8(layer)))
    return wind


def apply(layer, asset):
    layer.alpha_composite(asset.resize(SIZE, Image.Resampling.LANCZOS))


def assemble(cache, card, wind, font):
    flags = card["effects"]
    attack, health = map(stat_label, card["stats"])
    layer = Image.new("RGBA", SIZE)
    if "taunt" in flags:
        apply(layer, sprite(cache, "inplay_minion_taunt_premium" if "gold" in flags else "inplay_minion_taunt"))
    frame = sprite(cache, "inplay_minion" + ("_premium" if "gold" in flags else ""))
    mask = portrait_mask(frame)
    left, top, right, bottom = mask.getbbox()
    # Extend color under the solid rim so the original antialiasing has no gaps.
    margin = 3
    area = (SCALE * (right - left + margin * 2), SCALE * (bottom - top + margin * 2))
    crop = ImageOps.fit(load_art(cache, card["id"]), area, Image.Resampling.LANCZOS, centering=(0.50, 0.46))
    portrait = Image.new("RGBA", SIZE)
    portrait.paste(crop, ((left - margin) * SCALE, (top - margin) * SCALE))
    mask = mask.filter(ImageFilter.MaxFilter(5)).resize(SIZE, Image.Resampling.LANCZOS)
    portrait.putalpha(ImageChops.multiply(portrait.getchannel("A"), mask))
    layer.alpha_composite(portrait)
    apply(layer, frame)
    for key, name in SOURCES["layers"].items():
        if key not in flags:
            continue
        if key == "wind":
            layer.alpha_composite(wind)
        elif key == "reborn":
            with Image.open(cache / "client" / "reborn.png") as overlay:
                layer.alpha_composite(overlay)
        else:
            if key == "legendary" and "gold" in flags:
                name += "_premium"
            apply(layer, sprite(cache, name))

    if font is None:  # Export the frame and portrait without dynamic stats.
        return layer
    layout = SOURCES["stats"]
    for index, (cx, cy) in enumerate(layout["centers"]):
        stat = (attack, health)[index]
        raw, base = card["stats"][index], card["baseStats"][index]
        damaged = index == 1 and raw < card.get("maxHealth", base)
        color = "#ff2424" if damaged else "#00ef00" if raw > base else "#ffffff"
        # Fit the visible ink, including the outline and any decimal comma.
        stroke = 3 * SCALE
        left, top, right, bottom = font.getbbox(stat, stroke_width=stroke)
        label = Image.new("RGBA", (right - left, bottom - top))
        ImageDraw.Draw(label).text((-left, -top), stat, fill=color, font=font,
                                   stroke_width=stroke, stroke_fill="#0e120d")
        label = label.crop(label.getbbox())
        size = min(label.width, layout["maxWidth"] * SCALE), min(label.height, layout["maxHeight"] * SCALE)
        label = label.resize(size, Image.Resampling.LANCZOS)
        layer.alpha_composite(label, (cx * SCALE - label.width // 2, cy * SCALE - label.height // 2))
    return layer


def stat_label(value):
    if value < 1000:
        return str(value)
    return f"{value / 1000:.1f}".removesuffix(".0").replace(".", ",") + "k"


def compose(cache, cards):
    font = cache / "client" / "Belwe.ttf"
    family = ImageFont.truetype(font, SOURCES["stats"]["fontSize"] * SCALE)
    wind = render_mesh_wind(cache) if any("wind" in card["effects"] for card in cards) else None
    return [assemble(cache, card, wind, family) for card in cards]


def lineup(portraits):
    stride = 263 * SCALE
    result = Image.new("RGBA", ((len(portraits) - 1) * stride + SIZE[0], SIZE[1]))
    for index, portrait in enumerate(portraits):
        result.alpha_composite(portrait, (index * stride, 0))

    left, top, right, bottom = result.getchannel("A").getbbox()
    padding = 10 * SCALE
    return result.crop((
        max(0, left - padding), max(0, top - padding),
        min(result.width, right + padding), min(result.height, bottom + padding),
    ))
