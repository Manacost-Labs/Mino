"""Read local Unity assets and cache the published image files."""

import hashlib
import json
import os
import re
from pathlib import Path
from urllib.request import Request, urlopen

from PIL import Image
import UnityPy

from .reborn import MATERIAL_BUNDLE, TEXTURES, bake_reborn

SOURCES = json.loads((Path(__file__).resolve().parents[1] / "sources.json").read_text(encoding="utf-8"))


def download(url, destination):
    if destination.is_file():
        return
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_suffix(destination.suffix + ".part")
    try:
        request = Request(url, headers={"User-Agent": "buildbgframe/1.0"})
        with urlopen(request, timeout=30) as response:
            temporary.write_bytes(response.read())
        with Image.open(temporary) as image:
            image.verify()
        os.replace(temporary, destination)
    except Exception as error:
        raise RuntimeError(f"Unable to download {url}: {error}") from error
    finally:
        temporary.unlink(missing_ok=True)


def find_client(game_dir):
    candidates = [
        game_dir / "Hearthstone.app/Contents/Resources/Data",
        game_dir / "Contents/Resources/Data",
        game_dir / "Hearthstone_Data",
    ]
    resources = next((path for path in candidates if (path / "resources.assets").is_file()), None)
    if resources is None:
        raise FileNotFoundError(f"Hearthstone Unity resources not found under {game_dir}")

    install = game_dir.parent if game_dir.name == "Hearthstone.app" else game_dir
    bundle_dirs = (install / "Data" / platform for platform in ("OSX", "Win", "Windows"))
    bundles = next((path for path in bundle_dirs if next(path.glob("*.unity3d"), None)), None)
    if bundles is None:
        raise FileNotFoundError(f"Hearthstone Unity bundles not found under {install / 'Data'}")
    return resources, bundles


def set_unity_version(resources):
    with (resources / "globalgamemanagers.assets").open("rb") as stream:
        header = stream.read(256)
    version = re.search(rb"([0-9]{4}\.[0-9]+\.[0-9]+[abfp][0-9]+)\x00", header)
    if version is not None:
        UnityPy.config.FALLBACK_UNITY_VERSION = version[1].decode("ascii")


def load_font(resources):
    environment = UnityPy.load(str(resources / "resources.assets"))
    for obj in environment.objects:
        if obj.type.name == "Font" and obj.peek_name() == "Belwe":
            return bytes(obj.read().m_FontData)
    raise FileNotFoundError("The installed client does not contain the Belwe font")


def find_bundle_object(bundles, preferred, pattern, kind, name):
    matches = (file for file in sorted(bundles.glob(pattern)) if file.name != preferred)
    for path in [bundles / preferred, *matches]:
        if not path.is_file():
            continue
        environment = UnityPy.load(str(path))
        for obj in environment.objects:
            if obj.type.name == kind and obj.peek_name() == name:
                return obj.read()
    raise FileNotFoundError(f"Unity asset {name} ({kind}) was not found in {bundles}")


def extract_reborn(bundles, cache):
    for name, preferred in TEXTURES.items():
        texture = find_bundle_object(bundles, preferred, "*-texture-*.unity3d", "Texture2D", name)
        texture.image.save(cache / (name + ".png"))
    materials = [
        find_bundle_object(bundles, MATERIAL_BUNDLE, "*-material-*.unity3d", "Material", name)
        for name in ("FX_Reborn_EdgeGlow", "FX_Fresnel_Reborn_Interior", "FX_Reborn_EdgeGlow_Underlay")
    ]
    bake_reborn(cache, *materials)


def extract_client_assets(game_dir, cache, *, wind=True, reborn=True):
    font = cache / "Belwe.ttf"
    wind_texture = cache / "wind1.png"
    wind_mesh = cache / "wind-curl.obj"
    need_reborn = reborn and not (cache / "reborn.png").is_file()
    need_wind = wind and not (wind_texture.is_file() and wind_mesh.is_file())
    if font.is_file() and not need_wind and not need_reborn:
        return

    resources, bundles = find_client(game_dir)
    set_unity_version(resources)
    cache.mkdir(parents=True, exist_ok=True)
    if not font.is_file():
        font.write_bytes(load_font(resources))
    if need_reborn:
        extract_reborn(bundles, cache)
    if wind and not wind_texture.is_file():
        texture = find_bundle_object(
            bundles, "essential_base_global-texture-1.unity3d",
            "*-texture-*.unity3d", "Texture2D", "wind1",
        )
        texture.image.save(wind_texture)
    if wind and not wind_mesh.is_file():
        mesh = find_bundle_object(
            bundles, "initial_base_global-1483ae2c-mesh-0.unity3d",
            "*-mesh-*.unity3d", "Mesh", "WindCurl3_mesh",
        )
        wind_mesh.write_text(mesh.export("obj"), encoding="utf-8")


def card_path(cache, card):
    key = hashlib.sha256(card["image"].encode()).hexdigest()[:16]
    return cache / "cards" / f"{card['id']}-{key}.png"


def prepare_assets(cards, cache, game_dir):
    effects = {effect for card in cards for effect in card["effects"]}
    extract_client_assets(game_dir, cache / "client", wind="wind" in effects, reborn="reborn" in effects)
    for name in SOURCES["sprites"]:
        download(f"{SOURCES['spriteBase']}/{name}.png", cache / "sprites" / f"{name}.png")
    for card in cards:
        card_id = card["id"]
        download(f"{SOURCES['artBase']}/{card_id}.webp", cache / "art" / f"{card_id}.webp")
        download(card["image"], card_path(cache, card))
