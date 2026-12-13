export type DatabaseType = "sqlite" | "supabase" | "mysql";

export function toPostgresPlaceholders(sql: string, valueCount: number) {
  let index = 0;
  let quote = "";
  let converted = "";

  for (let cursor = 0; cursor < sql.length; cursor += 1) {
    const character = sql[cursor];
    if (quote) {
      converted += character;
      if (character === quote) {
        if (sql[cursor + 1] === quote) {
          converted += sql[cursor + 1];
          cursor += 1;
        } else {
          quote = "";
        }
      } else if (character === "\\" && quote === "'" && cursor + 1 < sql.length) {
        converted += sql[cursor + 1];
        cursor += 1;
      }
    } else if (character === "'" || character === '"' || character === "`") {
      quote = character;
      converted += character;
    } else if (character === "?") {
      converted += `$${++index}`;
    } else {
      converted += character;
    }
  }

  if (index !== valueCount) {
    throw new Error(`SQL has ${index} placeholders but received ${valueCount} values.`);
  }
  return converted;
}

export function nullSafeEquals(type: DatabaseType, column: string) {
  if (!/^[a-zA-Z_][\w.]*$/.test(column)) throw new Error("Invalid database column name.");
  if (type === "mysql") return `${column} <=> ?`;
  if (type === "supabase") return `${column} IS NOT DISTINCT FROM ?`;
  return `${column} IS ?`;
}

export function ignoreConflict(type: DatabaseType, sql: string) {
  if (!/^\s*INSERT INTO\b/i.test(sql)) throw new Error("Conflict ignoring requires an INSERT statement.");
  if (type === "sqlite") return sql.replace(/^(\s*)INSERT INTO/i, "$1INSERT OR IGNORE INTO");
  if (type === "mysql") return sql.replace(/^(\s*)INSERT INTO/i, "$1INSERT IGNORE INTO");
  return `${sql} ON CONFLICT DO NOTHING`;
}
