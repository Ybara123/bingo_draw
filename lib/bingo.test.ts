import assert from "node:assert/strict";
import test from "node:test";
import { BINGO_NUMBERS, bingoLetter } from "./bingo.ts";
import { drawNumber } from "./draw.ts";

test("draws every number once, then reports an empty pool", () => {
  const remaining = [...BINGO_NUMBERS];
  const called = new Set<number>();

  while (remaining.length > 0) {
    const number = drawNumber(remaining);
    assert.ok(number !== null && remaining.includes(number));
    called.add(number);
    remaining.splice(remaining.indexOf(number), 1);
  }

  assert.equal(called.size, 75);
  assert.equal(drawNumber(remaining), null);
});

test("maps number boundaries to the standard bingo columns", () => {
  assert.deepEqual(
    [1, 15, 16, 30, 31, 45, 46, 60, 61, 75].map(bingoLetter),
    ["B", "B", "I", "I", "N", "N", "G", "G", "O", "O"],
  );
});
