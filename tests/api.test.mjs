import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { minion, renderBoard } from "../mino.mjs";

const board = JSON.parse(await readFile(new URL("../boards/standard.json", import.meta.url), "utf8"));
const mummy = board.find((card) => card.id === "CORE_ULD_723");

test("independent copies and successive updates preserve base values", () => {
  const buffed = minion(mummy, { attack: 0, health: 12, shield: true });
  const hit = minion(buffed, { health: 8, maxHealth: 12, shield: false });
  assert.deepEqual(hit.stats, [0, 8]);
  assert.equal(hit.maxHealth, 12);
  assert.deepEqual(hit.baseStats, [1, 1]);
  assert.deepEqual(hit.effects, ["reborn"]);
  assert.deepEqual(buffed.effects, ["reborn", "shield"]);
  assert.deepEqual(mummy.stats, [1, 1]);
  assert.deepEqual(minion(hit, { effects: [], wind: true }).effects, ["wind"]);
});

test("reject invalid properties before downloading assets", async () => {
  for (const options of [{ attack: -1 }, { health: 1.5 }, { health: 8, maxHealth: 7 },
    { sheild: true }, { shield: 1 }, { effects: ["oops"] }, { death: true, poison: true }]) {
    assert.throws(() => minion(mummy, options));
  }
  await assert.rejects(renderBoard({ cards: [{ id: "UNKNOWN" }] }), /Unknown minion/);
  await assert.rejects(renderBoard({ cards: [] }), /1–7/);
});

test("render the same ID twice and rerender after damage", async (t) => {
  const out = await mkdtemp(join(tmpdir(), "mino-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const render = (health) => renderBoard({ mode: "standard", out, cards: [
    { id: mummy.id, attack: 7, health, maxHealth: 7, shield: true },
    minion(mummy, { reborn: false }),
  ] });
  const { png, html } = await render(7);
  const before = await readFile(png);
  await render(4);
  assert.ok(!before.equals(await readFile(png)));
  const page = await readFile(html, "utf8");
  assert.match(page, /Мурмия, атака 7, здоровье 4/);
  assert.match(page, /Мурмия, атака 1, здоровье 1/);
  assert.match(page, /Базовые характеристики 1 \/ 1/);
});

test("built-in assets work offline without a writable cache", async (t) => {
  const out = await mkdtemp(join(tmpdir(), "mino-offline-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  t.mock.method(globalThis, "fetch", () => assert.fail("Unexpected asset download"));
  const cache = join(out, "unused-cache");
  const { html } = await renderBoard({ out, cache, mode: "standard", cards: [
    { id: "CORE_ULD_723", shield: true },
    { id: "EX1_021", wind: true, attack: 1024, gold: true },
  ] });
  assert.match(await readFile(html, "utf8"), /атака 1024/);
  const { access } = await import("node:fs/promises");
  await assert.rejects(access(cache), { code: "ENOENT" });
});
