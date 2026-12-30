#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { checkPackageNoPacotePrepareScripts } from "./pacote-guard.js";

const ROOT = resolve(process.cwd());
const DIST_DIR = join(ROOT, "dist");

async function listFiles(dir, prefix = "") {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const rel = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      files.push(...(await listFiles(join(dir, entry.name), rel)));
    } else if (entry.isFile()) {
      files.push(rel);
    }
  }
  return files.sort();
}

async function main() {
  const pacoteCheck = await checkPackageNoPacotePrepareScripts(ROOT);
  if (!pacoteCheck.ok) {
    process.stderr.write(pacoteCheck.message);
    process.exitCode = 1;
    return;
  }
  const tempOut = await mkdtemp(join(tmpdir(), "pi-roam-kit-dist-check-"));
  try {
    execFileSync("tsc", ["-p", "tsconfig.build.json", "--outDir", tempOut], {
      cwd: ROOT,
      stdio: "inherit",
    });
    const expected = await listFiles(tempOut);
    const actual = await listFiles(DIST_DIR).catch(() => []);
    if (JSON.stringify(expected) !== JSON.stringify(actual)) {
      process.stderr.write(
        `dist/ file list mismatch.\nExpected: ${expected.join(", ")}\nActual:   ${actual.join(", ")}\nRun \`npm run compile\`.\n`,
      );
      process.exitCode = 1;
      return;
    }
    for (const rel of expected) {
      const a = await readFile(join(tempOut, rel));
      const b = await readFile(join(DIST_DIR, rel));
      if (!a.equals(b)) {
        process.stderr.write(`dist/${rel} is out of date. Run \`npm run compile\`.\n`);
        process.exitCode = 1;
        return;
      }
    }
  } finally {
    await rm(tempOut, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(
    `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  process.exitCode = 1;
});
