"""Cross-check the sample boards against a downloaded ruRU HearthstoneJSON cards.json."""
import json
from pathlib import Path
import sys

KEYWORDS = {
    "TAUNT": "taunt", "DIVINE_SHIELD": "shield", "REBORN": "reborn",
    "STEALTH": "stealth", "DEATHRATTLE": "death", "TRIGGER_VISUAL": "trigger",
    "POISONOUS": "poison", "WINDFURY": "wind", "MEGA_WINDFURY": "wind",
    "ELUSIVE": "untargetable",
}


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


catalog = {item["id"]: item for item in read(sys.argv[1])}
count = 0
for mode in read("boards/modes.json"):
    for card in read("cards.json" if mode == "battlegrounds" else f"boards/{mode}.json"):
        # The golden elemental uses the normal portrait but the triple's stats.
        source = catalog[card.get("catalogId", card["id"])]
        expected = {KEYWORDS[k] for k in source.get("mechanics", []) if k in KEYWORDS}
        if source.get("elite") or source.get("rarity") == "LEGENDARY":
            expected.add("legendary")
        assert expected == set(card["effects"]) - {"gold"}, (mode, card["id"], expected)
        assert [source["attack"], source["health"]] == card["baseStats"], (mode, card["id"])
        count += 1
print(f"Verified base stats and mapped mechanics for {count} minions")
