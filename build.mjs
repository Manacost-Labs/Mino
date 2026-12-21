import { parseArgs } from "node:util";
import { readFile } from "node:fs/promises";
import { renderBoard } from "./mino.mjs";

async function main() {
  const { values } = parseArgs({
    options: {
      cache: { type: "string" },
      out: { type: "string" },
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
  const cards = values.cards === undefined ? undefined : JSON.parse(await readFile(values.cards, "utf8"));
  const files = await renderBoard({ ...values, cards });
  for (const file of Object.values(files)) console.log(file);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
