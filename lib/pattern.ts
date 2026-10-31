export function parsePattern(saved: string | null): boolean[] {
  try {
    const pattern: unknown = JSON.parse(saved ?? "null");
    if (Array.isArray(pattern) && pattern.length === 25 && pattern.every((cell) => typeof cell === "boolean")) {
      return pattern;
    }
  } catch {
    // Ignore invalid saved data and use a blank pattern.
  }
  return Array.from({ length: 25 }, () => false);
}
