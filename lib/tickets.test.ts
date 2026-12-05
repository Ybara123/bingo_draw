import assert from "node:assert/strict";
import test from "node:test";
import { randomTicket, ticketMatchesPattern, validateTicket } from "./tickets.ts";

test("random tickets use valid column ranges and validate", () => {
  for (let attempt = 0; attempt < 20; attempt++) {
    const ticket = randomTicket();
    assert.equal(ticket[12], null);
    assert.equal(validateTicket(ticket), true);
  }
});

test("manual ticket shape rejects invalid column values", () => {
  const ticket = randomTicket();
  ticket[0] = 16;
  assert.equal(validateTicket(ticket), false);

  const wrongLength = ticket.slice(0, 24);
  assert.equal(validateTicket(wrongLength), false);
});

test("a ticket wins only when its pattern cells are called", () => {
  const ticket = randomTicket();
  const pattern = Array.from({ length: 25 }, () => false);
  pattern[0] = true;

  assert.equal(ticketMatchesPattern(ticket, pattern, new Set([ticket[0] as number])), true);
  assert.equal(ticketMatchesPattern(ticket, pattern, new Set()), false);
  assert.equal(ticketMatchesPattern(ticket, Array.from({ length: 25 }, () => false), new Set()), false);
});
