import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

export interface Db {
  exec(sql: string): Promise<void>;
  query<T>(sql: string, params?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
}

/** A clean schema on DATABASE_URL if it is set, otherwise in-process PGlite. */
export async function openDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    const db = new PGlite();
    return {
      exec: async (sql) => void (await db.exec(sql)),
      query: async <T>(sql: string, params?: unknown[]) => (await db.query<T>(sql, params)).rows,
      close: () => db.close(),
    };
  }
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const schema = `checknet_${process.pid}_${Math.random().toString(36).slice(2)}`;
  await client.query(`create schema ${schema}; set search_path to ${schema}`);
  return {
    exec: async (sql) => void (await client.query(sql)),
    query: async <T>(sql: string, params?: unknown[]) => (await client.query(sql, params)).rows as T[],
    close: async () => {
      await client.query(`drop schema ${schema} cascade`);
      await client.end();
    },
  };
}
