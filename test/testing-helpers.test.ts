import assert from "node:assert/strict";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { stagePlugin } from "../src/testing.ts";
import { assertNoPageErrors } from "../src/testing-page.ts";

describe("testing helpers", () => {
  it("assertNoPageErrors passes on empty errors and throws with details otherwise", () => {
    assert.doesNotThrow(() => assertNoPageErrors({ errors: [] }));
    assert.throws(() => assertNoPageErrors({ errors: ["boom"] }), /boom/);
  });

  it("stagePlugin dereferences transitive runtime deps and optionalDeps while skipping host packages", async () => {
    const base = mkdtempSync(join(tmpdir(), "pi-roam-kit-stage-test-"));
    const root = join(base, "plugin");
    const external = join(base, "external-dep-a");
    try {
      mkdirSync(join(root, "node_modules", "@earendil-works", "pi-roam"), { recursive: true });
      mkdirSync(join(root, "node_modules", "dep-b"), { recursive: true });
      mkdirSync(join(root, "node_modules", "dep-opt"), { recursive: true });
      mkdirSync(external, { recursive: true });

      writeFileSync(
        join(root, "package.json"),
        JSON.stringify({
          name: "test-plugin",
          dependencies: {
            "dep-a": "1.0.0",
            "@earendil-works/pi-roam": "1.12.0",
          },
        }),
      );
      writeFileSync(join(root, "index.ts"), "export const ok = true;\n");
      writeFileSync(
        join(external, "package.json"),
        JSON.stringify({
          name: "dep-a",
          dependencies: { "dep-b": "1.0.0" },
          optionalDependencies: { "dep-opt": "1.0.0", "dep-missing": "1.0.0" },
        }),
      );
      writeFileSync(
        join(root, "node_modules", "dep-b", "package.json"),
        JSON.stringify({ name: "dep-b" }),
      );
      writeFileSync(
        join(root, "node_modules", "dep-opt", "package.json"),
        JSON.stringify({ name: "dep-opt" }),
      );
      symlinkSync(external, join(root, "node_modules", "dep-a"));

      const staged = await stagePlugin({ root, prefix: "pi-roam-kit-staged-" });
      try {
        assert.equal(existsSync(join(staged.dir, "node_modules", "dep-a", "package.json")), true);
        assert.equal(lstatSync(join(staged.dir, "node_modules", "dep-a")).isSymbolicLink(), false);
        assert.equal(existsSync(join(staged.dir, "node_modules", "dep-b", "package.json")), true);
        assert.equal(existsSync(join(staged.dir, "node_modules", "dep-opt", "package.json")), true);
        assert.equal(
          existsSync(join(staged.dir, "node_modules", "@earendil-works", "pi-roam")),
          false,
        );
      } finally {
        await staged.cleanup();
      }
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it("stagePlugin resolves hoisted runtime deps from hoistRoot when staging a dependency plugin", async () => {
    const base = mkdtempSync(join(tmpdir(), "pi-roam-kit-hoist-test-"));
    const hostRoot = join(base, "consumer");
    const depPluginRoot = join(hostRoot, "node_modules", "dep-plugin");
    try {
      mkdirSync(join(depPluginRoot), { recursive: true });
      mkdirSync(join(hostRoot, "node_modules", "@igouss", "pi-roam-kit"), { recursive: true });
      writeFileSync(
        join(depPluginRoot, "package.json"),
        JSON.stringify({
          name: "dep-plugin",
          dependencies: { "@igouss/pi-roam-kit": "0.1.4" },
        }),
      );
      writeFileSync(join(depPluginRoot, "server.ts"), "export default {};\n");
      writeFileSync(
        join(hostRoot, "node_modules", "@igouss", "pi-roam-kit", "package.json"),
        JSON.stringify({ name: "@igouss/pi-roam-kit", version: "0.1.4" }),
      );

      const staged = await stagePlugin({
        root: depPluginRoot,
        hoistRoot: hostRoot,
        prefix: "pi-roam-kit-hoist-staged-",
      });
      try {
        assert.equal(existsSync(join(staged.dir, "server.ts")), true);
        assert.equal(
          existsSync(join(staged.dir, "node_modules", "@igouss", "pi-roam-kit", "package.json")),
          true,
        );
      } finally {
        await staged.cleanup();
      }
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
