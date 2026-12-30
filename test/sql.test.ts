import { expect, test } from "vitest";
import { enforceSql, loadModel, parseModel, rejectSql, removeSql, scoreSql } from "../src/index.js";
import { quoteIdent, quoteLiteral } from "../src/sql.js";
import { openDb } from "./db.js";

const model = loadModel("spam-en");
const SPAM = "URGENT! You won a £1000 cash prize. Call 09061234567 now to claim";

test("quotes identifiers and literals", () => {
  expect(quoteIdent('a"b')).toBe('"a""b"');
  expect(quoteLiteral("it's")).toBe("'it''s'");
  expect(quoteLiteral("\\d'")).toBe("E'\\\\d'''");
  expect(() => quoteIdent("x".repeat(64))).toThrow(/63 bytes/);
  expect(() => rejectSql(model, { table: "a.b.c", column: "body" })).toThrow(/schema\.table/);
});

test("hostile names stay names", async () => {
  const db = await openDb();
  const table = `t"; drop table keep; --`;
  await db.exec(`create table keep (a int); create table ${quoteIdent(table)} ("Bo""dy" text)`);
  await db.exec(rejectSql(model, { table, column: 'Bo"dy' }));
  await db.query("select * from keep");
  await expect(db.query(`insert into ${quoteIdent(table)} values ($1)`, [SPAM])).rejects.toMatchObject({ code: "23514" });
  await db.close();
});

test("score, enforce, then remove", async () => {
  const db = await openDb();
  const t = { table: "comments", column: "body" };
  await db.exec("create table comments (id int, body text)");
  await db.query("insert into comments values (1, $1)", [SPAM]);
  await db.exec(scoreSql(model, t));
  await db.query("insert into comments (id, body) values (2, $1)", [SPAM]);
  await db.exec(enforceSql(model, t));
  await expect(db.query("insert into comments (id, body) values (3, $1)", [SPAM])).rejects.toMatchObject({ code: "23514" });
  // Documented side effect: touching an old spam row is rejected as well.
  await expect(db.query("update comments set id = 9 where id = 1")).rejects.toMatchObject({ code: "23514" });
  await db.exec(removeSql(t));
  await db.exec(removeSql(t));
  await db.query("insert into comments values (3, $1)", [SPAM]);
  expect(await db.query("select * from comments order by id")).toEqual([1, 2, 3].map((id) => ({ id, body: SPAM })));
  await db.close();
});

test("NULL text passes", async () => {
  const db = await openDb();
  await db.exec("create table t (body text)");
  await db.exec(rejectSql(model, { table: "t", column: "body" }));
  await db.query("insert into t (body) values (null)");
  await db.close();
});

test("regex features with backslashes and quotes survive", async () => {
  const db = await openDb();
  const custom = parseModel({
    format: 1, name: "custom", threshold: 0.5,
    features: [{ type: "regex", name: "x", pattern: "\\d+'\\s" }],
    layers: [{ activation: "linear", weights: [[1]], bias: [-1e-7] }],
  });
  await db.exec("create table t (body text)");
  await db.exec(rejectSql(custom, { table: "t", column: "body" }));
  await db.query("insert into t (body) values ($1)", ["12 '"]);
  await expect(db.query("insert into t (body) values ($1)", ["12' "])).rejects.toMatchObject({ code: "23514" });
  await db.close();
});

test("rejects broken models", () => {
  const ok = JSON.parse(JSON.stringify(model));
  expect(() => parseModel({ ...ok, format: 2 })).toThrow(/format/);
  expect(() => parseModel({ ...ok, threshold: "0); drop" })).toThrow(/threshold/);
  expect(() => parseModel({ ...ok, name: "x\n; drop" })).toThrow(/name/);
  expect(() => parseModel({ ...ok, features: [{ type: "word", value: "a.*" }] })).toThrow(/lowercase/);
  expect(() => parseModel({ ...ok, layers: [...ok.layers, ok.layers[1]] })).toThrow(/hidden layer/);
  expect(() => parseModel({ ...ok, layers: [ok.layers[1]] })).toThrow(/finite weights/);
});

test("two languages guard one table", async () => {
  const db = await openDb();
  await db.exec("create table t (body text)");
  const ko = { table: "t", column: "body", suffix: "ko" };
  await db.exec(rejectSql(model, { table: "t", column: "body" }));
  await db.exec(scoreSql(loadModel("spam-ko"), ko));
  await db.exec(enforceSql(loadModel("spam-ko"), ko));
  const add = (text: string) => db.query("insert into t (body) values ($1)", [text]);
  await add("오늘 점심 같이 먹을래?");
  await expect(add(SPAM)).rejects.toMatchObject({ constraint: "looks_like_spam" });
  await expect(add("(광고) 무료 상담! 당일 대출 가능 최대 500만원 문의 070-1234-5678")).rejects.toMatchObject({ constraint: "looks_like_spam_ko" });
  await db.exec(removeSql(ko));
  await add("(광고) 무료 상담! 당일 대출 가능 최대 500만원 문의 070-1234-5678");
  await db.close();
});
