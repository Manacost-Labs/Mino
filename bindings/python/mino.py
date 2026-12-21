"""Render Mino boards with the shared Node.js engine."""
import json
from pathlib import Path
import subprocess


def render_board(cards=None, *, mode="battlegrounds", out="dist", cache=None, wordpress=False):
    request = dict(mode=mode, out=str(out), wordpress=wordpress)
    if cards is not None:
        request["cards"] = cards
    if cache is not None:
        request["cache"] = str(cache)
    bridge = Path(__file__).resolve().parents[1] / "render.mjs"
    result = subprocess.run(["node", str(bridge)], input=json.dumps(request),
                            capture_output=True, encoding="utf-8")
    if result.returncode:
        raise RuntimeError(result.stderr.strip())
    return json.loads(result.stdout)
