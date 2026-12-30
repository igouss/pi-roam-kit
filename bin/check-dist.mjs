#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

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

const PACOTE_PREPARE_SCRIPTS = [
  "build",
  "prepare",
  "prepack",
  "preinstall",
  "install",
  "postinstall",
];

async function checkNoPacotePrepareScripts() {
  const pkg = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8"));
  const scripts = pkg.scripts ?? {};
  const forbidden = PACOTE_PREPARE_SCRIPTS.filter((name) => Object.hasOwn(scripts, name));
  if (forbidden.length > 0) {
    process.stderr.write(
      `package.json defines pacote git-prepare trigger script(s): ${forbidden.join(", ")}.\n` +
        `Rename them (e.g. "compile") so git installs skip nested \`npm install --include=dev\`.\n`,
    );
    return false;
  }
  return true;
}

async function main() {
  if (!(await checkNoPacotePrepareScripts())) {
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
