import { type Ctx, type MessageData, type PersonId, type PiRoamPrincipal, type Schema, type ThingId } from "@earendil-works/pi-roam/v1";
import { type Applied } from "@earendil-works/pi-roam/v1/server";
import type { SecretUpdate, VaultTokenRef } from "./contract.ts";
/** Policy governing URL normalization and optional plaintext `http://` allowances. */
export interface UrlPolicy {
    readonly allowPrivateHttp?: boolean;
    readonly trustedHttpHosts?: readonly string[];
    readonly allowPrivateHttpEnvVar?: string;
    readonly trustedHttpHostsEnvVar?: string;
}
/** Validates and normalizes an HTTP(S) origin URL (rejecting credentials, control chars, and extra path/query when strict). */
export declare function normalizeHttpOrigin(raw: string, policy?: UrlPolicy): string | null;
/** Validates and normalizes a strict public origin URL (rejecting query, hash, and non-root paths). */
export declare function normalizeStrictOrigin(raw: string, policy?: UrlPolicy): string | null;
/** Validates and normalizes an HTTP(S) endpoint URL preserving path and stripping hash. */
export declare function normalizeEndpointUrl(raw: string, policy?: UrlPolicy): string | null;
/** Reads a trimmed non-empty secret value from disk, returning `undefined` on missing/empty/error. */
export declare function readSecretFile(filePath: string): string | undefined;
/** Reads a declarative secret from a `*_FILE` env var (preferred) or inline env var fallback. */
export declare function readEnvSecret(spec: {
    readonly fileVar?: string;
    readonly inlineVar: string;
}): string | undefined;
/** Parses a boolean env var with default `fallback` (`0`, `false`, `no` are false). */
export declare function parseEnvBool(name: string, fallback: boolean): boolean;
/** Parses an opt-in boolean env var (`1`, `true`, `yes` are true). */
export declare function parseEnvOptInBool(name: string): boolean;
/** Parses an integer env var clamped to `[min, max]`, returning `fallback` when absent or out of range. */
export declare function parseEnvIntRange(name: string, min: number, max: number, fallback: number): number;
/** Writes or replaces a secret in Pi Roam's Secrets vault, zeroizing the encoded buffer in `finally`. */
export declare function writeVaultSecret(thing: ThingId, existing: VaultTokenRef | null, value: string, ctx: Ctx<PiRoamPrincipal>): Promise<VaultTokenRef>;
/**
 * Applies a `SecretUpdate` (`keep` | `clear` | `set`) to a vault reference.
 * Returns `undefined` when unchanged (`keep` or omitted), `null` when cleared, or the new `VaultTokenRef`.
 */
export declare function applySecretUpdate(thing: ThingId, existing: VaultTokenRef | null, update: SecretUpdate | undefined, ctx: Ctx<PiRoamPrincipal>): Promise<VaultTokenRef | null | undefined>;
/** Reads and UTF-8 decodes a secret stored in Pi Roam's Secrets vault. */
export declare function readVaultSecret(ref: VaultTokenRef, ctx: Ctx<PiRoamPrincipal>): Promise<string>;
/** Asserts that `person` is defined and holds `OwnerAccess` on the machine, else throws `forbidden`. */
export declare function requireOwner(person: PersonId | undefined, errorPrefix: string, message: MessageData, ctx: Ctx<PiRoamPrincipal>): Promise<PersonId>;
/** Builds a `thingServer` `policy.value` descriptor that reports `written` for every applied field. */
export declare function createPolicyValue<const TFields extends Readonly<Record<string, Schema<unknown>>>>(spec: {
    readonly fields: TFields;
    readonly read: (thing: ThingId, ctx: Ctx<PiRoamPrincipal>) => Promise<{
        [K in keyof TFields]: TFields[K] extends Schema<infer V> ? V : never;
    }>;
    readonly apply: (thing: ThingId, values: Partial<{
        [K in keyof TFields]: TFields[K] extends Schema<infer V> ? V : never;
    }>, ctx: Ctx<PiRoamPrincipal>) => Promise<void>;
}): {
    fields: TFields;
    read: (thing: ThingId, ctx: Ctx<PiRoamPrincipal>) => Promise<{ [K in keyof TFields]: TFields[K] extends Schema<infer V> ? V : never; }>;
    apply: (thing: ThingId, values: Partial<{ [K in keyof TFields]: TFields[K] extends Schema<infer V> ? V : never; }>, ctx: Ctx<PiRoamPrincipal>) => Promise<{ -readonly [K in keyof TFields]?: Applied | undefined; }>;
};
