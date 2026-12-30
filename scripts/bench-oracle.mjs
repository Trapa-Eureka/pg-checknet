// Insert speed on Oracle. Usage: npm run bench:oracle
// or, on your own server: npm run build && ORACLE_URL=oracledb://user:password@host:1521/service node scripts/bench-oracle.mjs
import oracledb from "oracledb";
import { loadModel, oracleRejectSql, oracleRemoveSql, oracleScoreSql, splitOracleScript } from "../dist/index.js";

const u = new URL(process.env.ORACLE_URL);
const db = await oracledb.getConnection({
  user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), connectString: `${u.host}${u.pathname}`,
});
const TABLE = "checknet_bench";
const target = { table: TABLE, column: "body" };
const base = "Are we still on for lunch tomorrow? I can bring the notes from the meeting. ";
const text = (n) => base.repeat(Math.ceil(n / base.length)).slice(0, n);
const median = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
const setups = {
  "No constraint": null,
  "Score mode": () => oracleScoreSql(loadModel("spam-en"), target),
  "Reject mode": () => oracleRejectSql(loadModel("spam-en"), target),
  "Reject mode, linear": () => oracleRejectSql(loadModel("spam-en-linear"), target),
  "Reject mode, Korean": () => oracleRejectSql(loadModel("spam-ko"), target),
};
const dropTable = "begin execute immediate 'drop table checknet_bench purge'; exception when others then if sqlcode != -942 then raise; end if; end;";

console.log(`Oracle ${db.oracleServerVersionString}`);
console.log("| Setup | Column | Text length | First insert | One row per `INSERT` | 500 rows per `INSERT` |\n| --- | --- | --- | --- | --- | --- |");
for (const [name, sql] of Object.entries(setups)) {
  for (const [type, n] of [["varchar2(4000)", 100], ["varchar2(4000)", 1000], ["clob", 1000]]) {
    await db.execute(dropTable);
    await db.execute(`create table ${TABLE} (id number, body ${type})`);
    if (sql) for (const s of splitOracleScript(sql())) await db.execute(s);
    const times = [];
    for (let i = 0; i < 120; i++) {
      const start = performance.now();
      await db.execute(`insert into ${TABLE} (id, body) values (:i, :b)`, { i, b: text(n) });
      times.push(performance.now() - start);
    }
    const first = times[0];
    const start = performance.now();
    await db.execute(`insert into ${TABLE} (id, body) select level, :b from dual connect by level <= 500`, { b: text(n) });
    const bulk = (performance.now() - start) / 500;
    await db.rollback();
    console.log(`| ${name} | ${type} | ${n.toLocaleString("en")} | ${first.toFixed(0)} ms | ${median(times.slice(20)).toFixed(2)} ms | ${bulk.toFixed(3)} ms/row |`);
    if (sql) for (const s of splitOracleScript(oracleRemoveSql(target))) await db.execute(s);
  }
}
await db.execute(dropTable);
await db.close();
