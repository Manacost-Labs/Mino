import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";

const { values, positionals: ids } = parseArgs({
  allowPositionals: true, options: { catalog: { type: "string" }, pack: { type: "string" } },
});
if (!ids.length || ids.length > 7) throw new Error("Usage: node scripts/cards.mjs [--catalog FILE] [--pack DIRECTORY] ID [ID …] (1–7 minions)");

async function catalog() {
  if (values.catalog) return JSON.parse(await readFile(values.catalog, "utf8"));
  const response = await fetch("https://api.hearthstonejson.com/v1/latest/ruRU/cards.collectible.json",
    { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error("HearthstoneJSON HTTP " + response.status);
  return response.json();
}

const keywords = {
  TAUNT: "taunt", DIVINE_SHIELD: "shield", REBORN: "reborn", STEALTH: "stealth",
  DEATHRATTLE: "death", TRIGGER_VISUAL: "trigger", POISONOUS: "poison",
  WINDFURY: "wind", MEGA_WINDFURY: "wind", ELUSIVE: "untargetable",
};
const records = new Map((await catalog()).map((card) => [card.id, card]));
const cards = ids.map((id) => {
  const card = records.get(id);
  if (card?.type !== "MINION" || !Number.isInteger(card.attack) || !Number.isInteger(card.health)) {
    throw new Error("Expected a collectible minion with numeric stats: " + id);
  }
  const effects = card.rarity === "LEGENDARY" ? ["legendary"] : [];
  for (const tag of card.mechanics ?? []) {
    if (Object.hasOwn(keywords, tag)) effects.push(keywords[tag]);
    else if (!["BATTLECRY", "AURA", "RUSH", "CHARGE", "CANT_ATTACK"].includes(tag)) {
      console.error(`${id}: verify ${tag} manually (no layer assigned)`);
    }
  }
  return {
    id, name: card.name, stats: [card.attack, card.health], effects: [...new Set(effects)],
    baseStats: [card.attack, card.health],
    text: (card.text ?? "").replaceAll("[x]", "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(),
    image: `https://art.hearthstonejson.com/v1/render/latest/ruRU/512x/${id}.png`,
  };
});
if (values.pack) {
  const { extendPack } = await import("./import.mjs");
  await extendPack(values.pack, cards);
}
console.log(JSON.stringify(cards, null, 2));
