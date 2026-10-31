import { randomInt } from "node:crypto";

export function drawNumber(remaining: readonly number[]): number | null {
  if (remaining.length === 0) return null;
  return remaining[randomInt(remaining.length)]!;
}
