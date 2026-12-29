// Usage: npm run build && DATABASE_URL=postgres://... node scripts/bench.mjs
import pg from "pg";
import { loadModel, rejectSql, scoreSql } from "../dist/index.js";

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
await db.query("create schema checknet_bench; set search_path to checknet_bench");
const base = "Are we still on for lunch tomorrow? I can bring the notes from the meeting. ";
const text = (n) => base.repeat(Math.ceil(n / base.length)).slice(0, n);
const median = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];

const setups = {
  "no constraint": () => "",
  "score mode": (t) => scoreSql(loadModel("spam-en"), t),
  "reject mode": (t) => rejectSql(loadModel("spam-en"), t),
  "reject mode, linear": (t) => rejectSql(loadModel("spam-en-linear"), t),
};
console.log((await db.query("show server_version")).rows[0].server_version);
console.log("| Setup | Text length | One row per INSERT | 1,000 rows per INSERT |\n| --- | --- | --- | --- |");
for (const [name, sql] of Object.entries(setups)) {
  for (const n of [100, 1_000, 10_000]) {
    await db.query("create table t (body text)");
    await db.query(sql({ table: "t", column: "body" }));
    const one = [];
    for (let i = 0; i < 220; i++) {
      const s = performance.now();
      await db.query("insert into t (body) values ($1)", [text(n)]);
      if (i >= 20) one.push(performance.now() - s);
    }
    const bulk = [];
    for (let i = 0; i < 3; i++) {
      const s = performance.now();
      await db.query("insert into t (body) select $1 from generate_series(1, 1000)", [text(n)]);
      bulk.push((performance.now() - s) / 1000);
    }
    console.log(`| ${name} | ${n.toLocaleString("en")} | ${median(one).toFixed(2)} ms | ${median(bulk).toFixed(3)} ms/row |`);
    await db.query("drop table t; drop function if exists t_spam_score(float8[])");
  }
}
await db.query("drop schema checknet_bench cascade");
await db.end();
