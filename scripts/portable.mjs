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
    if (card.plain) {
      const full = await loadImage(card.full);
      const zoom = Math.min(600 / full.width, 700 / full.height);
      const w = Math.round(full.width * zoom), h = Math.round(full.height * zoom);
      ctx.drawImage(full, Math.floor((600-w)/2), Math.floor((700-h)/2), w, h);
      return canvas;
    }
    const flags = new Set(card.effects);
    const gold = flags.has("gold") ? "-gold" : "";
    if (flags.has("taunt")) ctx.drawImage(await load("taunt" + gold), 0, 0);
    if (card.art) {
      const layer = createCanvas(600, 700);
      const pen = layer.getContext("2d");
      const art = await loadImage(card.art);
      const z = Math.max(350/art.width, 470/art.height);
      pen.drawImage(art, (art.width-350/z)*.5, (art.height-470/z)*.46, 350/z, 470/z, 125, 90, 350, 470);
      pen.globalCompositeOperation = "destination-in";
      pen.drawImage(await loadImage(join(bundled, "mask" + gold + ".png")), 0, 0);
      ctx.drawImage(layer, 0, 0);
      ctx.drawImage(await loadImage(join(bundled, "frame" + gold + ".png")), 0, 0);
    } else ctx.drawImage(await load(card.id + gold), 0, 0);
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
