#!/usr/bin/env python3
"""Build a transparent PNG and a self-contained HTML portrait strip."""

import argparse
import base64
import io
import json
from pathlib import Path

from PIL import Image
from scripts.assets import extract_client_assets, prepare_assets
from scripts.compose import compose, lineup

ROOT = Path(__file__).resolve().parent


def image_url(data, mime_type):
    return f"data:{mime_type};base64," + base64.b64encode(data).decode("ascii")


def browser_entry(card, portrait, cache):
    card_path = cache / "cards" / f"{card['id']}.png"
    with Image.open(card_path) as card_image:
        width, height = card_image.size

    board_image = io.BytesIO()
    portrait.save(board_image, format="WEBP", lossless=True, method=5)

    attack, health = card["stats"]
    base_attack, base_health = card["baseStats"]
    name = card["name"]
    return {
        "label": f"{name}, атака {attack}, здоровье {health}",
        "cardAlt": f"{name}. Базовые характеристики {base_attack} / {base_health}. {card['text']}",
        "portrait": image_url(board_image.getvalue(), "image/webp"),
        "card": image_url(card_path.read_bytes(), "image/png"),
        "cardWidth": width,
        "cardHeight": height,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--game-dir", type=Path, default=Path("/Applications/Hearthstone"))
    parser.add_argument("--cache", type=Path, default=ROOT / "build/cache")
    parser.add_argument("--out", type=Path, default=ROOT / "dist")
    parser.add_argument("--client-assets-only", action="store_true", help="Extract the three local Unity assets for Node.js")
    args = parser.parse_args()

    if args.client_assets_only:
        extract_client_assets(args.game_dir, args.cache / "client")
        print((args.cache / "client").resolve())
        return

    cards = json.loads((ROOT / "cards.json").read_text(encoding="utf-8"))
    prepare_assets(cards, args.cache, args.game_dir)
    portraits = compose(args.cache, cards)

    args.out.mkdir(parents=True, exist_ok=True)
    png = args.out / "battlegrounds-seven-minions.png"
    lineup(portraits).save(png, optimize=True)

    entries = [browser_entry(card, portrait, args.cache) for card, portrait in zip(cards, portraits, strict=True)]
    payload = json.dumps(entries, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    template = (ROOT / "web/index.html").read_text(encoding="utf-8")
    page = args.out / "battlegrounds-hover.html"
    for key, path in (("__BOARD_CSS__", "board.css"), ("__BOARD_JS__", "board.js")):
        template = template.replace(key, (ROOT / "web" / path).read_text(encoding="utf-8"))
    page.write_text(template.replace("__ASSETS__", payload), encoding="utf-8")
    print(png.resolve())
    print(page.resolve())


if __name__ == "__main__":
    main()
