// Writes docs/demo.json, the data used by the browser demo (docs/index.html).
// Usage: npm run build:demo
import { readFileSync, writeFileSync } from "node:fs";
import { enforceSql, loadModel, scoreSql } from "../dist/index.js";

const model = loadModel("spam-en");
const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"));
const NAMES = {
  long_number: "5+ digit number",
  currency: "£ $ €",
  link: "link",
  exclamation: "!",
  shouting: "CAPITALS",
};
const data = {
  pglite: lock.packages["node_modules/@electric-sql/pglite"].version,
  threshold: model.threshold,
  inputs: model.features.map((f) => (f.type === "word" ? f.value : NAMES[f.name])),
  // "preview" has no constraint. It lets the page show the score of a rejected row.
  preview: scoreSql(model, { table: "preview", column: "body" }),
  score: scoreSql(model, { table: "comments", column: "body" }),
  enforce: enforceSql(model, { table: "comments" }),
};
writeFileSync(new URL("../docs/demo.json", import.meta.url), `${JSON.stringify(data)}\n`);
console.log("wrote docs/demo.json");
