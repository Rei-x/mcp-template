import { Database } from "bun:sqlite";

type GetOptions = "text" | "json" | { type?: "text" | "json" };
interface PutOptions {
  expiration?: number;
  expirationTtl?: number;
}
interface ListOptions {
  cursor?: string;
  limit?: number;
  prefix?: string;
}

const now = () => Math.floor(Date.now() / 1000);

/** The subset of Workers KV the OAuth provider and login flow use, on SQLite. */
export const createKv = (path: string) => {
  const db = new Database(path, { create: true });
  db.run("PRAGMA journal_mode = WAL");
  db.run(
    "CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER)"
  );
  const live = "(expires_at IS NULL OR expires_at > ?)";
  const select = db.query<{ value: string }, [string, number]>(
    `SELECT value FROM kv WHERE key = ? AND ${live}`
  );
  const upsert = db.query(
    "INSERT INTO kv (key, value, expires_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at"
  );
  const remove = db.query("DELETE FROM kv WHERE key = ?");
  const page = db.query<{ key: string }, [string, string, number, number]>(
    `SELECT key FROM kv WHERE key >= ? AND key > ? AND ${live} ORDER BY key LIMIT ?`
  );
  setInterval(
    () => db.run("DELETE FROM kv WHERE expires_at <= ?", [now()]),
    60 * 60 * 1000
  ).unref();

  return {
    async get(key: string, options?: GetOptions) {
      const row = select.get(key, now());
      if (!row) return null;
      const type = typeof options === "string" ? options : options?.type;
      return type === "json" ? JSON.parse(row.value) : row.value;
    },
    async put(key: string, value: string, options: PutOptions = {}) {
      const expiresAt =
        options.expiration ??
        (options.expirationTtl ? now() + options.expirationTtl : null);
      upsert.run(key, value, expiresAt);
    },
    async delete(key: string) {
      remove.run(key);
    },
    async list({ cursor = "", limit = 1000, prefix = "" }: ListOptions = {}) {
      const rows = page
        .all(prefix, cursor, now(), limit + 1)
        .filter((row) => row.key.startsWith(prefix));
      const keys = rows.slice(0, limit).map((row) => ({ name: row.key }));
      const complete = rows.length <= limit;
      return {
        keys,
        list_complete: complete,
        ...(complete ? {} : { cursor: keys.at(-1)?.name }),
      };
    },
  };
};
