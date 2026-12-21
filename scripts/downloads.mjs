import { createHash, randomUUID } from "node:crypto";
import { access, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import sharp from "sharp";

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

export async function download(url, destination) {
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

export function cardPath(cache, card) {
  const key = createHash("sha256").update(card.image).digest("hex").slice(0, 16);
  return join(cache, "cards", `${card.id}-${key}.png`);
}
