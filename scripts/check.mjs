import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { unzipSync, strFromU8 } from "fflate";
import sharp from "sharp";

const json = async (path) => JSON.parse(await readFile(path, "utf8"));
const modes = await json("boards/modes.json");
const gallery = await readFile("dist/index.html", "utf8");
const rows = [...gallery.matchAll(/class="manacost-board-assets">([^<]+)<\/script>/g)];
assert.equal(rows.length, Object.keys(modes).length);
let total = 0;
for (const [index, mode] of Object.keys(modes).entries()) {
  const cards = await json(mode === "battlegrounds" ? "cards.json" : `boards/${mode}.json`);
  const entries = JSON.parse(rows[index][1]);
  assert.equal(entries.length, cards.length);
  for (const [i, card] of cards.entries()) {
    const entry = entries[i];
    assert.ok(entry.label.startsWith(card.name));
    const pixels = await sharp(Buffer.from(entry.portrait.split(",")[1], "base64"))
      .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    assert.equal(pixels.info.width, 600);
    assert.equal(pixels.info.height, 700);
    assert.equal(pixels.data[3], 0);
    for (const [j, center] of [178, 424].entries()) {
      let count = 0;
      const value = card.stats[j];
      const damaged = j === 1 && value < (card.maxHealth ?? card.baseStats[j]);
      for (let y = 450; y < 530; y++) {
        for (let x = center - 90; x < center + 90; x++) {
          const offset = (y * 600 + x) * 4;
          const [r, g, b] = pixels.data.subarray(offset, offset + 3);
          if (damaged ? r > 230 && g < 60 && b < 60
            : value > card.baseStats[j] ? r < 25 && g > 210 && b < 25
            : Math.min(r, g, b) > 242) count++;
        }
      }
      assert.ok(count > 100, `${card.id} stat ${j} has the wrong color`);
    }
    total++;
  }
}
const zip = unzipSync(await readFile("dist/manacost-bg-board.zip"));
const base = "manacost-bg-board/assets/";
const manifest = JSON.parse(strFromU8(zip[base + "board-data.json"]));
assert.equal(new Set(manifest.map((row) => row.id)).size, manifest.length);
for (const { id } of manifest) {
  for (const ext of ["png", "webp"]) assert.ok(zip[base + "cards/" + id + "." + ext]?.length);
}
console.log(`Verified ${rows.length} boards, ${total} portraits and ${manifest.length} WordPress entries`);
