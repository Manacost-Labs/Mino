#!/usr/bin/env python3
"""Build a transparent PNG and a self-contained HTML portrait strip."""

import argparse
import base64
import io
import json
import re
from pathlib import Path

from PIL import Image
from bindings.python.mino import render_board

ROOT = Path(__file__).resolve().parent


def image_url(data, mime_type):
    return f"data:{mime_type};base64," + base64.b64encode(data).decode("ascii")


def browser_entry(card, portrait, cache):
    from scripts.assets import card_path
    full_card = card_path(cache, card)
    with Image.open(full_card) as card_image:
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
        "card": image_url(full_card.read_bytes(), "image/png"),
        "cardWidth": width,
        "cardHeight": height,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = json.loads((ROOT / "boards/modes.json").read_text(encoding="utf-8"))
    parser.add_argument("--mode", choices=modes, default="battlegrounds")
    parser.add_argument("--cards", type=Path)
    parser.add_argument("--game-dir", type=Path, default=Path("/Applications/Hearthstone"))
    parser.add_argument("--cache", type=Path, default=ROOT / "build/cache")
    parser.add_argument("--out", type=Path, default=ROOT / "dist")
    parser.add_argument("--client-assets-only", action="store_true", help="Extract client assets and bake Reborn for both renderers")
    parser.add_argument("--from-client", action="store_true", help="Use original client files instead of bundled assets")
    args = parser.parse_args()

    if not args.client_assets_only and not args.from_client:
        cards = json.loads(args.cards.read_text(encoding="utf-8")) if args.cards else None
        cache = args.cache if (args.cache / "portable/manifest.json").is_file() else None
        result = render_board(cards, mode=args.mode, out=args.out, cache=cache)
        print(result["png"], result["html"], sep="\n")
        return

    from scripts.assets import SOURCES, extract_client_assets, prepare_assets
    from scripts.compose import compose, lineup

    if args.client_assets_only:
        extract_client_assets(args.game_dir, args.cache / "client")
        print((args.cache / "client").resolve())
        return

    preset = "cards.json" if args.mode == "battlegrounds" else f"boards/{args.mode}.json"
    cards = json.loads((args.cards or ROOT / preset).read_text(encoding="utf-8"))
    if not isinstance(cards, list) or not 1 <= len(cards) <= 7:
        parser.error("Expected 1–7 minions")
    effects = {"taunt", "gold", *SOURCES["layers"]}
    for card in cards:
        if (not re.fullmatch(r"[a-zA-Z0-9_]+", card["id"]) or not isinstance(card["effects"], list)
                or set(card["effects"]) - effects
                or any(len(pair) != 2 or not all(type(v) is int for v in pair)
                       for pair in (card["stats"], card["baseStats"]))):
            parser.error(f"Invalid minion or unknown effect: {card['id']}")
    prepare_assets(cards, args.cache, args.game_dir)
    portraits = compose(args.cache, cards)

    args.out.mkdir(parents=True, exist_ok=True)
    prefix = "battlegrounds-seven" if args.mode == "battlegrounds" and len(cards) == 7 else args.mode
    png = args.out / f"{prefix}-minions.png"
    lineup(portraits).save(png, optimize=True)

    entries = [browser_entry(card, portrait, args.cache) for card, portrait in zip(cards, portraits, strict=True)]
    payload = json.dumps(entries, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    template = (ROOT / "web/index.html").read_text(encoding="utf-8")
    template = template.replace("__TITLE__", modes[args.mode])
    page = args.out / f"{args.mode}-hover.html"
    for key, path in (("__BOARD_CSS__", "board.css"), ("__BOARD_JS__", "board.js")):
        template = template.replace(key, (ROOT / "web" / path).read_text(encoding="utf-8"))
    page.write_text(template.replace("__ASSETS__", payload), encoding="utf-8")
    print(png.resolve())
    print(page.resolve())


if __name__ == "__main__":
    main()
