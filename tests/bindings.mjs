import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { renderBoard } from "../mino.mjs";

const examples = {
  php: ["php", "bindings/php/example.php"],
  python: [process.env.PYTHON || "python3", "bindings/python/example.py"],
  csharp: ["dotnet", "run", "--project", "bindings/csharp", "--"],
  rust: ["cargo", "run", "--quiet", "--manifest-path", "bindings/rust/Cargo.toml", "--example", "board", "--"],
  go: ["go", "-C", "bindings/go", "run", "./cmd/example"],
};

for (const [bonus, damage] of [[12, 4], [6, 2]]) {
  const maxHealth = 3 + bonus;
  const reference = await renderBoard({
    mode: "standard", out: "build/bindings-reference",
    cards: [
      { id: "CORE_ULD_723", attack: 1 + bonus, health: 1 + bonus, shield: true },
      { id: "RLK_223", attack: maxHealth, health: maxHealth - damage, maxHealth, gold: true },
      { id: "CORE_ULD_723", attack: 1 + bonus, health: 1, reborn: false },
    ],
  });
  for (const [name, [command, ...args]] of Object.entries(examples)) {
    const run = (hit) => execFileSync(command, [...args, String(bonus), String(hit)],
      { stdio: "pipe", timeout: 120000 });
    run(damage);
    for (const [key, file] of [["png", "standard-minions.png"], ["html", "standard-hover.html"]]) {
      const expected = await readFile(reference[key]);
      const actual = await readFile(`dist/${name}/${file}`);
      assert.ok(expected.equals(actual), `${name} differs from JavaScript: ${file}`);
    }
    if (bonus === 6) {
      assert.throws(() => run(100), (error) => error.stderr?.toString().includes("Invalid attack, health or maxHealth"));
    }
    console.log(`${name} +${bonus} / -${damage}: PNG and HTML match`);
  }
}
