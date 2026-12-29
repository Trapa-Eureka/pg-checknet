#!/usr/bin/env node
import { version } from "./index.js";

const arg = process.argv[2];

if (arg === "--version" || arg === "-v") {
  console.log(version);
} else {
  console.log(`pg-checknet ${version}\n\nNo commands yet. See docs/PLAN.md for the roadmap.`);
}
