"""Bake the client Reborn textures at a fixed phase for both portrait renderers."""

from pathlib import Path

import numpy as np
from PIL import Image


TEXTURES = {
    "RebornMinionGlow": "initial_base_global-8411aad9-texture-26.unity3d",
    "RebornMinionGlow_Underlay": "initial_base_global-8411aad9-texture-26.unity3d",
    "cloudsWithMotes6": "essential_base_global-texture-1.unity3d",
}
MATERIAL_BUNDLE = "initial_base_global-75c96a85-material-5.unity3d"


def bake_reborn(cache: Path, edge, interior, underlay):
    """Approximate the additive Unity passes in a transparent, straight-alpha PNG."""
    def channel(name, band):
        with Image.open(cache / (name + ".png")) as texture:
            return np.asarray(texture.getchannel(band), dtype=np.float32) / 255

    def color(material, key):
        value = dict(material.m_SavedProperties.m_Colors)[key]
        return np.array([value.r, value.g, value.b], dtype=np.float32)

    glow = channel("RebornMinionGlow", "A") * channel("RebornMinionGlow", "R")
    base = channel("RebornMinionGlow_Underlay", "R")
    clouds = channel("cloudsWithMotes6", "R")
    if glow.shape != base.shape:
        raise ValueError("Reborn glow and underlay sizes disagree")

    # Scroll is frozen at t=0. Sample the tiling from FX_Reborn_EdgeGlow.
    fx = dict(edge.m_SavedProperties.m_Floats)
    h, w = glow.shape
    u = (np.arange(w) * fx["_FxScaleX"] * clouds.shape[1] / w).astype(int) % clouds.shape[1]
    v = (np.arange(h) * fx["_FxScaleY"] * clouds.shape[0] / h).astype(int) % clouds.shape[0]
    noise = clouds[np.ix_(v, u)]
    light = np.clip(glow * noise * fx["_FxIntensity"] * .65, 0, 1)
    tint = color(interior, "_FresnelColor")
    dark = color(underlay, "_TintColor")
    # Keep partially transparent cracks visible on both dark and light portraits.
    rgb = dark + (tint - dark) * np.clip(.38 + np.sqrt(light[..., None]), 0, 1)
    rgb += .45 * light[..., None] ** 2
    alpha = 1 - (1 - .49 * base) * (1 - .76 * light)
    rgba = np.dstack((rgb, alpha))
    mask = Image.fromarray(np.uint8(np.clip(rgba, 0, 1) * 255))
    # Align the visible oval inside the padded square texture to the 300×350 frame.
    result = Image.new("RGBA", (600, 700))
    result.paste(mask.resize((700, 700), Image.Resampling.LANCZOS), (-50, -12))
    # The Joust frame contains both stat badges. Feather the glow behind them.
    y, x = np.ogrid[:700, :600]
    opacity = np.asarray(result.getchannel("A"), dtype=np.float32)
    for cx, cy, rx, ry in [(89, 242, 28, 27), (212, 239, 23, 31)]:
        radius = np.hypot((x / 2 - cx) / rx, (y / 2 - cy) / ry)
        opacity *= np.clip((radius - .78) / .55, 0, 1)
    result.putalpha(Image.fromarray(opacity.astype(np.uint8)))
    result.save(cache / "reborn.png")
