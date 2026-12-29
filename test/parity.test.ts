import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { DEFAULT_MAX_CHARS, loadModel, rejectSql, score, scoreSql } from "../src/index.js";
import { openDb } from "./db.js";

const fixture = JSON.parse(readFileSync(new URL("fixtures/parity.json", import.meta.url), "utf8")) as {
  texts: string[];
  scores: Record<string, number[]>;
};
const testSet = new URL("../training/data/test.json", import.meta.url);

async function compare(name: string, texts: string[], expected: number[]) {
  const model = loadModel(name);
  const db = await openDb();
  try {
    await db.exec("create table scored (id int, body text); create table guarded (id int, body text)");
    await db.exec(scoreSql(model, { table: "scored", column: "body" }));
    await db.exec(rejectSql(model, { table: "guarded", column: "body" }));
    for (const [id, text] of texts.entries()) {
      await db.query("insert into scored (id, body) values ($1, $2)", [id, text]);
      const rejected = await db
        .query("insert into guarded (id, body) values ($1, $2)", [id, text])
        .then(() => false, (e) => {
          expect(e).toMatchObject({ code: "23514", constraint: "looks_like_spam" });
          return true;
        });
      expect(rejected, JSON.stringify(text.slice(0, 80))).toBe(expected[id]! >= model.threshold);
    }
    const rows = await db.query<{ id: number; s: number }>(
      "select id, scored_spam_score(checknet_features) as s from scored order by id",
    );
    expect(rows).toHaveLength(texts.length);
    for (const { id, s } of rows) {
      expect(Math.abs(s - expected[id]!), JSON.stringify(texts[id]!.slice(0, 80))).toBeLessThan(1e-9);
    }
  } finally {
    await db.close();
  }
}

describe.each(["spam-en", "spam-en-linear"])("%s", (name) => {
  test("JavaScript scorer matches Python", () => {
    const model = loadModel(name);
    fixture.texts.forEach((t, i) => {
      expect(score(model, t, DEFAULT_MAX_CHARS), JSON.stringify(t.slice(0, 80))).toBeCloseTo(fixture.scores[name]![i]!, 9);
    });
  });

  test("Postgres matches Python on edge cases", () => compare(name, fixture.texts, fixture.scores[name]!), 60_000);

  // Needs `python training/train.py`; the messages are not in the repository.
  test.skipIf(!existsSync(testSet))("Postgres matches on the full test set", async () => {
    const texts = (JSON.parse(readFileSync(testSet, "utf8")) as { text: string }[]).map((r) => r.text);
    const model = loadModel(name);
    await compare(name, texts, texts.map((t) => score(model, t, DEFAULT_MAX_CHARS)));
  }, 120_000);
});
