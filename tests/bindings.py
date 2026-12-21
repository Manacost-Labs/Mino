"""Compile the examples, then exercise their own renderers with an empty PATH."""
import base64
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile

from PIL import Image, ImageChops, ImageStat

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
EXT = ".exe" if os.name == "nt" else ""


def build(work):
    go = work / ("go-example" + EXT)
    for command in [
        ["go", "-C", "bindings/go", "build", "-o", str(go), "./cmd/example"],
        ["dotnet", "build", "bindings/csharp", "-o", str(work / "net")],
        ["cargo", "build", "--locked", "--manifest-path", "bindings/rust/Cargo.toml", "--example", "board"],
    ]:
        subprocess.run(command, check=True)
    return {
        "python": [sys.executable, "bindings/python/example.py"],
        "php": [shutil.which("php"), "bindings/php/example.php"],
        "go": [go],
        "csharp": [shutil.which("dotnet"), work / "net/Example.dll"],
        "rust": [ROOT / "bindings/rust/target/debug/examples" / ("board" + EXT)],
    }


def run(name, cmd, request):
    return subprocess.run([*cmd, "--json"], cwd=ROOT / "bindings/go" if name == "go" else ROOT,
                          input=json.dumps(request), encoding="utf-8", capture_output=True,
                          env={**os.environ, "PATH": ""}, timeout=120)


def compare(image, other):
    assert image.size == other.size, (image.size, other.size)
    diff = ImageChops.difference(image.convert("RGBa"), other.convert("RGBa"))
    assert max(ImageStat.Stat(diff).mean) < 1.5


def check_cached(work, commands):
    # Synthetic IDs guarantee that no built-in record can satisfy the request.
    cache = work / "cache/remote"
    cache.mkdir(parents=True)
    pack = ROOT / "assets/portable"
    records = [
        dict(id="TEST_001", name="Тест", type="MINION", attack=4, health=5,
             rarity="LEGENDARY", mechanics=["DIVINE_SHIELD", "TAUNT"]),
        dict(id="TEST_002", name="Заклинание", type="SPELL"),
    ]
    (cache / "cards.json").write_text(json.dumps(records))
    for record in records:
        shutil.copyfile(pack / "CORE_ULD_723-card.png", cache / (record["id"] + ".png"))
    Image.new("RGB", (512, 512), "teal").save(cache / "TEST_001.webp")
    for name, cmd in commands.items():
        dest = work / name / "cached"
        request = dict(cache=str(cache.parent), out=str(dest), mode="standard", cards=[
            dict(id="TEST_001", attack=13), dict(id="TEST_002"), dict(id="TEST_001", shield=False)
        ])
        result = run(name, cmd, request)
        assert not result.returncode, (name, result.stderr)
        page = (dest / "standard-hover.html").read_text(encoding="utf-8")
        entries = json.loads(re.search('class="manacost-board-assets">([^<]+)', page)[1])
        assert [x["label"] for x in entries] == ["Тест, атака 13, здоровье 5", "Заклинание", "Тест, атака 4, здоровье 5"]
        assert entries[0]["portrait"] != entries[2]["portrait"]
        for key in ["UNKNOWN_TEST_ID", "../wrong"]:
            failed = run(name, cmd, dict(request, cards=[dict(id=key)]))
            assert failed.returncode and failed.stderr, name
        print(name, "cached lookup passed", flush=True)


def check(work):
    commands = build(work)
    check_cached(work, commands)
    custom = [
        {"id": "CORE_ULD_723", "attack": 13, "health": 13, "shield": True},
        {"id": "RLK_223", "attack": 15, "health": 11, "maxHealth": 15, "gold": True},
        {"id": "CORE_ULD_723", "attack": 0, "health": 1, "reborn": False},
    ]
    manifest = json.loads((ROOT / "assets/portable/manifest.json").read_text(encoding="utf-8"))
    requests = [{"mode": mode} for mode in manifest["titles"]]
    requests.extend([dict(mode="standard", cards=custom), dict(mode="standard", cards=custom, wordpress=True)])
    for index, request in enumerate(requests):
        reference = None
        mode = request["mode"]
        for name, command in commands.items():
            dest = work / name / str(index)
            result = run(name, command, dict(request, out=str(dest)))
            assert result.returncode == 0, (name, result.stderr)
            if request.get("wordpress"):
                with zipfile.ZipFile(dest / "manacost-bg-board.zip") as archive:
                    assert archive.testzip() is None
                    root = "manacost-bg-board/"
                    php = archive.read(root + "manacost-bg-board.php")
                    assert b"-portrait.png" in php and b"lineup-portrait.png" in php
                    entries = json.loads(archive.read(root + "assets/board-data.json"))
                    for entry in entries:
                        for suffix in [".png", "-portrait.png"]:
                            Image.open(io.BytesIO(archive.read(root + "assets/cards/" + entry["id"] + suffix))).verify()
                    image = Image.open(io.BytesIO(archive.read(root + "assets/lineup-portrait.png")))
            else:
                page = (dest / f"{mode}-hover.html").read_text(encoding="utf-8")
                entries = json.loads(re.search('class="manacost-board-assets">([^<]+)', page)[1])
                for entry in entries:
                    for key in ["portrait", "card"]:
                        Image.open(io.BytesIO(base64.b64decode(entry[key].split(",")[1]))).verify()
                image = Image.open(next(dest.glob("*-minions.png")))
            assert len(entries) == len(request.get("cards", manifest["boards"][mode]))
            labels = [(e["label"], e["cardAlt"]) for e in entries]
            if "cards" in request:
                assert "атака 15, здоровье 11" in labels[1][0]
                assert "атака 0, здоровье 1" in labels[2][0]
            if reference is None:
                reference = image.copy(), labels
            else:
                assert labels == reference[1], name
                compare(reference[0], image)
        print(mode, "zip" if request.get("wordpress") else "png/html", "passed", flush=True)
    for name, cmd in commands.items():
        for spec in [{"health": -1}, {"oops": True}, {"effects": ["unknown"]}, {"death": True, "poison": True}]:
            result = run(name, cmd, dict(mode="standard", cards=[dict(id="CORE_ULD_723", **spec)], out=str(work)))
            assert result.returncode and result.stderr, (name, spec)
    print("All five runtimes passed with empty PATH")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        check(Path(directory))
