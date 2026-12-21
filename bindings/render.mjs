import { renderBoard } from "../mino.mjs";
import { json } from "node:stream/consumers";

// One request per process. Reserve stdout for the machine-readable result.
try {
  const request = await json(process.stdin);
  if (!request || typeof request !== "object" || Array.isArray(request)) {
    throw new TypeError("Expected a board object");
  }
  if (request.cards === null) delete request.cards; // A nil Go slice selects the preset.
  request.out ??= "dist";
  console.log(JSON.stringify(await renderBoard(request)));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
