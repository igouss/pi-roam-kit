import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { type HttpRequest, PageHeadScripts } from "@earendil-works/pi-roam/v1/server";

const HOST_PACKAGES = new Set([
  "@earendil-works/pi-roam",
  "@earendil-works/elanor-react",
  "@earendil-works/chord",
  "react",
  "react-dom",
]);

interface PackageManifest {
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
}

async function readManifest(dir: string): Promise<PackageManifest | undefined> {
  const pkgPath = join(dir, "package.json");
  if (!existsSync(pkgPath)) {
    return undefined;
  }
  return JSON.parse(await readFile(pkgPath, "utf8")) as PackageManifest;
}

function runtimeDepNames(manifest: PackageManifest): string[] {
  return [
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.optionalDependencies ?? {}),
  ];
}

function findHoistedDependencyDir(
  root: string,
  hoistRoot: string,
  dep: string,
): string | undefined {
  const localDir = join(root, "node_modules", dep);
  if (existsSync(localDir)) {
    return localDir;
  }
  if (hoistRoot !== root) {
    const parentDir = join(hoistRoot, "node_modules", dep);
    if (existsSync(parentDir)) {
      return parentDir;
    }
  }
  return undefined;
}

async function resolveDependencyDir(
  root: string,
  hoistRoot: string,
  targetDir: string,
  item: { readonly pkgDir: string; readonly dep: string },
  copiedHoisted: Set<string>,
): Promise<string | undefined> {
  if (item.pkgDir !== root) {
    const nestedDir = join(item.pkgDir, "node_modules", item.dep);
    if (existsSync(nestedDir)) {
      return nestedDir;
    }
  }
  if (copiedHoisted.has(item.dep)) {
    return undefined;
  }
  const hoistedDir = findHoistedDependencyDir(root, hoistRoot, item.dep);
  if (hoistedDir === undefined) {
    return undefined;
  }
  copiedHoisted.add(item.dep);
  await cp(hoistedDir, join(targetDir, "node_modules", item.dep), {
    recursive: true,
    dereference: true,
  });
  return hoistedDir;
}

async function copyRuntimeDependencies(
  root: string,
  hoistRoot: string,
  targetDir: string,
): Promise<void> {
  const rootManifest = await readManifest(root);
  if (rootManifest === undefined) {
    return;
  }
  const copiedHoisted = new Set<string>();
  const visitedDirs = new Set<string>();
  const queue: { readonly pkgDir: string; readonly dep: string }[] = runtimeDepNames(
    rootManifest,
  ).map((dep) => ({ pkgDir: root, dep }));

  while (queue.length > 0) {
    const item = queue.shift();
    if (item === undefined || HOST_PACKAGES.has(item.dep)) {
      continue;
    }
    const resolvedDir = await resolveDependencyDir(root, hoistRoot, targetDir, item, copiedHoisted);
    if (resolvedDir === undefined || visitedDirs.has(resolvedDir)) {
      continue;
    }
    visitedDirs.add(resolvedDir);
    const manifest = await readManifest(resolvedDir);
    for (const nextDep of manifest === undefined ? [] : runtimeDepNames(manifest)) {
      queue.push({ pkgDir: resolvedDir, dep: nextDep });
    }
  }
}

/**
 * Stages a clean copy of a plugin (excluding `node_modules`, `.git`, and optionally `test`)
 * into a temporary directory, dereferencing non-host runtime `dependencies` into
 * `<staged>/node_modules/` so Chord's `realpath` package containment checks pass.
 * Pass `hoistRoot` when staging a dependency plugin located inside another repo's `node_modules`.
 */
export async function stagePlugin(options: {
  readonly root: string;
  readonly hoistRoot?: string;
  readonly prefix?: string;
  readonly extraDirs?: readonly string[];
  readonly keepTests?: boolean;
}): Promise<{
  readonly dir: string;
  readonly cleanup: () => Promise<void>;
}> {
  const excluded = new Set(["node_modules", ".git"]);
  if (options.keepTests !== true) {
    excluded.add("test");
  }
  const dir = await mkdtemp(join(tmpdir(), options.prefix ?? "pi-roam-plugin-"));
  try {
    const entries = await readdir(options.root);
    for (const name of entries) {
      if (excluded.has(name)) {
        continue;
      }
      await cp(join(options.root, name), join(dir, name), { recursive: true });
    }
    for (const extra of options.extraDirs ?? []) {
      const srcExtra = join(options.root, extra);
      const dstExtra = join(dir, extra);
      if (existsSync(srcExtra) && !existsSync(dstExtra)) {
        await cp(srcExtra, dstExtra, { recursive: true });
      }
    }
    await copyRuntimeDependencies(options.root, options.hoistRoot ?? options.root, dir);
    return {
      dir,
      cleanup: () => rm(dir, { recursive: true, force: true }),
    };
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}

/**
 * Stages a plugin (keeping `test/` and dereferencing runtime dependencies) and runs all
 * `test/*.test.tsx` page tests under Node with Pi Roam's `testing-register.js` hook.
 */
export async function runPageTests(options: {
  readonly root: string;
  readonly prefix?: string;
  readonly extraDirs?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
}): Promise<number> {
  const staged = await stagePlugin({
    root: options.root,
    prefix: options.prefix ?? "pi-roam-page-",
    ...(options.extraDirs === undefined ? {} : { extraDirs: options.extraDirs }),
    keepTests: true,
  });
  try {
    const testDir = join(staged.dir, "test");
    if (!existsSync(testDir)) {
      return 0;
    }
    const testFiles = (await readdir(testDir))
      .filter((name) => name.endsWith(".test.tsx"))
      .sort()
      .map((name) => join(testDir, name));
    if (testFiles.length === 0) {
      return 0;
    }

    const registerUrl = pathToFileURL(
      join(
        options.root,
        "node_modules",
        "@earendil-works",
        "pi-roam",
        "dist",
        "src",
        "api",
        "v1",
        "testing-register.js",
      ),
    ).href;

    const result = spawnSync(
      process.execPath,
      [
        "--disable-warning=ExperimentalWarning",
        "--import",
        registerUrl,
        "--test",
        "--test-timeout=120000",
        "--test-force-exit",
        ...testFiles,
      ],
      {
        cwd: options.root,
        stdio: "inherit",
        env: {
          ...process.env,
          ...(options.env ?? {}),
          NODE_PATH: join(options.root, "node_modules"),
        },
      },
    );
    return result.status ?? 1;
  } finally {
    await staged.cleanup();
  }
}

function applyEnvOverrides(
  overrides: Readonly<Record<string, string | undefined>>,
): Map<string, string | undefined> {
  const saved = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(overrides)) {
    saved.set(key, process.env[key]);
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  return saved;
}

function restoreEnv(saved: ReadonlyMap<string, string | undefined>): void {
  for (const [key, prev] of saved) {
    if (prev === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = prev;
    }
  }
}

/** Temporarily overrides environment variables for an async block and restores them in `finally`. */
export async function withEnv<T>(
  overrides: Readonly<Record<string, string | undefined>>,
  fn: () => Promise<T>,
): Promise<T> {
  const saved = applyEnvOverrides(overrides);
  try {
    return await fn();
  } finally {
    restoreEnv(saved);
  }
}

/** Temporarily overrides environment variables for a sync block and restores them in `finally`. */
export function withEnvSync<T>(
  overrides: Readonly<Record<string, string | undefined>>,
  fn: () => T,
): T {
  const saved = applyEnvOverrides(overrides);
  try {
    return fn();
  } finally {
    restoreEnv(saved);
  }
}

/** Scoped LIFO cleanup helper for tests without `beforeEach`/`afterEach` hooks. */
export interface TestScope {
  readonly defer: (cleanup: () => void | Promise<void>) => void;
  readonly makeTempDir: (prefix?: string) => Promise<string>;
}

/** Runs `fn` with a `TestScope` that restores `envKeys` and executes deferred cleanups in LIFO order. */
export async function withTestScope<T>(
  fn: (scope: TestScope) => Promise<T>,
  options?: { readonly envKeys?: readonly string[] },
): Promise<T> {
  const savedEnv = new Map<string, string | undefined>();
  for (const key of options?.envKeys ?? []) {
    savedEnv.set(key, process.env[key]);
  }
  const cleanups: (() => void | Promise<void>)[] = [];
  const scope: TestScope = {
    defer: (cleanup) => {
      cleanups.push(cleanup);
    },
    makeTempDir: async (prefix = "pi-roam-test-") => {
      const dir = await mkdtemp(join(tmpdir(), prefix));
      cleanups.push(() => rm(dir, { recursive: true, force: true }));
      return dir;
    },
  };
  try {
    return await fn(scope);
  } finally {
    for (let i = cleanups.length - 1; i >= 0; i -= 1) {
      const cleanup = cleanups[i];
      if (cleanup !== undefined) {
        await cleanup();
      }
    }
    restoreEnv(savedEnv);
  }
}

/** Polls `predicate` until it returns `true` or `timeoutMs` elapses. */
export async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  options?: { readonly timeoutMs?: number; readonly intervalMs?: number; readonly label?: string },
): Promise<void> {
  const timeoutMs = options?.timeoutMs ?? 5_000;
  const intervalMs = options?.intervalMs ?? 25;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await predicate()) {
      return;
    }
    if (Date.now() >= deadline) {
      throw new Error(`waitFor timed out after ${timeoutMs}ms: ${options?.label ?? "condition"}`);
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

/** Builds a synthetic Pi Roam `HttpRequest` for direct `SignInProviders` route unit tests. */
export function makeTestHttpRequest(options: {
  readonly method: string;
  readonly path: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly host?: string;
  readonly origin?: string;
  readonly query?: URLSearchParams;
  readonly body?: unknown;
}): HttpRequest {
  const host = options.host ?? "127.0.0.1";
  const headers = new Headers(options.headers ?? {});
  if (!headers.has("host")) {
    headers.set("host", host);
  }
  return {
    method: options.method,
    path: options.path,
    params: {},
    query: options.query ?? new URLSearchParams(),
    headers,
    origin: options.origin ?? `https://${host}`,
    provenance: { kind: "remote", host },
    framer: undefined,
    nonce: "test-nonce",
    remoteAddress: "127.0.0.1",
    json: async () => (options.body ?? null) as import("@earendil-works/pi-roam/v1").JsonValue,
    body: async function* () {
      await Promise.resolve();
      if (options.body !== undefined) {
        yield Buffer.from(JSON.stringify(options.body), "utf8");
      }
    },
  };
}

/** Test facet serving `PageHeadScripts` as JSON for inspecting `signedOut` head script contributions. */
export function createPageHeadScriptsFacet() {
  return defineFacet((host) => {
    host.serve(PageHeadScripts, {
      compose: (entries) => JSON.stringify(entries.map((entry) => entry.value)),
    });
  });
}
