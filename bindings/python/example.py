import sys
from mino import render_board

if sys.argv[1:] == ["--json"]:
    import json
    print(json.dumps(render_board(**json.load(sys.stdin))))
    sys.exit()

bonus = int(sys.argv[1]) if len(sys.argv) > 1 else 6
damage = int(sys.argv[2]) if len(sys.argv) > 2 else 2
maximum = 3 + bonus
files = render_board([
    dict(id="CORE_ULD_723", attack=1 + bonus, health=1 + bonus, shield=True),
    dict(id="RLK_223", attack=maximum, health=maximum - damage, maxHealth=maximum, gold=True),
    dict(id="CORE_ULD_723", attack=1 + bonus, health=1, reborn=False),
], mode="standard", out="dist/python")
print(files["png"], files["html"])
