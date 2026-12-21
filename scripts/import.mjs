import { cp, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import sharp from "sharp";
import { framedPortrait } from "./compose.mjs";
import { bundled } from "./portable.mjs";
import { cardPath, download } from "./downloads.mjs";

const sources = JSON.parse(await readFile(new URL("../sources.json", import.meta.url), "utf8"));

export async function extendPack(cache, cards) {
  const pack = join(cache, "portable");
  if (resolve(pack) === resolve(bundled)) throw new Error("Choose a writable cache outside assets");
  await mkdir(cache, { recursive: true });
  await cp(bundled, pack, { recursive: true, force: false });
  const path = join(pack, "manifest.json");
  const data = JSON.parse(await readFile(path, "utf8"));
  for (const card of cards) {
    const { id, name, image, baseStats, effects, stats } = card;
    if (typeof id !== "string" || !/^[a-zA-Z0-9_]+$/.test(id) || typeof name !== "string"
        || ![baseStats, stats].every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(Number.isSafeInteger))
        || !Array.isArray(effects) || typeof image !== "string" || !image.startsWith("https://")) {
      throw new Error("Expected a full minion record: " + id);
    }
    if (data.catalog[id]?.image === image) continue;
    const art = join(cache, "art", id + ".webp");
    const full = cardPath(cache, card);
    await download(sources.artBase + "/" + id + ".webp", art);
    await download(image, full);
    for (const gold of [false, true]) {
      const frame = "inplay_minion" + (gold ? "_premium" : "") + ".png";
      const path = join(cache, "sprites", frame);
      await download(sources.spriteBase + "/" + frame, path);
      await writeFile(join(pack, id + (gold ? "-gold" : "") + ".png"), await framedPortrait(art, path));
    }
    const { width, height } = await sharp(full).metadata();
    await writeFile(join(pack, id + "-card.png"), await readFile(full));
    data.catalog[id] = { ...card, cardWidth: width, cardHeight: height,
      cardAlt: `${name}. Базовые характеристики ${baseStats.join(" / ")}. ${card.text ?? ""}` };
  }
  const temp = path + "." + randomUUID();
  await writeFile(temp, JSON.stringify(data));
  await rename(temp, path);
  return data;
}
