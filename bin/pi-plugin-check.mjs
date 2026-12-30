#!/usr/bin/env node
import { execFileSync } from "node:child_process";

const out = execFileSync("pi-roam", ["plugin", "check", ".", "--json"], {
  cwd: process.cwd(),
  encoding: "utf8",
});

const findings = JSON.parse(out);
if (Array.isArray(findings) && findings.length > 0) {
  process.stderr.write(`${out}\n`);
  process.exit(1);
}
