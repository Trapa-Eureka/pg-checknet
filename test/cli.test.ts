import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import { openDb } from "./db.js";

const root = new URL("..", import.meta.url).pathname;
const cli = (...args: string[]) => {
  const r = spawnSync(process.execPath, [join(root, "dist/cli.js"), ...args], { encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const SPAM = "URGENT! You won a £1000 cash prize. Call 09061234567 now to claim";

beforeAll(() => {
  execFileSync("npm", ["run", "-s", "build"], { cwd: root });
}, 60_000);

test("one command applies to a new database and one removes it", async () => {
  const db = await openDb();
  await db.exec("create table comments (body text)");
  await db.exec(cli("generate", "--table", "comments", "--column", "body", "--mode", "reject").out);
  await db.query("insert into comments (body) values ('See you at lunch')");
  await expect(db.query("insert into comments (body) values ($1)", [SPAM])).rejects.toMatchObject({ code: "23514" });
  await db.exec(cli("remove", "--table", "comments").out);
  await db.query("insert into comments (body) values ($1)", [SPAM]);
  await db.close();
});

test("score mode rejects nothing until enforce", async () => {
  const db = await openDb();
  await db.exec("create table comments (body text)");
  await db.exec(cli("generate", "--table", "comments", "--column", "body").out);
  await db.query("insert into comments (body) values ($1)", [SPAM]);
  await db.exec(cli("enforce", "--table", "comments").out);
  await expect(db.query("insert into comments (body) values ($1)", [SPAM])).rejects.toMatchObject({ code: "23514" });
  await db.close();
});

test("test command", () => {
  expect(cli("test", SPAM).out).toMatch(/^SPAM /);
  expect(cli("test", "See you at lunch").out).toMatch(/^OK /);
  expect(cli("test", "--model", "spam-en-linear", SPAM).out).toMatch(/^SPAM /);
});

test("writes a file", () => {
  const file = join(mkdtempSync(join(tmpdir(), "checknet-")), "m.sql");
  expect(cli("remove", "--table", "t", "-o", file).out).toContain("Wrote");
  expect(readFileSync(file, "utf8")).toContain('alter table "t"');
});

test.each([
  [["generate", "--table", "t"], "--column"],
  [["generate", "--column", "c"], "--table"],
  [["generate", "--table", "t", "--column", "c", "--mode", "x"], "--mode"],
  [["generate", "--table", "t", "--column", "c", "--model", "nope"], "Cannot read model"],
  [["remove", "--table", "t", "--max-chars", "0"], "--max-chars"],
  [["remove", "extra", "--table", "t"], "Unexpected"],
  [["test"], "one text"],
  [["wat"], "Unknown command"],
  [["remove", "--tabel", "t"], "tabel"],
])("bad input %j fails without SQL", (args, message) => {
  const r = cli(...args);
  expect(r.code).toBe(1);
  expect(r.out).toBe("");
  expect(r.err).toContain(message);
});
