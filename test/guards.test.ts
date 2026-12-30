import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import {
  checkPackageNoPacotePrepareScripts,
  findPacotePrepareScripts,
  PACOTE_PREPARE_SCRIPTS,
} from "../bin/pacote-guard.js";

const REPO_ROOT = resolve(import.meta.dirname, "..");
const BIOME_BIN = join(REPO_ROOT, "node_modules", ".bin", "biome");
const BASE_BIOME_CONFIG = join(REPO_ROOT, "biome", "base.json");

test("pacote guard flags every npm git-prepare trigger script and allows safe scripts", async () => {
  for (const scriptName of PACOTE_PREPARE_SCRIPTS) {
    assert.deepEqual(findPacotePrepareScripts({ [scriptName]: "tsc" }), [scriptName]);
  }
  assert.deepEqual(
    findPacotePrepareScripts({ compile: "tsc", check: "biome check .", test: "node --test" }),
    [],
  );

  const dir = await mkdtemp(join(tmpdir(), "pi-roam-kit-pacote-guard-"));
  try {
    const missing = await checkPackageNoPacotePrepareScripts(dir);
    assert.equal(missing.ok, true);

    await writeFile(
      join(dir, "package.json"),
      JSON.stringify({ name: "demo", scripts: { compile: "tsc", build: "tsc" } }),
    );
    const bad = await checkPackageNoPacotePrepareScripts(dir);
    assert.equal(bad.ok, false);
    assert.deepEqual(bad.forbidden, ["build"]);

    await writeFile(
      join(dir, "package.json"),
      JSON.stringify({ name: "demo", scripts: { compile: "tsc", check: "pi-plugin-check" } }),
    );
    const good = await checkPackageNoPacotePrepareScripts(dir);
    assert.equal(good.ok, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("biome base preset bans sync child_process calls in plugin code and allows them in tests", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pi-roam-kit-biome-guard-"));
  try {
    await mkdir(join(dir, "test"), { recursive: true });
    await writeFile(
      join(dir, "biome.json"),
      JSON.stringify({ extends: [BASE_BIOME_CONFIG] }, null, 2),
    );
    await writeFile(
      join(dir, "server.ts"),
      'import { execSync } from "node:child_process";\nexport const out = execSync("true");\n',
    );
    await writeFile(
      join(dir, "worker.ts"),
      'import { spawnSync } from "node:child_process";\nexport const out = spawnSync("true");\n',
    );
    await writeFile(
      join(dir, "server-async.ts"),
      'import { execFile } from "node:child_process";\nexport const run = execFile;\n',
    );
    await writeFile(
      join(dir, "test", "helper.test.ts"),
      'import { execFileSync } from "node:child_process";\nexport const run = execFileSync;\n',
    );

    const checkFile = (relPath: string) =>
      spawnSync(BIOME_BIN, ["lint", "--config-path", dir, join(dir, relPath)], {
        cwd: dir,
        encoding: "utf8",
      });

    const badServer = checkFile("server.ts");
    assert.notEqual(badServer.status, 0);
    assert.match(`${badServer.stdout}${badServer.stderr}`, /noRestrictedImports/);

    const badWorker = checkFile("worker.ts");
    assert.notEqual(badWorker.status, 0);
    assert.match(`${badWorker.stdout}${badWorker.stderr}`, /noRestrictedImports/);

    const goodAsync = checkFile("server-async.ts");
    assert.equal(goodAsync.status, 0, `${goodAsync.stdout}${goodAsync.stderr}`);

    const goodTest = checkFile("test/helper.test.ts");
    assert.equal(goodTest.status, 0, `${goodTest.stdout}${goodTest.stderr}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
