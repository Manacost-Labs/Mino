import { join } from "node:path";
import { createCanvas, GlobalFonts, ImageData, loadImage } from "@napi-rs/canvas";
import { renderWind } from "./wind.mjs";

const SCALE = 2;
const WIDTH = 300 * SCALE;
const HEIGHT = 350 * SCALE;
const FONT = "Battlegrounds Belwe";

function readPixels(image) {
  const canvas = createCanvas(image.width, image.height);
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, image.width, image.height).data;
}

function frameAperture(frame) {
  const { width, height } = frame;
  const pixels = readPixels(frame);
  const hole = new Uint8Array(width * height);
  const queue = new Int32Array(hole.length);
  const seed = width * 160 + 150;
  let count = 0;
  let left = width;
  let right = 0;
  let top = height;
  let bottom = 0;
  function enqueue(index) {
    if (hole[index] || pixels[index * 4 + 3] > 145) return;
    hole[index] = 1;
    queue[count++] = index;
  }
  enqueue(seed);
  for (let read = 0; read < count; read++) {
    const index = queue[read];
    const x = index % width;
    const y = Math.floor(index / width);
    left = Math.min(left, x);
    right = Math.max(right, x + 1);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y + 1);
    if (x > 0) enqueue(index - 1);
    if (x + 1 < width) enqueue(index + 1);
    if (y > 0) enqueue(index - width);
    if (y + 1 < height) enqueue(index + width);
  }
  if (left <= 60 || left >= 80) throw new Error("Unexpected portrait frame aperture");

  // Extend the aperture two pixels under the original rim.
  const maskPixels = new Uint8ClampedArray(width * height * 4);
  for (const index of queue.subarray(0, count)) {
    const x = index % width;
    const y = Math.floor(index / width);
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        maskPixels[((y + dy) * width + x + dx) * 4 + 3] = 255;
      }
    }
  }
  const mask = createCanvas(width, height);
  mask.getContext("2d").putImageData(new ImageData(maskPixels, width, height), 0, 0);
  return { mask, left, right, top, bottom };
}

function artworkBounds(image) {
  const { width, height } = image;
  const pixels = readPixels(image);
  let left = 0;
  let top = 0;
  let right = width;
  let bottom = height;
  function whiteRatio(start, stride, count) {
    let white = 0;
    for (let index = 0; index < count; index++) {
      const pixel = (start + index * stride) * 4;
      if (Math.min(pixels[pixel], pixels[pixel + 1], pixels[pixel + 2]) >= 244) white++;
    }
    return white / count;
  }
  while (left < 100 && whiteRatio(left, width, height) > 0.94) left++;
  while (right > width - 100 && whiteRatio(right - 1, width, height) > 0.94) right--;
  while (top < 60 && whiteRatio(top * width, 1, width) > 0.94) top++;
  while (bottom > height - 60 && whiteRatio((bottom - 1) * width, 1, width) > 0.94) bottom--;
  return { left, top, width: right - left, height: bottom - top };
}

function clippedPortrait(art, aperture) {
  const bounds = artworkBounds(art);
  const margin = 3;
  const targetWidth = (aperture.right - aperture.left + margin * 2) * SCALE;
  const targetHeight = (aperture.bottom - aperture.top + margin * 2) * SCALE;
  const zoom = Math.max(targetWidth / bounds.width, targetHeight / bounds.height);
  const sourceWidth = targetWidth / zoom;
  const sourceHeight = targetHeight / zoom;
  const layer = createCanvas(WIDTH, HEIGHT);
  const context = layer.getContext("2d");
  context.imageSmoothingQuality = "high";
  context.drawImage(
    art,
    bounds.left + (bounds.width - sourceWidth) * 0.50,
    bounds.top + (bounds.height - sourceHeight) * 0.46,
    sourceWidth, sourceHeight,
    (aperture.left - margin) * SCALE, (aperture.top - margin) * SCALE,
    targetWidth, targetHeight,
  );
  context.globalCompositeOperation = "destination-in";
  context.drawImage(aperture.mask, 0, 0, WIDTH, HEIGHT);
  return layer;
}

// Import additional portraits without loading Unity textures or the client font.
export async function framedPortrait(artPath, framePath) {
  const [art, frame] = await Promise.all([loadImage(artPath), loadImage(framePath)]);
  const portrait = clippedPortrait(art, frameAperture(frame));
  portrait.getContext("2d").drawImage(frame, 0, 0, WIDTH, HEIGHT);
  return portrait.toBuffer("image/png");
}

function formatStat(value) {
  if (value < 1000) return String(value);
  return (value / 1000).toFixed(1).replace(/\.0$/, "").replace(".", ",") + "k";
}

function playPortrait(card, art, sprites, apertures, wind, { stats, layers }) {
  const effect = new Set(card.effects);
  const frame = "inplay_minion" + (effect.has("gold") ? "_premium" : "");
  const canvas = createCanvas(WIDTH, HEIGHT);
  const context = canvas.getContext("2d");
  context.imageSmoothingQuality = "high";
  function layer(name) {
    context.drawImage(sprites[name], 0, 0, WIDTH, HEIGHT);
  }
  if (effect.has("taunt")) layer(effect.has("gold") ? "inplay_minion_taunt_premium" : "inplay_minion_taunt");
  context.drawImage(clippedPortrait(art, apertures[frame]), 0, 0);
  layer(frame);
  for (const [key, sprite] of Object.entries(layers)) {
    if (!effect.has(key)) continue;
    if (key === "wind") context.drawImage(wind, 0, 0);
    else layer(key === "legendary" && effect.has("gold") ? sprite + "_premium" : sprite);
  }

  context.strokeStyle = "#0e120d";
  context.lineJoin = "round";
  context.font = `${stats.fontSize * SCALE}px "${FONT}"`;
  context.lineWidth = 6 * SCALE;
  for (const [index, raw] of card.stats.entries()) {
    const center = stats.centers[index];
    const base = card.baseStats[index];
    const damaged = index === 1 && raw < (card.maxHealth ?? base);
    context.fillStyle = damaged ? "#ff2424" : raw > base ? "#00ef00" : "#ffffff";
    // Center the visible ink, including the outline and any decimal comma.
    const stat = formatStat(raw);
    const m = context.measureText(stat);
    const inkWidth = m.actualBoundingBoxLeft + m.actualBoundingBoxRight + context.lineWidth;
    const inkHeight = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent + context.lineWidth;
    context.save();
    context.translate(center[0] * SCALE, center[1] * SCALE);
    context.scale(Math.min(1, stats.maxWidth * SCALE / inkWidth), Math.min(1, stats.maxHeight * SCALE / inkHeight));
    const x = (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2;
    const y = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
    context.strokeText(stat, x, y);
    context.fillText(stat, x, y);
    context.restore();
  }
  return canvas;
}

export async function compose(cache, cards, sources) {
  const client = join(cache, "client");
  if (!GlobalFonts.registerFromPath(join(client, "Belwe.ttf"), FONT)) {
    throw new Error("The client Belwe.ttf could not be loaded");
  }
  const sprites = Object.fromEntries(await Promise.all(
    sources.sprites.map(async (name) => [name, await loadImage(join(cache, "sprites", name + ".png"))]),
  ));
  if (cards.some((card) => card.effects.includes("reborn"))) {
    sprites.reborn = await loadImage(join(client, "reborn.png"));
  }
  const apertures = Object.fromEntries(
    ["inplay_minion", "inplay_minion_premium"]
      .map((name) => [name, frameAperture(sprites[name])]),
  );
  const wind = cards.some((card) => card.effects.includes("wind"))
    ? await renderWind(client, WIDTH, HEIGHT, SCALE)
    : null;
  return Promise.all(cards.map(async (card) => playPortrait(
    card, await loadImage(join(cache, "art", card.id + ".webp")), sprites, apertures, wind, sources,
  )));
}

export function composeLineup(portraits) {
  const stride = 263 * SCALE;
  const canvas = createCanvas((portraits.length - 1) * stride + WIDTH, HEIGHT);
  const { width, height } = canvas;
  const context = canvas.getContext("2d");
  portraits.forEach((art, index) => context.drawImage(art, index * stride, 0));
  const pixels = context.getImageData(0, 0, width, height).data;
  let left = width;
  let right = 0;
  let top = height;
  let bottom = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!pixels[(y * width + x) * 4 + 3]) continue;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
    }
  }
  const padding = 10 * SCALE;
  const x = Math.max(0, left - padding);
  const y = Math.max(0, top - padding);
  const cropped = createCanvas(Math.min(width, right + padding) - x, Math.min(height, bottom + padding) - y);
  cropped.getContext("2d").drawImage(canvas, -x, -y);
  return cropped;
}
