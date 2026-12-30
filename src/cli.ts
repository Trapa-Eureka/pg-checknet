#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  DEFAULT_MAX_CHARS,
  enforceSql,
  loadModel,
  rejectSql,
  removeSql,
  score,
  scoreSql,
  version,
} from "./index.js";

const HELP = `pg-checknet ${version}
Put a small neural network inside a Postgres CHECK constraint.

Usage:
  pg-checknet generate --table <name> --column <name> [--mode score|reject]
  pg-checknet enforce  --table <name>
  pg-checknet remove   --table <name>
  pg-checknet test "<text>"

Commands print SQL. They never connect to a database.
  generate   Score mode (default) only stores what is needed to score a row.
             Reject mode also blocks spam rows.
  enforce    Switch a table from score mode to reject mode.
  remove     Undo generate and enforce.
  test       Score one text here, without a database.

Options:
  --table <name>            table or schema.table (case-sensitive)
  --column <name>           text column to read
  --mode <score|reject>     default: score
  --model <name|file>       spam-en (default), spam-es, spam-ja, spam-ko, spam-zh,
                            spam-en-linear, or the path of your own model.json
  --max-chars <n>           read only the first n characters (default: ${DEFAULT_MAX_CHARS})
  --suffix <text>           added to all names, to use several models on one table
  --constraint <name>       default: looks_like_spam
  --features-column <name>  default: checknet_features
  -o, --output <file>       write the SQL to a file
  -h, --help
  -v, --version
`;

function run(argv: string[]): string {
  const { values: o, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      table: { type: "string" },
      column: { type: "string" },
      mode: { type: "string", default: "score" },
      model: { type: "string", default: "spam-en" },
      "max-chars": { type: "string", default: String(DEFAULT_MAX_CHARS) },
      constraint: { type: "string" },
      suffix: { type: "string" },
      "features-column": { type: "string" },
      output: { type: "string", short: "o" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });
  if (o.version) return `${version}\n`;
  const [command, ...rest] = positionals;
  if (o.help || command === undefined) return HELP;

  const need = (name: "table" | "column"): string => {
    const value = o[name];
    if (!value) throw new Error(`${command} needs --${name}`);
    return value;
  };
  const maxChars = Number(o["max-chars"]);
  if (!Number.isInteger(maxChars) || maxChars < 1) throw new Error("--max-chars must be a positive integer");

  if (command === "test") {
    if (rest.length !== 1) throw new Error('test needs one text in quotes, for example: pg-checknet test "hello"');
    const model = loadModel(o.model);
    const s = score(model, rest[0]!, maxChars);
    return `${s >= model.threshold ? "SPAM" : "OK"}  score ${s.toFixed(4)}, threshold ${model.threshold}\n`;
  }
  if (rest.length > 0) throw new Error(`Unexpected argument: ${rest[0]}`);

  const target = () => ({
    table: need("table"),
    ...(command === "generate" && { column: need("column") }),
    maxChars,
    ...(o.suffix !== undefined && { suffix: o.suffix }),
    ...(o.constraint !== undefined && { constraint: o.constraint }),
    ...(o["features-column"] !== undefined && { featuresColumn: o["features-column"] }),
  });
  let sql: string;
  switch (command) {
    case "generate":
      if (o.mode !== "score" && o.mode !== "reject") throw new Error("--mode must be score or reject");
      sql = (o.mode === "score" ? scoreSql : rejectSql)(loadModel(o.model), target());
      break;
    case "enforce":
      sql = enforceSql(loadModel(o.model), target());
      break;
    case "remove":
      sql = removeSql(target());
      break;
    default:
      throw new Error(`Unknown command: ${command}`);
  }
  if (o.output) {
    writeFileSync(o.output, sql);
    return `Wrote ${o.output}\n`;
  }
  return sql;
}

try {
  process.stdout.write(run(process.argv.slice(2)));
} catch (e) {
  process.stderr.write(`pg-checknet: ${(e as Error).message}\nRun pg-checknet --help for usage.\n`);
  process.exitCode = 1;
}
