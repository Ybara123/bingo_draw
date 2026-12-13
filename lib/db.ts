import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { Pool, type PoolClient, type QueryResult } from "pg";
import mysql, { type PoolConnection, type ResultSetHeader } from "mysql2/promise";
import {
  ignoreConflict,
  nullSafeEquals,
  toPostgresPlaceholders,
  type DatabaseType,
} from "./db-dialect.ts";

type SqlValue = string | number | bigint | boolean | null | Buffer | Uint8Array;
type Row = Record<string, unknown>;
type RunResult = { changes: number };

type PreparedStatement = {
  all<T extends Row = Row>(...values: SqlValue[]): Promise<T[]>;
  get<T extends Row = Row>(...values: SqlValue[]): Promise<T | undefined>;
  run(...values: SqlValue[]): Promise<RunResult>;
  insert(...values: SqlValue[]): Promise<number>;
};

export type DatabaseExecutor = {
  readonly type: DatabaseType;
  prepare(sql: string): PreparedStatement;
  nullSafeEquals(column: string): string;
  ignoreConflict(sql: string): string;
  lockGame(roomId: number | null): Promise<void>;
};

type DatabaseClient = DatabaseExecutor & {
  transaction<T>(callback: (transaction: DatabaseExecutor) => Promise<T>): Promise<T>;
};

const configuredType = (process.env.DB_TYPE ?? "sqlite").toLowerCase();
if (!["sqlite", "supabase", "mysql"].includes(configuredType)) {
  throw new Error("DB_TYPE must be one of: sqlite, supabase, mysql.");
}

export const databaseType = configuredType as DatabaseType;
const databasePath = process.env.SQLITE_PATH
  || (process.env.VERCEL ? "/tmp/bingo.sqlite" : join(process.cwd(), "data", "bingo.sqlite"));

let sqlite: InstanceType<typeof Database> | undefined;
let postgres: Pool | undefined;
let mysqlPool: mysql.Pool | undefined;
let initialization: Promise<void> | undefined;

function getSqlite() {
  if (!sqlite) {
    if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
    sqlite = new Database(databasePath, { timeout: 30000 });
    sqlite.pragma("busy_timeout = 30000");
  }
  return sqlite;
}

function getDatabaseUrl() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error(`DATABASE_URL is required when DB_TYPE=${databaseType}.`);
  return url;
}

function getPostgresPool() {
  if (!postgres) postgres = new Pool({ connectionString: getDatabaseUrl(), max: 10 });
  return postgres;
}

function getMysqlPool() {
  if (!mysqlPool) {
    mysqlPool = mysql.createPool({
      uri: getDatabaseUrl(),
      connectionLimit: 10,
      waitForConnections: true,
      supportBigNumbers: true,
      bigNumberStrings: false,
    });
  }
  return mysqlPool;
}

function createExecutor(
  type: DatabaseType,
  allRows: (sql: string, values: SqlValue[]) => Promise<Row[]>,
  runStatement: (sql: string, values: SqlValue[]) => Promise<RunResult>,
  insertStatement: (sql: string, values: SqlValue[]) => Promise<number>,
): DatabaseExecutor {
  return {
    type,
    prepare(sql) {
      return {
        all: async <T extends Row = Row>(...values: SqlValue[]): Promise<T[]> =>
          await allRows(sql, values) as T[],
        get: async <T extends Row = Row>(...values: SqlValue[]): Promise<T | undefined> =>
          (await allRows(sql, values))[0] as T | undefined,
        run: (...values) => runStatement(sql, values),
        insert: (...values) => insertStatement(sql, values),
      };
    },
    nullSafeEquals(column) {
      return nullSafeEquals(type, column);
    },
    ignoreConflict(sql) {
      return ignoreConflict(type, sql);
    },
    async lockGame(roomId) {
      if (type === "sqlite") return;
      const lockId = roomId ?? 0;
      const sql = type === "mysql"
        ? "INSERT INTO game_locks (room_id) VALUES (?) ON DUPLICATE KEY UPDATE room_id = VALUES(room_id)"
        : "INSERT INTO game_locks (room_id) VALUES (?) ON CONFLICT(room_id) DO NOTHING";
      await runStatement(sql, [lockId]);
      await allRows("SELECT room_id FROM game_locks WHERE room_id = ? FOR UPDATE", [lockId]);
    },
  };
}

function createSqliteExecutor(connection: InstanceType<typeof Database>): DatabaseExecutor {
  return createExecutor(
    "sqlite",
    async (sql, values) => connection.prepare(sql).all(...values) as Row[],
    async (sql, values) => ({ changes: connection.prepare(sql).run(...values).changes }),
    async (sql, values) => Number(connection.prepare(sql).run(...values).lastInsertRowid),
  );
}

function createPostgresExecutor(target: Pool | PoolClient): DatabaseExecutor {
  const query = async (sql: string, values: SqlValue[]) => {
    const client = target as unknown as {
      query(text: string, params: SqlValue[]): Promise<QueryResult<Row>>;
    };
    const result = await client.query(toPostgresPlaceholders(sql, values.length), values);
    for (const field of result.fields) {
      if (field.dataTypeID === 20) {
        for (const row of result.rows) {
          if (row[field.name] !== null && row[field.name] !== undefined) {
            row[field.name] = Number(row[field.name]);
          }
        }
      }
    }
    return result;
  };

  return createExecutor(
    "supabase",
    async (sql, values) => (await query(sql, values)).rows,
    async (sql, values) => ({ changes: (await query(sql, values)).rowCount ?? 0 }),
    async (sql, values) => {
      const result = await query(`${sql} RETURNING id`, values);
      return Number(result.rows[0]?.id);
    },
  );
}

function createMysqlExecutor(target: mysql.Pool | PoolConnection): DatabaseExecutor {
  const execute = async (sql: string, values: SqlValue[]) => {
    const client = target as unknown as {
      execute(text: string, params: SqlValue[]): Promise<[unknown, unknown]>;
    };
    return client.execute(sql, values);
  };

  return createExecutor(
    "mysql",
    async (sql, values) => {
      const [rows] = await execute(sql, values);
      return rows as Row[];
    },
    async (sql, values) => {
      const [result] = await execute(sql, values);
      return { changes: (result as ResultSetHeader).affectedRows };
    },
    async (sql, values) => {
      const [result] = await execute(sql, values);
      return Number((result as ResultSetHeader).insertId);
    },
  );
}

const POSTGRES_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS draws (
    id SERIAL PRIMARY KEY, room_id INTEGER, number INTEGER NOT NULL CHECK(number BETWEEN 1 AND 75),
    drawn_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(room_id, number)
  )`,
  `CREATE TABLE IF NOT EXISTS player_sessions (
    id SERIAL PRIMARY KEY, token TEXT NOT NULL UNIQUE, ticket_limit INTEGER NOT NULL CHECK(ticket_limit BETWEEN 1 AND 20),
    player_name TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, started_at TIMESTAMPTZ,
    late_join SMALLINT NOT NULL DEFAULT 0, room_id INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS tickets (
    id SERIAL PRIMARY KEY, session_id INTEGER NOT NULL, numbers TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, won SMALLINT NOT NULL DEFAULT 0, winning_number INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS winning_pattern (
    id INTEGER PRIMARY KEY CHECK(id = 1), cells TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS rooms (
    id SERIAL PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, username TEXT NOT NULL,
    password_hash TEXT NOT NULL, password_salt TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS room_sessions (
    token TEXT PRIMARY KEY, room_id INTEGER NOT NULL, expires_at TIMESTAMPTZ NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS room_crew (
    room_id INTEGER PRIMARY KEY, username TEXT NOT NULL, password_hash TEXT NOT NULL, password_salt TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS crew_sessions (
    token TEXT PRIMARY KEY, room_id INTEGER NOT NULL, expires_at TIMESTAMPTZ NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS room_patterns (
    room_id INTEGER PRIMARY KEY, cells TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS room_settings (
    room_id INTEGER PRIMARY KEY, background_color TEXT NOT NULL, accent_color TEXT NOT NULL
  )`,
  "CREATE TABLE IF NOT EXISTS game_locks (room_id INTEGER PRIMARY KEY)",
  `CREATE TABLE IF NOT EXISTS bingo_claims (
    id SERIAL PRIMARY KEY, ticket_id INTEGER NOT NULL UNIQUE, session_id INTEGER NOT NULL,
    room_id INTEGER, claimed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  "ALTER TABLE public.draws ENABLE ROW LEVEL SECURITY",
  "ALTER TABLE public.player_sessions ENABLE ROW LEVEL SECURITY",
  "ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY",
  "ALTER TABLE public.winning_pattern ENABLE ROW LEVEL SECURITY",
  "ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY",
  "ALTER TABLE public.room_sessions ENABLE ROW LEVEL SECURITY",
  "ALTER TABLE public.room_crew ENABLE ROW LEVEL SECURITY",
  "ALTER TABLE public.crew_sessions ENABLE ROW LEVEL SECURITY",
  "ALTER TABLE public.room_patterns ENABLE ROW LEVEL SECURITY",
  "ALTER TABLE public.room_settings ENABLE ROW LEVEL SECURITY",
  "ALTER TABLE public.game_locks ENABLE ROW LEVEL SECURITY",
  "ALTER TABLE public.bingo_claims ENABLE ROW LEVEL SECURITY",
];

const MYSQL_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS draws (
    id INTEGER NOT NULL AUTO_INCREMENT PRIMARY KEY, room_id INTEGER NULL, number INTEGER NOT NULL,
    drawn_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE KEY draws_room_number (room_id, number),
    CHECK(number BETWEEN 1 AND 75)
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS player_sessions (
    id INTEGER NOT NULL AUTO_INCREMENT PRIMARY KEY, token VARCHAR(64) NOT NULL UNIQUE,
    ticket_limit INTEGER NOT NULL, player_name TEXT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    started_at VARCHAR(32) NULL, late_join SMALLINT NOT NULL DEFAULT 0, room_id INTEGER NULL,
    CHECK(ticket_limit BETWEEN 1 AND 20)
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER NOT NULL AUTO_INCREMENT PRIMARY KEY, session_id INTEGER NOT NULL, numbers TEXT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, won SMALLINT NOT NULL DEFAULT 0, winning_number INTEGER NULL
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS winning_pattern (
    id INTEGER NOT NULL PRIMARY KEY, cells TEXT NOT NULL, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK(id = 1)
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS rooms (
    id INTEGER NOT NULL AUTO_INCREMENT PRIMARY KEY, name VARCHAR(255) NOT NULL, slug VARCHAR(191) NOT NULL UNIQUE,
    username VARCHAR(191) NOT NULL, password_hash VARCHAR(255) NOT NULL, password_salt VARCHAR(255) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS room_sessions (
    token VARCHAR(64) NOT NULL PRIMARY KEY, room_id INTEGER NOT NULL, expires_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS room_crew (
    room_id INTEGER NOT NULL PRIMARY KEY, username VARCHAR(191) NOT NULL,
    password_hash VARCHAR(255) NOT NULL, password_salt VARCHAR(255) NOT NULL
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS crew_sessions (
    token VARCHAR(64) NOT NULL PRIMARY KEY, room_id INTEGER NOT NULL, expires_at VARCHAR(32) NOT NULL
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS room_patterns (
    room_id INTEGER NOT NULL PRIMARY KEY, cells TEXT NOT NULL, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS room_settings (
    room_id INTEGER NOT NULL PRIMARY KEY, background_color VARCHAR(7) NOT NULL, accent_color VARCHAR(7) NOT NULL
  ) ENGINE=InnoDB`,
  "CREATE TABLE IF NOT EXISTS game_locks (room_id INTEGER NOT NULL PRIMARY KEY) ENGINE=InnoDB",
  `CREATE TABLE IF NOT EXISTS bingo_claims (
    id INTEGER NOT NULL AUTO_INCREMENT PRIMARY KEY, ticket_id INTEGER NOT NULL UNIQUE, session_id INTEGER NOT NULL,
    room_id INTEGER NULL, claimed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`,
];

function initializeSqlite() {
  const connection = getSqlite();
  connection.pragma("journal_mode = WAL");
  const initialize = connection.transaction(() => {
    connection.exec(`
      CREATE TABLE IF NOT EXISTS draws (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        number INTEGER NOT NULL UNIQUE CHECK(number BETWEEN 1 AND 75),
        drawn_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS player_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        token TEXT NOT NULL UNIQUE,
        ticket_limit INTEGER NOT NULL CHECK(ticket_limit BETWEEN 1 AND 20),
        player_name TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        started_at TEXT,
        late_join INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS tickets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id INTEGER NOT NULL,
        numbers TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(session_id) REFERENCES player_sessions(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS winning_pattern (
        id INTEGER PRIMARY KEY CHECK(id = 1),
        cells TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS rooms (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        username TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS room_sessions (
        token TEXT PRIMARY KEY,
        room_id INTEGER NOT NULL,
        expires_at TEXT NOT NULL,
        FOREIGN KEY(room_id) REFERENCES rooms(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS room_crew (
        room_id INTEGER PRIMARY KEY,
        username TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        FOREIGN KEY(room_id) REFERENCES rooms(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS crew_sessions (
        token TEXT PRIMARY KEY,
        room_id INTEGER NOT NULL,
        expires_at TEXT NOT NULL,
        FOREIGN KEY(room_id) REFERENCES rooms(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS room_patterns (
        room_id INTEGER PRIMARY KEY,
        cells TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(room_id) REFERENCES rooms(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS room_settings (
        room_id INTEGER PRIMARY KEY,
        background_color TEXT NOT NULL,
        accent_color TEXT NOT NULL,
        FOREIGN KEY(room_id) REFERENCES rooms(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS game_locks (room_id INTEGER PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS bingo_claims (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ticket_id INTEGER NOT NULL UNIQUE,
        session_id INTEGER NOT NULL,
        room_id INTEGER,
        claimed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);

    const drawColumns = connection.prepare("PRAGMA table_info(draws)").all() as { name: string }[];
    if (!drawColumns.some(({ name }) => name === "room_id")) {
      connection.exec(`
        ALTER TABLE draws RENAME TO draws_legacy;
        CREATE TABLE draws (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          room_id INTEGER,
          number INTEGER NOT NULL CHECK(number BETWEEN 1 AND 75),
          drawn_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(room_id, number)
        );
        INSERT INTO draws (number, drawn_at) SELECT number, drawn_at FROM draws_legacy;
        DROP TABLE draws_legacy;
      `);
    }

    const sessionColumns = connection.prepare("PRAGMA table_info(player_sessions)").all() as { name: string }[];
    for (const [column, definition] of [
      ["player_name", "TEXT"],
      ["room_id", "INTEGER"],
      ["late_join", "INTEGER NOT NULL DEFAULT 0"],
    ]) {
      if (!sessionColumns.some(({ name }) => name === column)) {
        connection.exec(`ALTER TABLE player_sessions ADD COLUMN ${column} ${definition}`);
      }
    }

    const ticketColumns = connection.prepare("PRAGMA table_info(tickets)").all() as { name: string }[];
    for (const [column, definition] of [
      ["won", "INTEGER NOT NULL DEFAULT 0"],
      ["winning_number", "INTEGER"],
    ]) {
      if (!ticketColumns.some(({ name }) => name === column)) {
        connection.exec(`ALTER TABLE tickets ADD COLUMN ${column} ${definition}`);
      }
    }
  });
  initialize.immediate();
}

async function initializeDatabase() {
  if (databaseType === "sqlite") {
    initializeSqlite();
  } else if (databaseType === "supabase") {
    const pool = getPostgresPool();
    for (const statement of POSTGRES_SCHEMA) await pool.query(statement);
  } else {
    const pool = getMysqlPool();
    for (const statement of MYSQL_SCHEMA) await pool.query(statement);
  }
}

function ensureInitialized() {
  initialization ??= initializeDatabase().catch((cause) => {
    initialization = undefined;
    throw cause;
  });
  return initialization;
}

function createMainExecutor(): DatabaseExecutor {
  if (databaseType === "sqlite") return createSqliteExecutor(getSqlite());
  const executor = () => databaseType === "supabase"
    ? createPostgresExecutor(getPostgresPool())
    : createMysqlExecutor(getMysqlPool());
  return createExecutor(
    databaseType,
    async (sql, values) => executor().prepare(sql).all(...values),
    async (sql, values) => executor().prepare(sql).run(...values),
    async (sql, values) => executor().prepare(sql).insert(...values),
  );
}

const rawExecutor = createMainExecutor();
const db: DatabaseClient = {
  ...rawExecutor,
  prepare(sql) {
    const statement = rawExecutor.prepare(sql);
    return {
      all: async (...values) => {
        await ensureInitialized();
        return statement.all(...values);
      },
      get: async (...values) => {
        await ensureInitialized();
        return statement.get(...values);
      },
      run: async (...values) => {
        await ensureInitialized();
        return statement.run(...values);
      },
      insert: async (...values) => {
        await ensureInitialized();
        return statement.insert(...values);
      },
    };
  },
  async transaction(callback) {
    await ensureInitialized();
    if (databaseType === "sqlite") {
      const connection = new Database(databasePath, { timeout: 30000 });
      connection.pragma("busy_timeout = 30000");
      try {
        connection.exec("BEGIN IMMEDIATE");
        const result = await callback(createSqliteExecutor(connection));
        connection.exec("COMMIT");
        return result;
      } catch (cause) {
        if (connection.inTransaction) connection.exec("ROLLBACK");
        throw cause;
      } finally {
        connection.close();
      }
    }

    if (databaseType === "supabase") {
      const connection = await getPostgresPool().connect();
      let started = false;
      try {
        await connection.query("BEGIN");
        started = true;
        const result = await callback(createPostgresExecutor(connection));
        await connection.query("COMMIT");
        started = false;
        return result;
      } catch (cause) {
        if (started) await connection.query("ROLLBACK");
        throw cause;
      } finally {
        connection.release();
      }
    }

    const connection = await getMysqlPool().getConnection();
    let started = false;
    try {
      await connection.beginTransaction();
      started = true;
      const result = await callback(createMysqlExecutor(connection));
      await connection.commit();
      started = false;
      return result;
    } catch (cause) {
      if (started) await connection.rollback();
      throw cause;
    } finally {
      connection.release();
    }
  },
};

export default db;
