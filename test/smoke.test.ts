import { PGlite } from "@electric-sql/pglite";
import { expect, test } from "vitest";
import { version } from "../src/index.js";

test("exposes the package version", () => {
  expect(version).toMatch(/^\d+\.\d+\.\d+/);
});

test("Postgres rejects a row from inside a CHECK constraint", async () => {
  const db = new PGlite();
  await db.exec(
    "create table t (body text, constraint looks_like_spam check (body !~* 'free prize'))",
  );
  await db.query("insert into t values ($1)", ["see you at lunch"]);
  await expect(
    db.query("insert into t values ($1)", ["Claim your FREE PRIZE"]),
  ).rejects.toMatchObject({ code: "23514", constraint: "looks_like_spam" });
  await db.close();
});
