export type BingoTicket = (number | null)[];

const COLUMN_RANGES = [
  [1, 15],
  [16, 30],
  [31, 45],
  [46, 60],
  [61, 75],
] as const;

export function randomTicket(): BingoTicket {
  const ticket: BingoTicket = Array.from({ length: 25 }, () => null);

  for (let column = 0; column < 5; column++) {
    const [minimum, maximum] = COLUMN_RANGES[column];
    const pool = Array.from({ length: maximum - minimum + 1 }, (_, index) => minimum + index);

    for (let row = 0; row < 5; row++) {
      if (row * 5 + column === 12) continue;
      const poolIndex = Math.floor(Math.random() * pool.length);
      ticket[row * 5 + column] = pool.splice(poolIndex, 1)[0];
    }
  }

  return ticket;
}

export function validateTicket(value: unknown): value is BingoTicket {
  if (!Array.isArray(value) || value.length !== 25 || value[12] !== null) return false;

  const allNumbers = new Set<number>();
  for (let column = 0; column < 5; column++) {
    const [minimum, maximum] = COLUMN_RANGES[column];
    for (let row = 0; row < 5; row++) {
      const index = row * 5 + column;
      if (index === 12) continue;
      const number = value[index];
      if (!Number.isInteger(number) || (number as number) < minimum || (number as number) > maximum) return false;
      if (allNumbers.has(number as number)) return false;
      allNumbers.add(number as number);
    }
  }

  return true;
}

export function ticketMatchesPattern(
  ticket: BingoTicket,
  pattern: boolean[],
  calledNumbers: ReadonlySet<number>,
): boolean {
  if (pattern.length !== 25) return false;

  const selected = pattern.filter((cell, index) => cell && index !== 12).length;
  if (selected === 0) return false;

  return pattern.every((cell, index) =>
    !cell || index === 12 || (typeof ticket[index] === "number" && calledNumbers.has(ticket[index] as number)),
  );
}
