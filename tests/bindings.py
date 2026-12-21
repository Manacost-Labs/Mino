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


def check(work):
    commands = build(work)
    custom = [
        {"id": "CORE_ULD_723", "attack": 13, "health": 13, "shield": True},
        {"id": "RLK_223", "attack": 15, "health": 11, "maxHealth": 15, "gold": True},
        {"id": "CORE_ULD_723", "attack": 0, "health": 1, "reborn": False},
    ]
    manifest = json.loads((ROOT / "build/cache/portable/manifest.json").read_text(encoding="utf-8"))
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
