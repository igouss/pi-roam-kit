import { type HttpRequest } from "@earendil-works/pi-roam/v1/server";
/**
 * Stages a clean copy of a plugin (excluding `node_modules`, `.git`, and optionally `test`)
 * into a temporary directory, dereferencing non-host runtime `dependencies` into
 * `<staged>/node_modules/` so Chord's `realpath` package containment checks pass.
 */
export declare function stagePlugin(options: {
    readonly root: string;
    readonly prefix?: string;
    readonly extraDirs?: readonly string[];
    readonly keepTests?: boolean;
}): Promise<{
    readonly dir: string;
    readonly cleanup: () => Promise<void>;
}>;
/**
 * Stages a plugin (keeping `test/` and dereferencing runtime dependencies) and runs all
 * `test/*.test.tsx` page tests under Node with Pi Roam's `testing-register.js` hook.
 */
export declare function runPageTests(options: {
    readonly root: string;
    readonly prefix?: string;
    readonly extraDirs?: readonly string[];
    readonly env?: Readonly<Record<string, string>>;
}): Promise<number>;
/** Temporarily overrides environment variables for an async block and restores them in `finally`. */
export declare function withEnv<T>(overrides: Readonly<Record<string, string | undefined>>, fn: () => Promise<T>): Promise<T>;
/** Temporarily overrides environment variables for a sync block and restores them in `finally`. */
export declare function withEnvSync<T>(overrides: Readonly<Record<string, string | undefined>>, fn: () => T): T;
/** Scoped LIFO cleanup helper for tests without `beforeEach`/`afterEach` hooks. */
export interface TestScope {
    readonly defer: (cleanup: () => void | Promise<void>) => void;
    readonly makeTempDir: (prefix?: string) => Promise<string>;
}
/** Runs `fn` with a `TestScope` that restores `envKeys` and executes deferred cleanups in LIFO order. */
export declare function withTestScope<T>(fn: (scope: TestScope) => Promise<T>, options?: {
    readonly envKeys?: readonly string[];
}): Promise<T>;
/** Polls `predicate` until it returns `true` or `timeoutMs` elapses. */
export declare function waitFor(predicate: () => boolean | Promise<boolean>, options?: {
    readonly timeoutMs?: number;
    readonly intervalMs?: number;
    readonly label?: string;
}): Promise<void>;
/** Builds a synthetic Pi Roam `HttpRequest` for direct `SignInProviders` route unit tests. */
export declare function makeTestHttpRequest(options: {
    readonly method: string;
    readonly path: string;
    readonly headers?: Readonly<Record<string, string>>;
    readonly host?: string;
    readonly origin?: string;
    readonly query?: URLSearchParams;
    readonly body?: unknown;
}): HttpRequest;
/** Test facet serving `PageHeadScripts` as JSON for inspecting `signedOut` head script contributions. */
export declare function createPageHeadScriptsFacet(): import("@earendil-works/pi-roam/v1").Facet<{
    kind: "person";
    person: import("@earendil-works/pi-roam/v1").PersonId;
    name: string;
    signIn?: import("@earendil-works/pi-roam/v1").SignInId | undefined;
} | {
    kind: "worker";
    session: import("@earendil-works/pi-roam/v1").SessionId;
} | {
    kind: "server";
}>;
/** Asserts that a `componentPage` session recorded zero browser or React errors. */
export declare function assertNoPageErrors(page: {
    readonly errors: readonly unknown[];
}): void;
