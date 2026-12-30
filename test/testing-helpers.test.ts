import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { lstat, mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { stagePlugin, waitFor, withEnv, withTestScope } from "../src/testing.ts";

describe("testing helpers", () => {
  it("runs withTestScope cleanups in LIFO order and restores env keys", async () => {
    const order: string[] = [];
    process.env.KIT_SCOPE_VAR = "before";
    await withTestScope(
      async (scope) => {
        process.env.KIT_SCOPE_VAR = "during";
        scope.defer(() => {
          order.push("first");
        });
        scope.defer(() => {
          order.push("second");
        });
        await Promise.resolve();
      },
      { envKeys: ["KIT_SCOPE_VAR"] },
    );
    assert.deepEqual(order, ["second", "first"]);
    assert.equal(process.env.KIT_SCOPE_VAR, "before");
    delete process.env.KIT_SCOPE_VAR;
  });

  it("supports withEnv restoration and waitFor polling", async () => {
    await withEnv({ KIT_ENV_TEMP: "set" }, async () => {
      assert.equal(process.env.KIT_ENV_TEMP, "set");
      let ready = false;
      setTimeout(() => {
        ready = true;
      }, 20);
      await waitFor(() => ready, { timeoutMs: 500, intervalMs: 5 });
    });
    assert.equal(process.env.KIT_ENV_TEMP, undefined);
  });

  it("dereferences runtime dependencies and copies extraDirs during stagePlugin", async () => {
    await withTestScope(async (scope) => {
      const root = await scope.makeTempDir("kit-stage-src-");
      const extDep = await scope.makeTempDir("kit-ext-dep-");
      await writeFile(join(extDep, "index.js"), "export const ok = true;\n", "utf8");
      await mkdir(join(root, "node_modules", "@igouss"), { recursive: true });
      await symlink(extDep, join(root, "node_modules", "@igouss", "pi-roam-kit"), "dir");
      await mkdir(join(root, "wasm"), { recursive: true });
      await writeFile(join(root, "wasm", "mod.wasm"), new Uint8Array([0, 97, 115, 109]));
      await writeFile(
        join(root, "package.json"),
        JSON.stringify({
          name: "sample-plugin",
          dependencies: { "@igouss/pi-roam-kit": "0.1.0" },
        }),
        "utf8",
      );

      const staged = await stagePlugin({
        root,
        prefix: "kit-stage-out-",
        extraDirs: ["wasm"],
      });
      scope.defer(() => staged.cleanup());

      const copiedDep = join(staged.dir, "node_modules", "@igouss", "pi-roam-kit");
      assert.equal((await lstat(copiedDep)).isSymbolicLink(), false);
      assert.equal(existsSync(join(copiedDep, "index.js")), true);
      assert.equal(existsSync(join(staged.dir, "wasm", "mod.wasm")), true);
    });
  });
});
