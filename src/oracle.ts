import { LATIN_FOLD, type Model } from "./model.js";
import { networkExpression, type Target } from "./sql.js";

/**
 * Oracle Database and Tibero.
 *
 * These have no array columns, so a trigger stores the features as a text of
 * zeros and ones ("0100..."), and the CHECK computes the network from it. The
 * scripts are plain ASCII, so the client character set cannot damage them.
 */
export type OracleDialect = "oracle" | "tibero";

/** 8,000 characters of up to 4 bytes fit in one PL/SQL VARCHAR2(32767). */
export const ORACLE_MAX_CHARS = 8_000;

const UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const LOWER = UPPER.toLowerCase();
const DIGITS = "0123456789";
/** Accented letters that belong to words but have no plain form in LATIN_FOLD. */
const LATIN_OTHERS = Array.from({ length: 0xff - 0xc0 + 1 }, (_, i) => String.fromCharCode(0xc0 + i))
  .filter((c) => c !== "×" && c !== "÷" && !(c in LATIN_FOLD))
  .join("");

/** comments -> "COMMENTS". Write "Comments" with double quotes to keep the case. */
function ident(name: string): string {
  const exact = /^"([^"\0]+)"$/.exec(name)?.[1];
  const plain = /^[A-Za-z][\w$#]*$/.test(name) ? name.toUpperCase() : undefined;
  const value = exact ?? plain;
  if (value === undefined) throw new Error(`Not a valid Oracle name: ${name}`);
  if (Buffer.byteLength(value) > 128) throw new Error(`Name is longer than 128 bytes: ${name}`);
  return `"${value}"`;
}

/** An ASCII-only string literal. "&" is escaped too, because SQL*Plus replaces it. */
export function oracleLiteral(value: string): string {
  if (/^[\x20-\x25\x27-\x5b\x5d-\x7e]*$/.test(value)) return `'${value.replaceAll("'", "''")}'`;
  let body = "";
  for (let i = 0; i < value.length; i++) {
    const c = value[i]!;
    if (c === "'") body += "''";
    else if (/[\x20-\x25\x28-\x5b\x5d-\x7e]/.test(c)) body += c;
    else body += `\\${value.charCodeAt(i).toString(16).padStart(4, "0")}`;
  }
  return `to_char(unistr('${body}'))`;
}

/** Write out ranges such as [A-Z], because Oracle sorts ranges by NLS_SORT. */
export function expandRanges(pattern: string): string {
  if (pattern.includes("\\")) {
    throw new Error(`Backslashes in regex features do not work in Oracle: ${pattern}`);
  }
  return pattern.replace(/\[(\^?)(\]?[^\]]*)\]/g, (_, not: string, body: string) => {
    let out = "";
    const chars = Array.from(body);
    for (let i = 0; i < chars.length; i++) {
      const from = chars[i]!;
      const to = chars[i + 2];
      if (chars[i + 1] === "-" && to !== undefined) {
        const [a, b] = [from.codePointAt(0)!, to.codePointAt(0)!];
        if (b < a || b - a > 100) throw new Error(`Range is too wide for Oracle: ${from}-${to}`);
        for (let c = a; c <= b; c++) out += String.fromCodePoint(c);
        i += 2;
      } else {
        out += from;
      }
    }
    // A dash must come last to stay a plain character.
    if (out.includes("-")) out = `${out.replaceAll("-", "")}-`;
    return `[${not}${out}]`;
  });
}

function names(t: Target) {
  const parts = t.table.match(/"[^"]+"|[^.]+/g) ?? [];
  if (parts.length < 1 || parts.length > 2) throw new Error("Use table or schema.table");
  const suffix = t.suffix ? `_${t.suffix}` : "";
  const base = parts.at(-1)!;
  const derived = (tail: string) => {
    const name = base.startsWith('"') ? `"${base.slice(1, -1)}${tail}"` : `${base}${tail}`;
    return [...parts.slice(0, -1), name].map(ident).join(".");
  };
  const maxChars = t.maxChars ?? ORACLE_MAX_CHARS;
  if (!Number.isInteger(maxChars) || maxChars < 1 || maxChars > ORACLE_MAX_CHARS) {
    throw new Error(`For Oracle and Tibero, max-chars must be between 1 and ${ORACLE_MAX_CHARS}`);
  }
  return {
    table: parts.map(ident).join("."),
    features: ident(t.featuresColumn ?? `checknet_features${suffix}`),
    constraint: ident(t.constraint ?? `looks_like_spam${suffix}`),
    trigger: derived(`_checknet${suffix}`),
    fn: derived(`_spam_score${suffix}`),
    maxChars,
  };
}

/** Break long lines between terms. SQL*Plus refuses lines over 2,499 characters. */
const wrap = (sql: string, indent: string) => sql.replaceAll(" + ", `\n${indent}+ `);

const network = (model: Model, features: string, indent: string) =>
  wrap(networkExpression(model, (i) => `to_number(substr(${features}, ${i}, 1))`, ""), indent);

function trigger(model: Model, t: Target, n: ReturnType<typeof names>): string {
  if (!t.column) throw new Error("Target needs a column");
  const has = (type: string) => model.features.some((f) => f.type === type);
  const lines = model.features.map((f) => {
    switch (f.type) {
      case "word":
        return `instr(w, ${oracleLiteral(` ${f.value} `)}) > 0`;
      case "latin-word":
        return `instr(a, ${oracleLiteral(` ${f.value} `)}) > 0`;
      case "substring":
        return f.values.map((v) => `instr(t, ${oracleLiteral(v)}) > 0`).join(" or ");
      case "regex": {
        const pattern = expandRanges(f.pattern);
        if (Buffer.byteLength(pattern) > 512) throw new Error(`Regex feature is over 512 bytes: ${f.name}`);
        return `regexp_like(t, ${oracleLiteral(pattern)}, 'c')`;
      }
    }
  });
  const accents = Object.keys(LATIN_FOLD).join("");
  const plain = Object.values(LATIN_FOLD).join("");
  const spaced = (from: string, keep: string) => `' ' || regexp_replace(${from}, ${oracleLiteral(`[^${keep}]`)}, ' ', 1, 0, 'c') || ' '`;
  const sql = [
    `create or replace trigger ${n.trigger}`,
    `before insert or update on ${n.table} for each row`,
    "declare",
    `  t varchar2(32767) := substr(:new.${ident(t.column)}, 1, ${n.maxChars});`,
    ...(has("word") ? ["  w varchar2(32767);"] : []),
    ...(has("latin-word") ? ["  a varchar2(32767);"] : []),
    `  f varchar2(${model.features.length});`,
    "  procedure bit(hit boolean) is",
    "  begin",
    "    f := f || case when hit then '1' else '0' end;",
    "  end;",
    "begin",
    "  if t is not null then",
    ...(has("word")
      ? ["    -- Lower case, and every character that is not part of a word becomes a space.",
         `    w := ${spaced(`translate(t, '${UPPER}', '${LOWER}')`, `${LOWER}${DIGITS}_`)};`]
      : []),
    ...(has("latin-word")
      ? ["    -- Lower case without accents, and every character that is not part of a word becomes a space.",
         `    a := ${spaced(`translate(t, ${oracleLiteral(UPPER + accents)}, '${LOWER}${plain}')`, `${LOWER}${DIGITS}_${LATIN_OTHERS}`)};`]
      : []),
    ...lines.map((l) => `    bit(${l});`),
    "  end if;",
    `  :new.${n.features} := f;`,
    "end;",
  ].join("\n");
  if (Buffer.byteLength(sql) > 32_000) throw new Error("The trigger is over the 32 KB limit. Use a model with fewer features.");
  return sql;
}

const script = (model: Model | undefined, db: OracleDialect, notes: string[], statements: string[]) =>
  [
    `-- Generated by pg-checknet for ${db === "oracle" ? "Oracle Database" : "Tibero (not tested on a real Tibero server)"}.${model ? ` Model: ${model.name}` : ""}`,
    ...notes.map((l) => `-- ${l}`),
    ...statements.map((s) => `${s}\n/`),
  ].join("\n") + "\n";

function setup(model: Model, t: Target, db: OracleDialect, n: ReturnType<typeof names>): string[] {
  // Invisible, so that "insert into t values (...)" without a column list keeps working.
  const invisible = db === "oracle" ? " invisible" : "";
  return [
    `alter table ${n.table} add (${n.features} varchar2(${model.features.length})${invisible})`,
    trigger(model, t, n),
  ];
}

const check = (model: Model, n: ReturnType<typeof names>) =>
  `alter table ${n.table} add constraint ${n.constraint} check (\n  ${network(model, n.features, "    ")}\n  < ${model.threshold}\n) enable novalidate`;

const OLD_ROWS = "Existing rows have no score until they are updated.";
const NO_LIST = 'Tibero: "insert into t values (...)" without a column list needs one more value.';

export function oracleScoreSql(model: Model, t: Target, db: OracleDialect = "oracle"): string {
  const n = names(t);
  return script(model, db, ["Score mode: no row is rejected.", OLD_ROWS, ...(db === "tibero" ? [NO_LIST] : []),
    `Find spam: select t.* from ${n.table} t where ${n.fn}(t.${n.features}) >= ${model.threshold}`], [
    ...setup(model, t, db, n),
    `create or replace function ${n.fn}(f varchar2) return number deterministic is\nbegin\n  if f is null then\n    return null;\n  end if;\n  return ${network(model, "f", "    ")};\nend;`,
  ]);
}

export function oracleEnforceSql(model: Model, t: Target, db: OracleDialect = "oracle"): string {
  return script(model, db, ["New and updated rows that look like spam now fail with ORA-02290.",
    "Existing rows are not checked, but updating an old spam row fails too."], [check(model, names(t))]);
}

export function oracleRejectSql(model: Model, t: Target, db: OracleDialect = "oracle"): string {
  const n = names(t);
  return script(model, db, ["Reject mode: rows that look like spam fail with ORA-02290.",
    "Existing rows are not checked, but updating an old spam row fails too.", ...(db === "tibero" ? [NO_LIST] : [])],
    [...setup(model, t, db, n), check(model, n)]);
}

/** Drops only what exists, so it is safe to run twice. */
export function oracleRemoveSql(t: Target, db: OracleDialect = "oracle"): string {
  const n = names(t);
  const attempt = (sql: string, missing: number) =>
    `  begin\n    execute immediate '${sql.replaceAll("'", "''")}';\n  exception when others then\n    if sqlcode != ${missing} then raise; end if;\n  end;`;
  return script(undefined, db, [], [
    ["begin",
      attempt(`alter table ${n.table} drop constraint ${n.constraint}`, -2443),
      attempt(`drop trigger ${n.trigger}`, -4080),
      attempt(`drop function ${n.fn}`, -4043),
      attempt(`alter table ${n.table} drop column ${n.features}`, -904),
      "end;"].join("\n"),
  ]);
}

/** Statements of a generated script, for drivers that run one at a time. */
export const splitOracleScript = (sql: string): string[] =>
  sql.split(/\n\/\n/).map((s) => s.replace(/^(--.*\n)+/, "").trim()).filter(Boolean);
