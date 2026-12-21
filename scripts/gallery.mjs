import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

const root = join(import.meta.dirname, "..");
const { values } = parseArgs({ options: {
  out: { type: "string", default: join(root, "dist") },
  cache: { type: "string", default: join(root, "build/cache") },
} });
const modes = JSON.parse(await readFile(join(root, "boards/modes.json"), "utf8"));
const sections = [];
for (const [mode, title] of Object.entries(modes)) {
  execFileSync(process.execPath, [join(root, "build.mjs"), "--mode", mode,
    "--out", values.out, "--cache", values.cache], { stdio: "inherit" });
  const html = await readFile(join(values.out, mode + "-hover.html"), "utf8");
  const board = html.slice(html.indexOf("<main "), html.indexOf("</main>") + 7);
  sections.push(`<section><h2>${title}</h2>${board.replace("<main ", "<div ").replace("</main>", "</div>")}</section>`);
}
const web = (file) => readFile(join(root, "web", file), "utf8");
await writeFile(join(values.out, "index.html"), `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mino · Существа Hearthstone на поле</title>
<style>
body{margin:0 auto;max-width:1120px;padding:24px 12px 64px;background:#141721;color:#fff;font:16px system-ui}
h1{margin:0;font-size:32px} h2{font-size:18px;margin:0 0 8px} p{color:#bdc6da;line-height:1.55}
section{padding:20px 0;border-top:1px solid #ffffff24}
${await web("board.css")}
</style></head><body><main><h1>Mino</h1>
<p>Наведите указатель, выберите существо клавишей Tab или коснитесь его, чтобы открыть карту.
Арена и Потасовка показаны на примерах.</p>
${sections.join("\n")}</main><script>${await web("board.js")}</script></body></html>`);
