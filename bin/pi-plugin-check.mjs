#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { checkPackageNoPacotePrepareScripts } from "./pacote-guard.js";

const pacoteCheck = await checkPackageNoPacotePrepareScripts(process.cwd());
if (!pacoteCheck.ok) {
  process.stderr.write(pacoteCheck.message);
  process.exit(1);
}

const out = execFileSync("pi-roam", ["plugin", "check", ".", "--json"], {
  cwd: process.cwd(),
  encoding: "utf8",
});

const findings = JSON.parse(out);
if (Array.isArray(findings) && findings.length > 0) {
  process.stderr.write(`${out}\n`);
  process.exit(1);
}
