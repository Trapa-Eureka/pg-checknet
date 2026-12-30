// Runs the Oracle tests on a real Oracle Database Free server in Docker.
// Usage: npm run test:oracle
//        npm run bench:oracle      measure insert speed instead
// The first run downloads the image (about 700 MB). The container is removed at the end.
// To use your own server instead, set ORACLE_URL=oracledb://user:password@host:1521/service
// and run: npx vitest run test/oracle.test.ts
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";

const IMAGE = process.env.ORACLE_IMAGE ?? "gvenzl/oracle-free:slim";
const name = `pg-checknet-oracle-${process.pid}`;
const password = `Pw${randomBytes(8).toString("hex")}`;
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

try {
  docker("version");
} catch {
  console.error("Docker is not running. Start Docker Desktop and try again.");
  process.exit(1);
}
console.log(`Getting ${IMAGE}`);
spawnSync("docker", ["pull", IMAGE], { stdio: "inherit" });
let started = false;
const stop = () => {
  if (started) spawnSync("docker", ["rm", "-f", name], { stdio: "ignore" });
  started = false;
};
process.on("SIGINT", () => {
  stop();
  process.exit(130);
});
try {
  docker("run", "-d", "--name", name, "-p", "127.0.0.1::1521", "-e", `ORACLE_PASSWORD=${password}`,
    "-e", "APP_USER=checknet", "-e", `APP_USER_PASSWORD=${password}`, IMAGE);
  started = true;
  console.log("Starting Oracle. This can take a few minutes.");
  const deadline = Date.now() + 10 * 60_000;
  for (;;) {
    const logs = spawnSync("docker", ["logs", name], { encoding: "utf8" });
    if (`${logs.stdout}${logs.stderr}`.includes("DATABASE IS READY TO USE")) break;
    if (docker("inspect", "-f", "{{.State.Running}}", name) !== "true" || Date.now() > deadline) {
      console.error(`${logs.stdout}${logs.stderr}`.split("\n").slice(-30).join("\n"));
      throw new Error("Oracle did not start");
    }
    await sleep(3_000);
  }
  const port = docker("port", name, "1521/tcp").split("\n")[0].split(":").pop();
  const command = process.argv.includes("--bench")
    ? [process.execPath, ["scripts/bench-oracle.mjs"]]
    : ["npx", ["vitest", "run", "test/oracle.test.ts"]];
  const result = spawnSync(...command, {
    stdio: "inherit",
    env: { ...process.env, ORACLE_URL: `oracledb://checknet:${password}@127.0.0.1:${port}/FREEPDB1` },
  });
  process.exitCode = result.status ?? 1;
} finally {
  stop();
}
