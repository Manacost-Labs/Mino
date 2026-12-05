"""Read local Unity assets and cache the published image files."""

import os
import re
from pathlib import Path
from urllib.request import Request, urlopen

from PIL import Image
import UnityPy

JOUST = (
    "https://raw.githubusercontent.com/HearthSim/Joust/"
    "112f7c30956cdb625d37f6457812b2b09d5279ea/assets/images"
)
ART = "https://art.hearthstonejson.com/v1/512x"
JOUST_SPRITES = (
    "inplay_minion_hide_stats", "inplay_minion_hide_stats_premium",
    "inplay_minion_taunt", "inplay_minion_divine_shield", "icon_deathrattle",
)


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


def extract_client_assets(game_dir, cache):
    font = cache / "Belwe.ttf"
    wind_texture = cache / "wind1.png"
    wind_mesh = cache / "wind-curl.obj"
    if all(asset.is_file() for asset in (font, wind_texture, wind_mesh)):
        return

    resources, bundles = find_client(game_dir)
    set_unity_version(resources)
    cache.mkdir(parents=True, exist_ok=True)
    if not font.is_file():
        font.write_bytes(load_font(resources))
    if not wind_texture.is_file():
        texture = find_bundle_object(
            bundles, "essential_base_global-texture-1.unity3d",
            "*-texture-*.unity3d", "Texture2D", "wind1",
        )
        texture.image.save(wind_texture)
    if not wind_mesh.is_file():
        mesh = find_bundle_object(
            bundles, "initial_base_global-1483ae2c-mesh-0.unity3d",
            "*-mesh-*.unity3d", "Mesh", "WindCurl3_mesh",
        )
        wind_mesh.write_text(mesh.export("obj"), encoding="utf-8")


def prepare_assets(cards, cache, game_dir):
    extract_client_assets(game_dir, cache / "client")
    for name in JOUST_SPRITES:
        download(f"{JOUST}/{name}.png", cache / "sprites" / f"{name}.png")
    for card in cards:
        card_id = card["id"]
        download(f"{ART}/{card_id}.webp", cache / "art" / f"{card_id}.webp")
        download(card["image"], cache / "cards" / f"{card_id}.png")
