"""Generate the shared static Reborn overlay in portrait coordinates."""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


def overlay():
    y, x = np.mgrid[0:700, 0:600] / 2
    dx, dy = (x - 150) / 94, (y - 166) / 128
    r = np.hypot(dx, dy)
    angle = np.arctan2(dy, dx)
    pulse = .85 + .15 * np.cos(7 * angle)
    rim = np.exp(-((r - .99) / .043) ** 2)
    haze = np.exp(-((r - .96) / .16) ** 2)
    inside = np.clip((1 - r) * 20, 0, 1)
    alpha = np.clip((.65 * rim + .63 * haze) * pulse + .19 * inside, 0, 1)
    pixels = np.stack((35 + 117 * rim, 181 + 74 * rim, 255 + 0 * r, 255 * alpha), axis=-1)
    image = Image.fromarray(pixels.astype('uint8'))
    cracks = Image.new("RGBA", image.size)
    draw = ImageDraw.Draw(cracks)
    for line in [
        [(73, 92), (98, 115), (109, 145), (141, 156), (154, 180)],
        [(109, 145), (99, 167), (81, 183)],
        [(184, 48), (181, 79), (195, 110), (189, 134)],
        [(195, 110), (222, 102)],
        [(238, 197), (202, 180), (185, 192), (154, 180), (131, 203), (130, 219), (105, 259)],
        [(185, 192), (191, 224), (211, 251)],
        [(131, 203), (111, 199)],
    ]:
        for i, (a, b) in enumerate(zip(line, line[1:])):
            draw.line([tuple(2 * v for v in pt) for pt in (a, b)], (190, 255, 255, 175), max(1, 5 - i))
    image.alpha_composite(cracks.filter(ImageFilter.GaussianBlur(5)))
    image.alpha_composite(cracks.filter(ImageFilter.GaussianBlur(1)))
    return image


if __name__ == "__main__":
    overlay().save(Path(__file__).with_name("reborn.png"), optimize=True)
