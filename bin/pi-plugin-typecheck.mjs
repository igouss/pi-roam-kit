#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const cwd = resolve(process.cwd());
const prefix = `${cwd}/`;

execFileSync("tsc", ["--noEmit", "-p", "."], { cwd, stdio: "inherit" });

const filesOut = execFileSync("tsc", ["--listFilesOnly", "-p", "."], {
  cwd,
  encoding: "utf8",
});

const checkedCount = filesOut
  .split(/\r?\n/)
  .filter((file) => file.startsWith(prefix) && !file.includes("/node_modules/")).length;

if (checkedCount === 0) {
  process.stderr.write("pi-plugin-typecheck: tsc checked 0 project files.\n");
  process.exit(1);
}
