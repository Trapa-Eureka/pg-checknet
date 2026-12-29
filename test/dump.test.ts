import { execSync } from "node:child_process";
import pg from "pg";
import { expect, test } from "vitest";
import { enforceSql, loadModel, rejectSql, scoreSql } from "../src/index.js";

const url = process.env.DATABASE_URL;
/** Command prefix, for example "docker exec <id> pg_dump -U postgres". */
const pgDump = process.env.PG_DUMP;
const SPAM = "URGENT! You won a £1000 cash prize. Call 09061234567 now to claim";

test.skipIf(!url || !pgDump)("dump and restore keeps the network and old spam rows", async () => {
  const model = loadModel("spam-en");
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  const schema = `checknet_dump_${process.pid}`;
  await db.query(`create schema ${schema}; set search_path to ${schema};
    create table scored (id int, body text); create table guarded (id int, body text);`);
  await db.query("insert into scored values (1, $1)", [SPAM]);
  await db.query("insert into guarded values (1, $1)", [SPAM]);
  await db.query(scoreSql(model, { table: "scored", column: "body" }));
  await db.query(enforceSql(model, { table: "scored", column: "body" }));
  await db.query(rejectSql(model, { table: "guarded", column: "body" }));
  const before = (await db.query("select * from guarded")).rows;

  const dump = execSync(`${pgDump} --inserts --no-owner -n ${schema} ${process.env.PG_DUMP_DB ?? "postgres"}`, {
    encoding: "utf8",
  });
  await db.query(`drop schema ${schema} cascade`);
  // node-postgres cannot run psql commands such as \restrict.
  await db.query(dump.split("\n").filter((l) => !l.startsWith("\\")).join("\n"));

  await db.query(`set search_path to ${schema}`);
  expect((await db.query("select * from guarded")).rows).toEqual(before);
  for (const t of ["scored", "guarded"]) {
    await db.query(`insert into ${t} (id, body) values (2, 'See you at lunch')`);
    await expect(db.query(`insert into ${t} (id, body) values (3, $1)`, [SPAM])).rejects.toMatchObject({ code: "23514" });
  }
  await db.query(`drop schema ${schema} cascade`);
  await db.end();
}, 60_000);
