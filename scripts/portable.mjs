import { join } from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";

export const bundled = join(import.meta.dirname, "..", "assets", "portable");

function format(value) {
  if (value < 1000) return String(value);
  const tenths = Math.floor((value + 50) / 100);
  return Math.floor(tenths / 10) + (tenths % 10 ? "," + tenths % 10 : "") + "k";
}

export async function composePortable(pack, cards, manifest) {
  const images = new Map();
  function load(name) {
    if (!images.has(name)) images.set(name, loadImage(join(pack, name + ".png")));
    return images.get(name);
  }
  return Promise.all(cards.map(async (card) => {
    const canvas = createCanvas(600, 700);
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    const flags = new Set(card.effects);
    const gold = flags.has("gold") ? "-gold" : "";
    if (flags.has("taunt")) ctx.drawImage(await load("taunt" + gold), 0, 0);
    ctx.drawImage(await load(card.id + gold), 0, 0);
    for (const layer of manifest.layers) {
      if (flags.has(layer)) ctx.drawImage(await load(layer === "legendary" ? layer + gold : layer), 0, 0);
    }
    for (const [i, value] of card.stats.entries()) {
      const base = card.baseStats[i];
      const hit = i === 1 && value < (card.maxHealth ?? base);
      const color = hit ? "hit" : value > base ? "buff" : "normal";
      const glyphs = await Promise.all([...format(value)].map(c => load(color + "-" + c)));
      const width = glyphs.reduce((sum, g) => sum + g.width - 7, 7);
      const label = createCanvas(width, 84);
      const pen = label.getContext("2d");
      let offset = 0;
      for (const g of glyphs) {
        pen.drawImage(g, offset, Math.floor((84 - g.height) / 2));
        offset += g.width - 7;
      }
      const w = Math.min(196, width);
      const [x, y] = manifest.centers[i];
      ctx.drawImage(label, x - Math.floor(w / 2), y - 42, w, 84);
    }
    return canvas;
  }));
}
