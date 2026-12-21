import { json } from "node:stream/consumers";
import { renderBoard } from "./mino.mjs";

// Меняйте числа и свойства здесь. Можно передать бонус и урон из командной строки.
const bonus = Number(process.argv[2] ?? 6);
const damage = Number(process.argv[3] ?? 2);
const maxHealth = 3 + bonus;

const files = await renderBoard(process.argv[2] === "--json" ? await json(process.stdin) : {
  mode: "standard",
  out: "dist/example",
  cards: [
    { id: "CORE_ULD_723", attack: 1 + bonus, health: 1 + bonus, shield: true },
    { id: "RLK_223", attack: 3 + bonus, health: maxHealth - damage, maxHealth, gold: true },
    { id: "CORE_ULD_723", attack: 1 + bonus, health: 1, reborn: false },
  ],
});

console.log(JSON.stringify(files));
