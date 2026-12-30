import { readFileSync } from "node:fs";

const pkg = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };

export const version: string = pkg.version;

export { loadModel, parseModel, score, type Feature, type Layer, type Model } from "./model.js";
export {
  DEFAULT_MAX_CHARS,
  enforceSql,
  rejectSql,
  removeSql,
  scoreSql,
  type Target,
} from "./sql.js";
export {
  ORACLE_MAX_CHARS,
  oracleEnforceSql,
  oracleRejectSql,
  oracleRemoveSql,
  oracleScoreSql,
  splitOracleScript,
  type OracleDialect,
} from "./oracle.js";
