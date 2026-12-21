import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { composeLineup } from "./compose.mjs";
import { bundled, composePortable } from "./portable.mjs";

for (const name of ["battlegrounds-seven", "standard", "wild"]) {
  await sharp(`dist/${name}-minions.png`).resize(1400).webp({ quality: 93 }).toFile(`docs/${name}.webp`);
}
const sources = JSON.parse(await readFile("assets/portable/manifest.json", "utf8"));
const cards = JSON.parse(await readFile("boards/standard.json", "utf8"));
const mummy = cards.find((card) => card.id === "CORE_ULD_723");
const examples = [[], ["reborn"], ["reborn", "shield"]].map((effects) => ({ ...mummy, effects }));
const lineup = composeLineup(await composePortable(bundled, examples, sources));
await sharp(lineup.toBuffer("image/png")).resize(960).webp({ quality: 94 }).toFile("docs/reborn.webp");

await sharp("dist/example/standard-minions.png").resize(960).webp({ quality: 94 }).toFile("docs/example.webp");
