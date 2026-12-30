import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const PACOTE_PREPARE_SCRIPTS = [
  "build",
  "prepare",
  "prepack",
  "preinstall",
  "install",
  "postinstall",
];

/**
 * Returns any script names in `scripts` that cause npm's `pacote` git fetcher
 * to ignore `--omit=dev --ignore-scripts` and run a nested `npm install --include=dev`.
 */
export function findPacotePrepareScripts(scripts) {
  if (typeof scripts !== "object" || scripts === null) {
    return [];
  }
  return PACOTE_PREPARE_SCRIPTS.filter((name) => Object.hasOwn(scripts, name));
}

/**
 * Checks `<rootDir>/package.json` for pacote git-prepare trigger scripts.
 * Missing `package.json` is treated as ok (for plugin folders without one).
 */
export async function checkPackageNoPacotePrepareScripts(rootDir) {
  let raw;
  try {
    raw = await readFile(join(rootDir, "package.json"), "utf8");
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return { ok: true, forbidden: [] };
    }
    throw error;
  }
  const pkg = JSON.parse(raw);
  const forbidden = findPacotePrepareScripts(pkg.scripts);
  if (forbidden.length > 0) {
    return {
      ok: false,
      forbidden,
      message:
        `package.json defines pacote git-prepare trigger script(s): ${forbidden.join(", ")}.\n` +
        `Rename them (e.g. "compile") so git installs skip nested \`npm install --include=dev\`.\n`,
    };
  }
  return { ok: true, forbidden: [] };
}
