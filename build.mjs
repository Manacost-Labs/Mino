import { randomUUID } from "node:crypto";
import { access, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { compose, composeLineup } from "./scripts/compose.mjs";
import { packageWordPress } from "./scripts/wordpress.mjs";

const ROOT = import.meta.dirname;

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

async function download(url, destination) {
  if (await exists(destination)) return;
  await mkdir(dirname(destination), { recursive: true });
  const temporary = join(dirname(destination), `.${basename(destination)}.${randomUUID()}.part`);
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = Buffer.from(await response.arrayBuffer());
    await sharp(data).metadata();
    await writeFile(temporary, data);
    await rename(temporary, destination);
  } catch (error) {
    throw new Error(`Unable to download ${url}: ${error.message}`, { cause: error });
  } finally {
    await rm(temporary, { force: true });
  }
}

async function prepareAssets(cache, cards, sources) {
  for (const name of ["Belwe.ttf", "wind1.png", "wind-curl.obj"]) {
    if (!await exists(join(cache, "client", name))) {
      throw new Error(`Missing ${join(cache, "client", name)}. Run npm run assets:unity first or supply an existing client cache with --cache.`);
    }
  }
  await Promise.all([
    ...sources.sprites.map((name) => download(
      `${sources.spriteBase}/${name}.png`, join(cache, "sprites", `${name}.png`),
    )),
    ...cards.flatMap((card) => [
      download(`${sources.artBase}/${card.id}.webp`, join(cache, "art", `${card.id}.webp`)),
      download(card.image, join(cache, "cards", `${card.id}.png`)),
    ]),
  ]);
}

function dataUrl(type, image) {
  return `data:image/${type};base64,${image.toString("base64")}`;
}

async function cardEntry(card, cache) {
  const fullCard = await readFile(join(cache, "cards", `${card.id}.png`));
  const { width, height } = await sharp(fullCard).metadata();
  const [attack, health] = card.stats;
  const [baseAttack, baseHealth] = card.baseStats;
  return {
    label: `${card.name}, атака ${attack}, здоровье ${health}`,
    cardAlt: `${card.name}. Базовые характеристики ${baseAttack} / ${baseHealth}. ${card.text}`,
    id: card.id,
    card: fullCard,
    cardWidth: width,
    cardHeight: height,
  };
}

async function browserEntry({ id, card, ...entry }, portrait) {
  const image = await sharp(portrait.toBuffer("image/png")).webp({ lossless: true }).toBuffer();
  return { ...entry, portrait: dataUrl("webp", image), card: dataUrl("png", card) };
}

async function main() {
  const { values } = parseArgs({
    options: {
      cache: { type: "string", default: join(ROOT, "build", "cache") },
      out: { type: "string", default: join(ROOT, "dist") },
      wordpress: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log("Usage: node build.mjs [--cache DIRECTORY] [--out DIRECTORY] [--wordpress]");
    return;
  }
  const cache = resolve(values.cache);
  const output = resolve(values.out);
  const [cards, sources, template, css, js] = await Promise.all([
    readFile(join(ROOT, "cards.json"), "utf8").then(JSON.parse),
    readFile(join(ROOT, "sources.json"), "utf8").then(JSON.parse),
    readFile(join(ROOT, "web", "index.html"), "utf8"),
    readFile(join(ROOT, "web", "board.css"), "utf8"),
    readFile(join(ROOT, "web", "board.js"), "utf8"),
  ]);
  if (cards.length !== 7) throw new Error("cards.json must contain seven minions");

  await prepareAssets(cache, cards, sources);
  const portraits = await compose(cache, cards, sources.sprites);
  const entries = await Promise.all(cards.map((card) => cardEntry(card, cache)));
  if (values.wordpress) {
    console.log(await packageWordPress(ROOT, output, entries, portraits, css, js));
    return;
  }
  const embedded = await Promise.all(entries.map((entry, index) => browserEntry(entry, portraits[index])));
  const png = join(output, "battlegrounds-seven-minions.png");
  const page = join(output, "battlegrounds-hover.html");
  const payload = JSON.stringify(embedded).replaceAll("<", "\\u003c");

  const html = template
    .replace("__BOARD_CSS__", () => css)
    .replace("__BOARD_JS__", () => js)
    .replace("__ASSETS__", () => payload);

  await mkdir(output, { recursive: true });
  await Promise.all([
    writeFile(png, composeLineup(portraits).toBuffer("image/png")),
    writeFile(page, html),
  ]);
  console.log(png);
  console.log(page);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
