import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { download } from "./downloads.mjs";
import { bundled } from "./portable.mjs";

const cfg = JSON.parse(await readFile(join(bundled, "remote.json"), "utf8"));

async function catalog(dir) {
  const path = join(dir, "cards.json");
  const cached = await stat(path).catch(() => null);
  if (!cached || Date.now() - cached.mtimeMs > 86400000) {
    await mkdir(dir, { recursive: true });
    try {
      const response = await fetch(cfg.catalog, { signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error("HearthstoneJSON HTTP " + response.status);
      const raw = await response.text();
      const records = JSON.parse(raw);
      if (!Array.isArray(records)) throw new Error("Invalid HearthstoneJSON catalog");
      const tmp = path + "." + randomUUID();
      await writeFile(tmp, raw);
      await rename(tmp, path);
      return records;
    } catch (error) {
      if (!cached) throw error;
    }
  }
  return JSON.parse(await readFile(path, "utf8"));
}

export async function lookup(inputs, known, cache) {
  const ids = new Set();
  for (const spec of inputs) {
    if (typeof spec?.id !== "string" || !/^[a-zA-Z0-9_]{1,128}$/.test(spec.id)) throw new Error("Invalid card ID");
    if (!Object.hasOwn(known, spec.id) && !Object.hasOwn(spec, "baseStats")) ids.add(spec.id);
  }
  if (!ids.size) return;
  const dir = join(cache, "remote");
  const records = new Map((await catalog(dir)).filter(r => ids.has(r.id)).map(r => [r.id, r]));
  for (const id of ids) {
    const r = records.get(id);
    if (!r) throw new Error("Unknown card: " + id);
    const kind = r.set === "BATTLEGROUNDS" ? "bgs" : "render";
    const gold = !!r.battlegroundsNormalDbfId;
    const image = `${cfg.images}/${kind}/latest/ruRU/512x/${id}${gold ? "_triple" : ""}.png`;
    const full = join(dir, id + ".png");
    await download(image, full);
    const card = { id, name: r.name ?? id, image, full };
    if (r.type === "MINION" && Number.isInteger(r.attack) && Number.isInteger(r.health)) {
      card.art = join(dir, id + ".webp");
      await download(`${cfg.images}/512x/${id}.webp`, card.art);
      card.stats = card.baseStats = [r.attack, r.health];
      const flags = new Set(gold ? ["gold"] : []);
      if (r.elite || r.rarity === "LEGENDARY") flags.add("legendary");
      for (const flag of (r.mechanics ?? []).map(tag => cfg.keywords[tag]).filter(Boolean)) flags.add(flag);
      if (flags.has("death")) flags.delete("poison");
      if (flags.has("death") || flags.has("poison")) flags.delete("trigger");
      card.effects = [...flags];
    } else card.plain = true;
    known[id] = card;
  }
}
