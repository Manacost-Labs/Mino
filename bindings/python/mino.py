"""Offline Mino renderer. Requires only Pillow and a prepared asset pack."""
import base64
import io
import json
from pathlib import Path
from zipfile import ZipFile

from PIL import Image, ImageOps
if __package__:
    from . import remote
else:
    import remote


def png(image):
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    return buffer.getvalue()


def label(pack, number, color):
    n = (number + 50) // 100
    text = str(number) if number < 1000 else str(n // 10) + (f",{n % 10}" if n % 10 else "") + "k"
    glyphs = [Image.open(pack / f"{color}-{c}.png").convert("RGBA") for c in text]
    width = sum(g.width for g in glyphs) - 7 * (len(glyphs) - 1)
    result = Image.new("RGBA", (width, 84))
    x = 0
    for glyph in glyphs:
        result.alpha_composite(glyph, (x, (84 - glyph.height) // 2))
        x += glyph.width - 7
    return result if width <= 196 else result.resize((196, 84), Image.Resampling.LANCZOS)


def portrait(pack, data, preset, spec):
    key = spec["id"]
    card = data["catalog"][key]
    if card.get("plain"):
        full = Image.open(card["full"]).convert("RGBA")
        image = ImageOps.pad(full, (600, 700), color=(0, 0, 0, 0))
        return image, dict(label=card["name"], cardAlt=card["cardAlt"], cardWidth=full.width, cardHeight=full.height)
    base = preset.get(key, card)
    values = list(spec.get("stats", base["stats"]))
    if len(values) != 2:
        raise ValueError("Expected two stats")
    values[0] = spec.get("attack", values[0])
    values[1] = spec.get("health", values[1])
    maximum = spec.get("maxHealth", base.get("maxHealth"))
    if (any(type(n) is not int or not 0 <= n < 2**53 for n in values)
            or maximum is not None and (type(maximum) is not int or not values[1] <= maximum < 2**53)):
        raise ValueError("Invalid attack, health or maxHealth")
    allowed = {"gold", "taunt", *data["layers"]}
    effects = set(spec.get("effects", base["effects"]))
    if effects - allowed:
        raise ValueError("Unknown effect")
    for flag, enabled in spec.items():
        if flag in allowed:
            if type(enabled) is not bool:
                raise ValueError(f"{flag} must be boolean")
            (effects.add if enabled else effects.discard)(flag)
        elif flag not in {"id", "attack", "health", "maxHealth", "stats", "effects"} and "baseStats" not in spec:
            raise ValueError(f"Unknown property: {flag}")
    if len(effects & {"death", "trigger", "poison"}) > 1:
        raise ValueError("Choose one bottom icon")
    image = Image.new("RGBA", (600, 700))
    for name in ["taunt", key, *data["layers"]]:
        if name == key or name in effects:
            gold = "gold" in effects and name in ("taunt", key, "legendary")
            if name == key and "art" in card:
                image.alpha_composite(remote.framed(pack, card["art"], gold))
                continue
            with Image.open(pack / (name + ("-gold" if gold else "") + ".png")) as layer:
                image.alpha_composite(layer.convert("RGBA"))
    for i, (x, y) in enumerate(data["centers"]):
        raw, normal = values[i], card["baseStats"][i]
        hit = i == 1 and raw < (maximum if maximum is not None else normal)
        glyph = label(pack, raw, "hit" if hit else "buff" if raw > normal else "normal")
        image.alpha_composite(glyph, (x - glyph.width // 2, y - 42))
    entry = {k: card[k] for k in ("cardAlt", "cardWidth", "cardHeight")}
    entry["label"] = f'{card["name"]}, атака {values[0]}, здоровье {values[1]}'
    return image, entry


def render_board(cards=None, *, mode="battlegrounds", out="dist", cache=None, wordpress=False):
    root = Path(__file__).resolve().parents[2]
    pack = root / "assets/portable"
    if cache and (Path(cache) / "portable/manifest.json").exists():
        pack = Path(cache) / "portable"
    cache = Path(cache) if cache else root / "build/cache"
    data = json.loads((pack / "manifest.json").read_text(encoding="utf-8"))
    title = data["titles"][mode]
    preset = {c["id"]: c for c in data["boards"][mode]}
    if cards is None:
        cards = data["boards"][mode]
    if not 1 <= len(cards) <= 7:
        raise ValueError("Expected 1–7 minions")
    remote.lookup(pack, cache / "remote", data, cards)
    out = Path(out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    row = Image.new("RGBA", (600 + 526 * (len(cards) - 1), 700))
    entries, files = [], {}
    for i, spec in enumerate(cards):
        image, entry = portrait(pack, data, preset, spec)
        row.alpha_composite(image, (i * 526, 0))
        full = data["catalog"][spec["id"]].get("full", pack / (spec["id"] + "-card.png")).read_bytes()
        if wordpress:
            entry["id"] = str(i)
            files[f"assets/cards/{i}-portrait.png"] = png(image)
            files[f"assets/cards/{i}.png"] = full
        else:
            for field, raw in [("portrait", png(image)), ("card", full)]:
                entry[field] = "data:image/png;base64," + base64.b64encode(raw).decode()
        entries.append(entry)
    payload = json.dumps(entries, ensure_ascii=False).replace("<", "\\u003c")
    left, top, right, bottom = row.getbbox()
    row = row.crop((max(0, left-20), max(0, top-20), min(row.width, right+20), min(700, bottom+20)))
    if wordpress:
        slug = "manacost-bg-board"
        files["assets/lineup-portrait.png"] = png(row)
        files["assets/board-data.json"] = payload
        files[slug + ".php"] = (pack / "plugin.php").read_text(encoding="utf-8").replace("Существа Полей сражений", title)
        for name in ["board.js", "board.css"]:
            files["assets/" + name] = (pack / name).read_bytes()
        path = out / (slug + ".zip")
        with ZipFile(path, "w") as archive:
            for name, content in files.items():
                archive.writestr(slug + "/" + name, content)
        return {"zip": str(path)}
    prefix = "battlegrounds-seven" if mode == "battlegrounds" and len(cards) == 7 else mode
    image_path, page = out / (prefix + "-minions.png"), out / (mode + "-hover.html")
    row.save(image_path)
    template = (pack / "index.html").read_text(encoding="utf-8")
    page.write_text(template.replace("__TITLE__", title).replace("__ASSETS__", payload), encoding="utf-8")
    return {"png": str(image_path), "html": str(page)}
