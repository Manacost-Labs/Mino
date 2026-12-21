import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import sharp from "sharp";
import { composeLineup } from "./compose.mjs";

const SLUG = "manacost-bg-board";

export async function packageWordPress(root, output, entries, portraits, css, js, title) {
  const php = (await readFile(join(root, "wordpress", SLUG + ".php"), "utf8"))
    .replaceAll("Существа Полей сражений", title);
  const files = {
    [`${SLUG}/${SLUG}.php`]: strToU8(php),
    [`${SLUG}/assets/board.css`]: strToU8(css),
    [`${SLUG}/assets/board.js`]: strToU8(js),
  };

  const manifest = await Promise.all(entries.map(async ({ id, card, ...entry }, index) => {
    const portrait = await sharp(portraits[index].toBuffer("image/png"))
      .resize({ width: 420 }).webp({ quality: 91, alphaQuality: 100 }).toBuffer();
    const key = `${index}-${id}`;
    files[`${SLUG}/assets/cards/${key}.webp`] = [portrait, { level: 0 }];
    files[`${SLUG}/assets/cards/${key}.png`] = [card, { level: 0 }];
    return { id: key, ...entry };
  }));

  const fallback = await sharp(composeLineup(portraits).toBuffer("image/png"))
    .resize({ width: 1400 }).webp({ quality: 88 }).toBuffer();
  files[`${SLUG}/assets/lineup.webp`] = [fallback, { level: 0 }];
  files[`${SLUG}/assets/board-data.json`] = strToU8(JSON.stringify(manifest));

  await mkdir(output, { recursive: true });
  const path = join(output, SLUG + ".zip");
  await writeFile(path, zipSync(files, { level: 6 }));
  return path;
}
