import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { bundled, composePortable } from "../scripts/portable.mjs";

const sources = JSON.parse(await readFile("assets/portable/manifest.json", "utf8"));
const cards = JSON.parse(await readFile("boards/standard.json", "utf8"));
const mummy = cards.find((card) => card.id === "CORE_ULD_723");
const variants = [
  [], ["gold"], ["taunt"], ["gold", "taunt"], ...sources.layers.map((tag) => [tag]),
  ["gold", "legendary"], ["shield", "reborn"], ["legendary", "reborn", "death"],
];
const results = await composePortable(bundled, variants.map((effects) => ({ ...mummy, effects })), sources);
const images = results.map((canvas) => canvas.toBuffer("image/png"));
for (const [i, image] of images.entries()) {
  for (const previous of images.slice(0, i)) {
    assert(!image.equals(previous), "Missing visual difference: " + variants[i].join(", "));
  }
}
console.log(`Verified ${images.length} distinct layer combinations`);

// Reborn must leave both stat badges visible beneath the numbers.
const reborn = variants.findIndex((tags) => tags.length === 1 && tags[0] === "reborn");
for (const [cx, cy] of sources.centers) {
  const sample = (canvas) => {
    const scale = canvas.width / 600;
    return canvas.getContext("2d").getImageData((cx - 12) * scale, (cy - 9) * scale,
      24 * scale, 18 * scale).data;
  };
  assert.deepEqual(sample(results[reborn]), sample(results[0]), "Glow obscures stat badge");
}
