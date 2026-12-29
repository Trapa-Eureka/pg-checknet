// Runs the test suite on real Postgres servers, including dump and restore.
// Usage: npm run test:all            every version below
//        npm run test:all -- 17 18   only these
// Downloads builds from github.com/theseus-rs/postgresql-binaries into .cache/.
// Postgres refuses to run as root, so use a normal account.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const VERSIONS = { 14: "14.25.0", 15: "15.20.0", 16: "16.16.0", 17: "17.12.0", 18: "18.7.0", 19: "19.0.0" };
const PLATFORMS = {
  "darwin-arm64": "aarch64-apple-darwin",
  "darwin-x64": "x86_64-apple-darwin",
  "linux-arm64": "aarch64-unknown-linux-gnu",
  "linux-x64": "x86_64-unknown-linux-gnu",
};
const root = fileURLToPath(new URL("..", import.meta.url));
const cache = join(root, ".cache");
const platform = PLATFORMS[`${process.platform}-${process.arch}`];
if (!platform) throw new Error("Only macOS and Linux are supported");

async function download(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

async function install(version) {
  const name = `postgresql-${version}-${platform}`;
  const dir = join(cache, name);
  if (existsSync(dir)) return dir;
  mkdirSync(cache, { recursive: true });
  const url = `https://github.com/theseus-rs/postgresql-binaries/releases/download/${version}/${name}.tar.gz`;
  const [archive, sum] = await Promise.all([download(url), download(`${url}.sha256`)]);
  const expected = sum.toString().match(/[0-9a-f]{64}/i)?.[0]?.toLowerCase();
  if (createHash("sha256").update(archive).digest("hex") !== expected) throw new Error(`Bad checksum: ${name}`);
  const tmp = mkdtempSync(join(cache, "tmp-"));
  writeFileSync(join(tmp, "pg.tar.gz"), archive);
  execFileSync("tar", ["-xzf", "pg.tar.gz"], { cwd: tmp });
  renameSync(join(tmp, name), dir);
  rmSync(tmp, { recursive: true });
  return dir;
}

const freePort = () =>
  new Promise((resolve, reject) => {
    const s = createServer().once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

async function testOn(major) {
  const bin = join(await install(VERSIONS[major]), "bin");
  const work = mkdtempSync(join(tmpdir(), "checknet-"));
  const data = join(work, "data");
  const log = join(work, "log");
  const port = await freePort();
  const pgCtl = (...args) => execFileSync(join(bin, "pg_ctl"), ["-D", data, "-w", ...args], { stdio: "ignore" });
  try {
    execFileSync(join(bin, "initdb"), ["-D", data, "-U", "postgres", "-A", "trust", "-E", "UTF8", "--no-locale"], { stdio: "ignore" });
    pgCtl("-l", log, "-o", `-p ${port} -c listen_addresses=127.0.0.1 -c unix_socket_directories=`, "start");
    try {
      const r = spawnSync(process.execPath, [join(root, "node_modules/vitest/vitest.mjs"), "run"], {
        cwd: root,
        encoding: "utf8",
        env: {
          ...process.env,
          DATABASE_URL: `postgres://postgres@127.0.0.1:${port}/postgres`,
          PG_DUMP: `"${join(bin, "pg_dump")}" -h 127.0.0.1 -p ${port} -U postgres`,
        },
      });
      const summary = r.stdout.match(/^\s*Tests .*$/m)?.[0].trim() ?? "no result";
      console.log(`Postgres ${VERSIONS[major]}: ${r.status === 0 ? "PASS" : "FAIL"} (${summary})`);
      if (r.status !== 0) console.log(r.stdout + r.stderr);
      return r.status === 0;
    } finally {
      pgCtl("-m", "fast", "stop");
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const wanted = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(VERSIONS);
let ok = true;
for (const major of wanted) {
  if (!VERSIONS[major]) throw new Error(`Unknown version ${major}. Use ${Object.keys(VERSIONS).join(", ")}`);
  ok = (await testOn(major)) && ok;
}
process.exitCode = ok ? 0 : 1;
