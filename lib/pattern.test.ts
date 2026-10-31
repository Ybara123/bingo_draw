import assert from "node:assert/strict";
import test from "node:test";
import { parsePattern } from "./pattern.ts";

test("loads a valid 25-space pattern", () => {
  const saved = Array.from({ length: 25 }, (_, index) => index % 2 === 0);
  assert.deepEqual(parsePattern(JSON.stringify(saved)), saved);
});

test("uses a blank pattern for invalid or malformed saved data", () => {
  const blank = Array.from({ length: 25 }, () => false);
  assert.deepEqual(parsePattern("not json"), blank);
  assert.deepEqual(parsePattern(JSON.stringify([true, false])), blank);
  assert.deepEqual(parsePattern(JSON.stringify(Array.from({ length: 25 }, () => 1))), blank);
});
