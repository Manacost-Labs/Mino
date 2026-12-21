import { createHash, randomUUID } from "node:crypto";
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

function cardPath(cache, card) {
  const key = createHash("sha256").update(card.image).digest("hex").slice(0, 16);
  return join(cache, "cards", `${card.id}-${key}.png`);
}

async function prepareAssets(cache, cards, sources) {
  const effects = new Set(cards.flatMap((card) => card.effects));
  const required = ["Belwe.ttf"];
  if (effects.has("wind")) required.push("wind1.png", "wind-curl.obj");
  if (effects.has("reborn")) required.push("reborn.png");
  for (const name of required) {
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
      download(card.image, cardPath(cache, card)),
    ]),
  ]);
}

function dataUrl(type, image) {
  return `data:image/${type};base64,${image.toString("base64")}`;
}

async function cardEntry(card, cache) {
  const fullCard = await readFile(cardPath(cache, card));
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
      mode: { type: "string", default: "battlegrounds" },
      cards: { type: "string" },
      wordpress: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log("Usage: node build.mjs [--cache DIRECTORY] [--out DIRECTORY] [--mode battlegrounds|standard|wild|arena|brawl] [--cards FILE] [--wordpress]");
    return;
  }
  const cache = resolve(values.cache);
  const output = resolve(values.out);
  const modes = JSON.parse(await readFile(join(ROOT, "boards/modes.json"), "utf8"));
  const mode = values.mode;
  if (!Object.hasOwn(modes, mode)) throw new Error("Unknown mode: " + mode);
  const preset = mode === "battlegrounds" ? "cards.json" : `boards/${mode}.json`;
  const [cards, sources, template, css, js] = await Promise.all([
    readFile(values.cards ?? join(ROOT, preset), "utf8").then(JSON.parse),
    readFile(join(ROOT, "sources.json"), "utf8").then(JSON.parse),
    readFile(join(ROOT, "web", "index.html"), "utf8"),
    readFile(join(ROOT, "web", "board.css"), "utf8"),
    readFile(join(ROOT, "web", "board.js"), "utf8"),
  ]);
  if (!Array.isArray(cards) || !cards.length || cards.length > 7) throw new Error("Expected 1–7 minions");
  const effects = new Set(["taunt", "gold", ...Object.keys(sources.layers)]);
  for (const card of cards) {
    if (!/^[a-zA-Z0-9_]+$/.test(card.id) || !Array.isArray(card.effects)
        || card.effects.some((key) => !effects.has(key))
        || ![card.stats, card.baseStats].every((pair) => Array.isArray(pair)
          && pair.length === 2 && pair.every(Number.isSafeInteger))) {
      throw new Error("Invalid minion or unknown effect: " + card.id);
    }
  }

  await prepareAssets(cache, cards, sources);
  const portraits = await compose(cache, cards, sources);
  const entries = await Promise.all(cards.map((card) => cardEntry(card, cache)));
  if (values.wordpress) {
    console.log(await packageWordPress(ROOT, output, entries, portraits, css, js, modes[mode]));
    return;
  }
  const embedded = await Promise.all(entries.map((entry, index) => browserEntry(entry, portraits[index])));
  const png = join(output, mode === "battlegrounds" && cards.length === 7 ? "battlegrounds-seven-minions.png" : mode + "-minions.png");
  const page = join(output, mode + "-hover.html");
  const payload = JSON.stringify(embedded).replaceAll("<", "\\u003c");

  const html = template.replaceAll("__TITLE__", modes[mode])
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
