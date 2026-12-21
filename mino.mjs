import { createHash, randomUUID } from "node:crypto";
import { access, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { readFileSync } from "node:fs";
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


const config = (file) => JSON.parse(readFileSync(join(ROOT, file), "utf8"));
const sources = config("sources.json");
const modes = config("boards/modes.json");
const supported = new Set(["taunt", "gold", ...Object.keys(sources.layers)]);

/** Apply a snapshot to a card or to the result of a previous call. */
export function minion(base, options = {}) {
  const { attack = base.stats[0], health = base.stats[1], maxHealth = base.maxHealth,
    effects = base.effects, ...flags } = options;
  if (![attack, health, ...base.baseStats].every((n) => Number.isSafeInteger(n) && n >= 0)
      || (maxHealth !== undefined && (!Number.isSafeInteger(maxHealth) || maxHealth < health))) {
    throw new RangeError(`Invalid attack, health or maxHealth for ${base.id}`);
  }
  if (!Array.isArray(effects)) throw new TypeError("effects must be an array");
  const active = new Set(effects);
  for (const key of active) {
    if (!supported.has(key)) throw new Error("Unknown effect: " + key);
  }
  for (const [key, enabled] of Object.entries(flags)) {
    if (!supported.has(key)) throw new Error("Unknown property: " + key);
    if (typeof enabled !== "boolean") throw new TypeError(key + " must be true or false");
    if (enabled) active.add(key);
    else active.delete(key);
  }
  if (["trigger", "death", "poison"].filter((key) => active.has(key)).length > 1) {
    throw new Error("Choose one bottom icon: trigger, death or poison");
  }
  return { ...base, baseStats: [...base.baseStats], stats: [attack, health], maxHealth, effects: [...active] };
}

function resolveCard(input, preset) {
  if (!input || typeof input.id !== "string" || !/^[a-zA-Z0-9_]+$/.test(input.id)) {
    throw new Error("Expected a minion with a valid id");
  }
  if (Object.hasOwn(input, "baseStats")) {
    if (![input.stats, input.baseStats].every((pair) => Array.isArray(pair) && pair.length === 2)
        || typeof input.image !== "string" || typeof input.name !== "string") {
      throw new Error("Invalid minion: " + input.id);
    }
    return minion(input);
  }
  const { id, ...options } = input;
  const base = preset.find((card) => card.id === id);
  if (!base) throw new Error(`Unknown minion ${id} in this mode. Supply a full card or change mode.`);
  return minion(base, options);
}

/** Render an ordered list of full cards or { id, attack, health, ...flags } overrides. */
export async function renderBoard({
  mode = "battlegrounds", cards: inputs, cache: cacheDir = join(ROOT, "build/cache"),
  out = join(ROOT, "dist"), wordpress = false,
} = {}) {
  if (!Object.hasOwn(modes, mode)) throw new Error("Unknown mode: " + mode);
  const preset = config(mode === "battlegrounds" ? "cards.json" : `boards/${mode}.json`);
  if (inputs === undefined) inputs = preset;
  if (!Array.isArray(inputs) || !inputs.length || inputs.length > 7) throw new Error("Expected 1–7 minions");
  const cards = inputs.map((input) => resolveCard(input, preset));
  const cache = resolve(cacheDir);
  const output = resolve(out);
  const [template, css, js] = await Promise.all([
    readFile(join(ROOT, "web", "index.html"), "utf8"),
    readFile(join(ROOT, "web", "board.css"), "utf8"),
    readFile(join(ROOT, "web", "board.js"), "utf8"),
  ]);
  await prepareAssets(cache, cards, sources);
  const portraits = await compose(cache, cards, sources);
  const entries = await Promise.all(cards.map((card) => cardEntry(card, cache)));
  if (wordpress) {
    const zip = await packageWordPress(ROOT, output, entries, portraits, css, js, modes[mode]);
    return { zip };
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
  return { png, html: page };
}
