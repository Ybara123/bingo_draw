export const BINGO_NUMBERS = Array.from({ length: 75 }, (_, index) => index + 1);

export function bingoLetter(number: number): string {
  if (number <= 15) return "B";
  if (number <= 30) return "I";
  if (number <= 45) return "N";
  if (number <= 60) return "G";
  return "O";
}
