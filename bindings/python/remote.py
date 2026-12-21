"""Resolve a HearthstoneJSON ID without subprocesses or external services of our own."""
import io
import json
import os
import re
import tempfile
import time
from pathlib import Path
from urllib.request import urlopen
from PIL import Image, ImageOps


def fetch(path, url, decode, refresh=False):
    if path.exists() and not refresh:
        return decode(path.read_bytes())
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        with urlopen(url, timeout=30) as response:
            raw = response.read(32 << 20)
        result = decode(raw)
    except Exception as error:
        if path.exists():
            return decode(path.read_bytes())
        raise RuntimeError(f"Cannot load {url}: {error}") from error
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        tmp.write(raw)
    os.replace(tmp.name, path)
    return result


def lookup(pack, cache, data, cards):
    missing = {c["id"] for c in cards if c["id"] not in data["catalog"]}
    if not missing:
        return
    if not all(isinstance(k, str) and re.fullmatch(r"[A-Za-z0-9_]{1,128}", k) for k in missing):
        raise ValueError("Invalid card ID")
    cfg = json.loads((pack / "remote.json").read_text())
    path = cache / "cards.json"
    records = fetch(path, cfg["catalog"], json.loads, path.exists() and time.time()-path.stat().st_mtime > 86400)
    for record in records:
        key = record["id"]
        if key not in missing:
            continue
        missing.remove(key)
        triple = bool(record.get("battlegroundsNormalDbfId"))
        bg = record.get("set") == "BATTLEGROUNDS"
        endpoint = "bgs" if bg else "render"
        suffix = "_triple" if triple else ""
        url = f'{cfg["images"]}/{endpoint}/latest/ruRU/512x/{key}{suffix}.png'
        def decode(raw):
            return Image.open(io.BytesIO(raw)).convert("RGBA")
        full = fetch(cache / f"{key}.png", url, decode)
        name = record.get("name", key)
        card = data["catalog"][key] = dict(id=key, name=name, cardWidth=full.width, cardHeight=full.height,
            cardAlt=name, full=cache / f"{key}.png")
        if record.get("type") != "MINION" or not all(isinstance(record.get(k), int) for k in ("attack", "health")):
            card["plain"] = True
            continue
        stats = [record["attack"], record["health"]]
        effects = ["gold"] if triple else []
        if record.get("elite") or record.get("rarity") == "LEGENDARY":
            effects.append("legendary")
        for tag, flag in cfg["keywords"].items():
            if tag in record.get("mechanics", []) and flag not in effects:
                if flag in ("trigger","death","poison") and set(effects) & {"trigger","death","poison"}:
                    continue
                effects.append(flag)
        art = fetch(cache / f"{key}.webp", f'{cfg["images"]}/512x/{key}.webp', decode)
        card.update(stats=stats, baseStats=stats, effects=effects, art=art,
                    cardAlt=f"{name}. Базовые характеристики {stats[0]} / {stats[1]}.")
    if missing:
        raise ValueError("Unknown card: " + ", ".join(sorted(missing)))


def framed(pack, art, gold):
    suffix = "-gold" if gold else ""
    layer = Image.new("RGBA", (600, 700))
    layer.paste(ImageOps.fit(art, (350, 470), centering=(.5, .46)), (125, 90))
    layer.putalpha(Image.open(pack / f"mask{suffix}.png").getchannel("A"))
    layer.alpha_composite(Image.open(pack / f"frame{suffix}.png"))
    return layer
