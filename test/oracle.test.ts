import { readFileSync } from "node:fs";
import type { Connection } from "oracledb";
import { describe, expect, test } from "vitest";
import {
  loadModel, ORACLE_MAX_CHARS, oracleEnforceSql, oracleRejectSql, oracleRemoveSql, oracleScoreSql, parseModel, score,
  splitOracleScript,
} from "../src/index.js";
import { expandRanges, oracleLiteral } from "../src/oracle.js";

const fixture = JSON.parse(readFileSync(new URL("fixtures/parity.json", import.meta.url), "utf8")) as {
  texts: string[];
  scores: Record<string, number[]>;
};
const names = Object.keys(fixture.scores);
const SPAM = "URGENT! You won a £1000 cash prize. Call 09061234567 now to claim";

/** Read one SQL string literal, written as '...' or to_char(unistr('...')). */
function literal(sql: string): string {
  const uni = /^to_char\(unistr\('([\s\S]*)'\)\)$/.exec(sql)?.[1];
  const raw = uni ?? /^'([\s\S]*)'$/.exec(sql)![1]!;
  const text = raw.replaceAll("''", "'");
  return uni === undefined ? text : text.replace(/\\([0-9a-f]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
}
const LIT = String.raw`(to_char\(unistr\('(?:[^']|'')*'\)\)|'(?:[^']|'')*')`;

/** Follow the generated trigger and CHECK in JavaScript. This is not a real Oracle. */
function follow(sql: string, body: string): number | null {
  const [, trigger, check] = splitOracleScript(sql) as [string, string, string];
  if (body === "") return null; // Oracle stores '' as NULL.
  const vars: Record<string, string> = { t: Array.from(body).slice(0, ORACLE_MAX_CHARS).join("") };
  for (const m of trigger.matchAll(new RegExp(String.raw`^    (\w) := ' ' \|\| regexp_replace\(translate\(t, ${LIT}, ${LIT}\), ${LIT}, ' ', 1, 0, 'c'\) \|\| ' ';$`, "gm"))) {
    const [from, to] = [Array.from(literal(m[2]!)), Array.from(literal(m[3]!))];
    expect(from.length).toBe(to.length);
    const map = new Map(from.map((c, i) => [c, to[i]!]));
    const lowered = Array.from(vars.t!, (c) => map.get(c) ?? c).join("");
    vars[m[1]!] = ` ${lowered.replace(new RegExp(literal(m[4]!), "gu"), " ")} `;
  }
  const bits = [...trigger.matchAll(/^    bit\((.*)\);$/gm)].map(([, expr]) => {
    const regex = new RegExp(String.raw`^regexp_like\(t, ${LIT}, 'c'\)$`).exec(expr!);
    if (regex) return new RegExp(literal(regex[1]!), "u").test(vars.t!);
    const finds = [...expr!.matchAll(new RegExp(String.raw`instr\((\w), ${LIT}\) > 0`, "g"))];
    expect(finds.map((f) => f[0]).join(" or ")).toBe(expr);
    return finds.some((f) => vars[f[1]!]!.includes(literal(f[2]!)));
  });
  const formula = /check \(\n([\s\S]*)\n  < [-\d.]+\n\)/.exec(check)![1]!
    .replace(/to_number\(substr\("CHECKNET_FEATURES", (\d+), 1\)\)/g, (_, i: string) => (bits[Number(i) - 1] ? "1" : "0"))
    .replaceAll("greatest(", "Math.max(");
  expect(formula).toMatch(/^[\d\s.+\-*(),eMathmx]+$/);
  return Function(`return ${formula}`)() as number;
}

describe.each(names)("%s for Oracle", (name) => {
  const model = loadModel(name);
  const sql = oracleRejectSql(model, { table: "comments", column: "body" });

  test("the generated SQL gives the Python scores", () => {
    fixture.texts.forEach((t, i) => {
      const s = follow(sql, t);
      if (s !== null) {
        const want = Array.from(t).length > ORACLE_MAX_CHARS ? score(model, t, ORACLE_MAX_CHARS) : fixture.scores[name]![i]!;
        expect(Math.abs(s - want), JSON.stringify(t.slice(0, 80))).toBeLessThan(1e-9);
      }
    });
  });

  test("is safe to paste into SQL*Plus", () => {
    expect(sql).toMatch(/^[\n\x20-\x7e]*$/); // ASCII only
    expect(sql).not.toContain("&");
    expect(sql).not.toContain("\n\n");
    expect(Math.max(...sql.split("\n").map((l) => l.length))).toBeLessThan(2_400);
  });
});

test("Oracle helpers", () => {
  expect(expandRanges("[a-c_-]x[^0-2]{2}")).toBe("[abc_-]x[^012]{2}");
  expect(() => expandRanges("\\d")).toThrow(/Backslashes/);
  expect(() => expandRanges("[가-힣]")).toThrow(/too wide/);
  expect(oracleLiteral("it's")).toBe("'it''s'");
  expect(oracleLiteral("A&B 무\\'")).toBe("to_char(unistr('A\\0026B \\bb34\\005c'''))");
  const target = { table: 'app."Comments"', column: "body", suffix: "ko" };
  expect(oracleRejectSql(loadModel("spam-ko"), target)).toContain('"APP"."Comments_CHECKNET_KO"'.replace("CHECKNET_KO", "checknet_ko"));
  expect(() => oracleRemoveSql({ table: "a b" })).toThrow(/Not a valid/);
  expect(() => oracleRejectSql(loadModel("spam-en"), { table: "t", column: "c", maxChars: 9000 })).toThrow(/8000/);
  expect(oracleRejectSql(loadModel("spam-en"), { table: "t", column: "c" }, "tibero")).toContain("not tested on a real Tibero server");
});

/** oracledb://user:password@host:port/service */
const url = process.env.ORACLE_URL && new URL(process.env.ORACLE_URL);
describe.skipIf(!url)("real Oracle", () => {
  async function open(): Promise<Connection> {
    const { default: oracledb } = await import("oracledb");
    const u = url as URL;
    return oracledb.getConnection({
      user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), connectString: `${u.host}${u.pathname}`,
    });
  }
  const run = async (db: Connection, sql: string) => {
    for (const s of splitOracleScript(sql)) await db.execute(s);
    const { rows } = await db.execute("select name, line, text from user_errors");
    expect(rows).toEqual([]);
  };
  const fresh = async (db: Connection, type = "varchar2(4000 char)") => {
    await db.execute("begin execute immediate 'drop table comments purge'; exception when others then if sqlcode != -942 then raise; end if; end;");
    await db.execute(`create table comments (id number, body ${type})`);
  };
  const add = (db: Connection, id: number, body: string | null) =>
    db.execute("insert into comments (id, body) values (:id, :body)", { id, body }, { autoCommit: true });

  test.each(names)("%s matches Python", async (name) => {
    const model = loadModel(name);
    const db = await open();
    try {
      const target = { table: "comments", column: "body" };
      const texts = fixture.texts.map((t, id) => ({ t, id })).filter(({ t }) => t !== "");
      const want = ({ t, id }: { t: string; id: number }) =>
        Array.from(t).length > ORACLE_MAX_CHARS ? score(model, t, ORACLE_MAX_CHARS) : fixture.scores[name]![id]!;
      await fresh(db, "clob");
      await run(db, oracleScoreSql(model, target));
      for (const x of texts) await add(db, x.id, x.t);
      const { rows } = await db.execute<[number, number]>("select id, comments_spam_score(checknet_features) from comments");
      expect(rows).toHaveLength(texts.length);
      const got = new Map(rows);
      for (const x of texts) expect(Math.abs(got.get(x.id)! - want(x)), JSON.stringify(x.t.slice(0, 80))).toBeLessThan(1e-9);

      await db.execute("delete from comments");
      await run(db, oracleEnforceSql(model, target));
      for (const x of texts) {
        const rejected = await add(db, x.id, x.t).then(() => false, (e: Error) => {
          expect(e.message).toContain("ORA-02290");
          return true;
        });
        expect(rejected, JSON.stringify(x.t.slice(0, 80))).toBe(want(x) >= model.threshold);
      }
      await run(db, oracleRemoveSql(target));
    } finally {
      await db.close();
    }
  }, 180_000);

  test("reject, old rows, NULL, inserts without a column list, and remove", async () => {
    const model = loadModel("spam-en");
    const target = { table: "comments", column: "body" };
    const db = await open();
    try {
      await fresh(db);
      await add(db, 1, SPAM);
      await run(db, oracleRejectSql(model, target));
      await add(db, 2, "See you at lunch");
      await add(db, 3, null);
      await db.execute("insert into comments values (4, 'No column list')");
      await expect(add(db, 5, SPAM)).rejects.toThrow(/ORA-02290.*LOOKS_LIKE_SPAM/s);
      await expect(db.execute("update comments set id = 9 where id = 1")).rejects.toThrow(/ORA-02290/);
      // A caller cannot hide spam by writing the features column.
      await expect(db.execute("insert into comments (id, body, checknet_features) values (6, :b, rpad('0', 69, '0'))", { b: SPAM })).rejects.toThrow(/ORA-02290/);
      await run(db, oracleRemoveSql(target));
      await run(db, oracleRemoveSql(target));
      await add(db, 5, SPAM);
      const { rows } = await db.execute("select * from comments order by id");
      expect(rows).toHaveLength(5);
      expect((rows![0] as unknown[]).length).toBe(2);
      // Language settings of the session must not change the result.
      await db.execute("alter session set nls_sort = 'KOREAN_M' nls_comp = 'LINGUISTIC' nls_numeric_characters = ',.'");
      await run(db, oracleRejectSql(model, target));
      await expect(add(db, 7, SPAM.toLowerCase())).rejects.toThrow(/ORA-02290/);
      await add(db, 7, "see you at LUNCH");
      await run(db, oracleRemoveSql(target));
    } finally {
      await db.close();
    }
  }, 120_000);
});
