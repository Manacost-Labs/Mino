"""Export local Hearthstone assets once for the standalone renderers."""
import argparse
import json
import re
import shutil
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from scripts.assets import SOURCES, card_path, prepare_assets, extract_client_assets
from scripts.compose import SIZE, assemble, render_mesh_wind, sprite

ROOT = Path(__file__).resolve().parent


def glyphs(cache, out):
    font = ImageFont.truetype(cache / "client/Belwe.ttf", 2 * SOURCES["stats"]["fontSize"])
    for color, fill in (("normal", "#ffffff"), ("buff", "#00ef00"), ("hit", "#ff2424")):
        for char in "0123456789,k":
            image = Image.new("RGBA", (180, 180))
            ImageDraw.Draw(image).text((20, 10), char, font=font, fill=fill,
                                       stroke_width=6, stroke_fill="#0e120d")
            x, y, r, b = image.getbbox()
            image = image.crop((x, y, r, b))
            if char == ",":
                pad = Image.new("RGBA", (image.width, 84))
                pad.paste(image, (0, 84 - image.height))
                image = pad
            if image.height > 84:
                image = image.resize((image.width, 84), Image.Resampling.LANCZOS)
            image.save(out / f"{color}-{char}.png")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--game-dir", type=Path, default=Path("/Applications/Hearthstone"))
    parser.add_argument("--cache", type=Path, default=ROOT / "build/cache")
    parser.add_argument("--cards", type=Path, help="Additional full cards to include in the pack")
    args = parser.parse_args()
    cache = args.cache
    out = cache / "portable"
    out.mkdir(parents=True, exist_ok=True)
    titles = json.loads((ROOT / "boards/modes.json").read_text())
    boards = {mode: json.loads((ROOT / ("cards.json" if mode == "battlegrounds" else
              f"boards/{mode}.json")).read_text(encoding="utf-8")) for mode in titles}
    extra = json.loads(args.cards.read_text(encoding="utf-8")) if args.cards else []
    cards = [c for board in boards.values() for c in board] + extra
    if any(not re.fullmatch(r"[a-zA-Z0-9_]+", c["id"]) for c in cards):
        raise ValueError("Invalid card id")
    extract_client_assets(args.game_dir, cache / "client")
    prepare_assets(cards, cache, args.game_dir)
    for name in ("remote.json", "mask.png", "frame.png", "mask-gold.png", "frame-gold.png"):
        shutil.copyfile(ROOT / "assets/portable" / name, out / name)
    glyphs(cache, out)
    render_mesh_wind(cache).save(out / "wind.png")
    shutil.copyfile(cache / "client/reborn.png", out / "reborn.png")
    for effect, name in {"taunt": "inplay_minion_taunt", **SOURCES["layers"]}.items():
        if effect in ("wind", "reborn"):
            continue
        sprite(cache, name).resize(SIZE, Image.Resampling.LANCZOS).save(out / f"{effect}.png")
        if effect in ("taunt", "legendary"):
            sprite(cache, name + "_premium").resize(SIZE, Image.Resampling.LANCZOS).save(out / f"{effect}-gold.png")

    catalog = {}
    for card in cards:
        key = card["id"]
        if key in catalog:
            if card["image"] != catalog[key]["image"]:
                raise ValueError(f"Different card images for {key}")
            continue
        for gold in (False, True):
            layer = assemble(cache, dict(card, effects=["gold"] if gold else []), None, None)
            layer.save(out / (key + ("-gold" if gold else "") + ".png"))
        path = card_path(cache, card)
        shutil.copyfile(path, out / f"{key}-card.png")
        with Image.open(path) as image:
            w, h = image.size
        a, b = card["baseStats"]
        catalog[key] = dict(card, cardWidth=w, cardHeight=h,
            cardAlt=f'{card["name"]}. Базовые характеристики {a} / {b}. {card.get("text", "")}')

    web = ROOT / "web"
    template = (web / "index.html").read_text(encoding="utf-8")
    for token, name in [("__BOARD_CSS__", "board.css"), ("__BOARD_JS__", "board.js")]:
        shutil.copyfile(web / name, out / name)
        template = template.replace(token, (web / name).read_text(encoding="utf-8"))
    (out / "index.html").write_text(template, encoding="utf-8")
    plugin = (ROOT / "wordpress/manacost-bg-board.php").read_text(encoding="utf-8")
    plugin = plugin.replace(".webp", "-portrait.png")
    (out / "plugin.php").write_text(plugin, encoding="utf-8")
    data = dict(titles=titles, boards=boards, catalog=catalog, layers=list(SOURCES["layers"]),
                centers=[[2*x, 2*y] for x, y in SOURCES["stats"]["centers"]])
    (out / "manifest.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    print(out)


if __name__ == "__main__":
    main()
