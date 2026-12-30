import { readFileSync } from "node:fs";
import { isIP } from "node:net";
import {
  type Ctx,
  forbidden,
  type MessageData,
  type PersonId,
  type PiRoamPrincipal,
  type Schema,
  type ThingId,
} from "@earendil-works/pi-roam/v1";
import { type Applied, callerKey, OwnerAccess } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import type { SecretUpdate, VaultTokenRef } from "./contract.ts";

const CONTROL_CHARS_PATTERN = /[\p{Cc}\p{Cf}]/u;
const WRITTEN: Applied = { kind: "written" };

/** Policy governing URL normalization and optional plaintext `http://` allowances. */
export interface UrlPolicy {
  readonly allowPrivateHttp?: boolean;
  readonly trustedHttpHosts?: readonly string[];
  readonly allowPrivateHttpEnvVar?: string;
  readonly trustedHttpHostsEnvVar?: string;
}

function unbracketHost(hostname: string): string {
  const lower = hostname.toLowerCase();
  if (lower.startsWith("[") && lower.endsWith("]")) {
    return lower.slice(1, -1);
  }
  return lower;
}

function isLoopbackHost(hostname: string): boolean {
  const host = unbracketHost(hostname);
  return host === "localhost" || host === "::1" || host === "127.0.0.1" || host.startsWith("127.");
}

function isPrivateIpv4(host: string): boolean {
  const octets = host.split(".").map((part) => Number.parseInt(part, 10));
  const a = octets[0] ?? -1;
  const b = octets[1] ?? -1;
  return (
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}

function decodeMappedIpv4(mapped: string): string | null {
  if (isIP(mapped) === 4) {
    return mapped;
  }
  const hexParts = mapped.split(":");
  if (hexParts.length !== 2) {
    return null;
  }
  const hi = Number.parseInt(hexParts[0] ?? "", 16);
  const lo = Number.parseInt(hexParts[1] ?? "", 16);
  if (!(Number.isFinite(hi) && Number.isFinite(lo))) {
    return null;
  }
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

function isPrivateIpv6(host: string): boolean {
  if (host.startsWith("::ffff:")) {
    const mapped = decodeMappedIpv4(host.slice("::ffff:".length));
    return mapped !== null && isPrivateIpv4(mapped);
  }
  const firstWord = Number.parseInt(host.split(":")[0] ?? "", 16);
  if (!Number.isFinite(firstWord)) {
    return false;
  }
  return (firstWord & 0xfe00) === 0xfc00 || (firstWord & 0xffc0) === 0xfe80;
}

function isPrivateIpHost(hostname: string): boolean {
  const host = unbracketHost(hostname);
  const ipVersion = isIP(host);
  if (ipVersion === 4) {
    return isPrivateIpv4(host);
  }
  if (ipVersion === 6) {
    return isPrivateIpv6(host);
  }
  return false;
}

function parseTrustedHostsEnv(envVar: string | undefined): string[] {
  if (envVar === undefined) {
    return [];
  }
  const raw = process.env[envVar];
  if (!raw) {
    return [];
  }
  return raw
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
}

function isTrustedHttpHost(parsed: URL, trustedHosts: readonly string[]): boolean {
  if (trustedHosts.length === 0) {
    return false;
  }
  const hostname = parsed.hostname.toLowerCase();
  const bareHostname = unbracketHost(parsed.hostname);
  const hostWithPort = parsed.host.toLowerCase();
  for (const rawEntry of trustedHosts) {
    const entry = rawEntry.trim().toLowerCase();
    if (entry.length === 0) {
      continue;
    }
    if (
      entry === hostWithPort ||
      entry === hostname ||
      entry === bareHostname ||
      unbracketHost(entry) === bareHostname
    ) {
      return true;
    }
  }
  return false;
}

function isAllowedHttpUrl(parsed: URL, policy?: UrlPolicy): boolean {
  if (isLoopbackHost(parsed.hostname)) {
    return true;
  }
  const allowPrivateHttp =
    policy?.allowPrivateHttp ??
    (policy?.allowPrivateHttpEnvVar === undefined
      ? false
      : parseEnvOptInBool(policy.allowPrivateHttpEnvVar));
  if (allowPrivateHttp && isPrivateIpHost(parsed.hostname)) {
    return true;
  }
  const trustedHosts =
    policy?.trustedHttpHosts ?? parseTrustedHostsEnv(policy?.trustedHttpHostsEnvVar);
  return isTrustedHttpHost(parsed, trustedHosts);
}

function parseSafeUrl(raw: string, policy?: UrlPolicy): URL | "" | null {
  if (CONTROL_CHARS_PATTERN.test(raw)) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return "";
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    return null;
  }
  if (parsed.protocol === "https:") {
    return parsed;
  }
  if (parsed.protocol === "http:" && isAllowedHttpUrl(parsed, policy)) {
    return parsed;
  }
  return null;
}

/** Validates and normalizes an HTTP(S) origin URL (rejecting credentials, control chars, and extra path/query when strict). */
export function normalizeHttpOrigin(raw: string, policy?: UrlPolicy): string | null {
  const parsed = parseSafeUrl(raw, policy);
  if (parsed === "" || parsed === null) {
    return parsed;
  }
  return parsed.origin;
}

/** Validates and normalizes a strict public origin URL (rejecting query, hash, and non-root paths). */
export function normalizeStrictOrigin(raw: string, policy?: UrlPolicy): string | null {
  const parsed = parseSafeUrl(raw, policy);
  if (parsed === "" || parsed === null) {
    return parsed;
  }
  if (parsed.search.length > 0 || parsed.hash.length > 0) {
    return null;
  }
  if (parsed.pathname !== "/" && parsed.pathname !== "") {
    return null;
  }
  return parsed.origin;
}

/** Validates and normalizes an HTTP(S) endpoint URL preserving path and stripping hash. */
export function normalizeEndpointUrl(raw: string, policy?: UrlPolicy): string | null {
  const parsed = parseSafeUrl(raw, policy);
  if (parsed === "" || parsed === null) {
    return parsed;
  }
  if (parsed.search.length > 0 || parsed.hash.length > 0) {
    return null;
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${cleanPath}`;
}

/** Reads a trimmed non-empty secret value from disk, returning `undefined` on missing/empty/error. */
export function readSecretFile(filePath: string): string | undefined {
  try {
    const content = readFileSync(filePath, "utf8").trim();
    return content.length > 0 ? content : undefined;
  } catch {
    return undefined;
  }
}

/** Reads a declarative secret from a `*_FILE` env var (preferred) or inline env var fallback. */
export function readEnvSecret(spec: {
  readonly fileVar?: string;
  readonly inlineVar: string;
}): string | undefined {
  if (spec.fileVar !== undefined) {
    const secretFile = process.env[spec.fileVar]?.trim();
    if (secretFile !== undefined && secretFile.length > 0) {
      const fromFile = readSecretFile(secretFile);
      if (fromFile !== undefined) {
        return fromFile;
      }
    }
  }
  const value = process.env[spec.inlineVar]?.trim();
  return value !== undefined && value.length > 0 ? value : undefined;
}

/** Parses a boolean env var with default `fallback` (`0`, `false`, `no` are false). */
export function parseEnvBool(name: string, fallback: boolean): boolean {
  const raw = process.env[name]?.trim().toLowerCase();
  if (raw === undefined || raw.length === 0) {
    return fallback;
  }
  return raw !== "0" && raw !== "false" && raw !== "no";
}

/** Parses an opt-in boolean env var (`1`, `true`, `yes` are true). */
export function parseEnvOptInBool(name: string): boolean {
  const raw = process.env[name]?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

/** Parses an integer env var clamped to `[min, max]`, returning `fallback` when absent or out of range. */
export function parseEnvIntRange(name: string, min: number, max: number, fallback: number): number {
  const raw = Number.parseInt(process.env[name] ?? "", 10);
  if (Number.isFinite(raw) && raw >= min && raw <= max) {
    return raw;
  }
  return fallback;
}

/** Writes or replaces a secret in Pi Roam's Secrets vault, zeroizing the encoded buffer in `finally`. */
export async function writeVaultSecret(
  thing: ThingId,
  existing: VaultTokenRef | null,
  value: string,
  ctx: Ctx<PiRoamPrincipal>,
): Promise<VaultTokenRef> {
  const secrets = await ctx.get(Secrets, {});
  const encoded = new TextEncoder().encode(value);
  try {
    if (existing !== null && existing.thing === thing) {
      await secrets.replace({ thing, token: existing.token, value: encoded }, ctx);
      return existing;
    }
    if (existing !== null) {
      await secrets.remove({ thing: existing.thing, token: existing.token }, ctx);
    }
    const token = await secrets.put({ thing, value: encoded }, ctx);
    return { thing, token };
  } finally {
    encoded.fill(0);
  }
}

/**
 * Applies a `SecretUpdate` (`keep` | `clear` | `set`) to a vault reference.
 * Returns `undefined` when unchanged (`keep` or omitted), `null` when cleared, or the new `VaultTokenRef`.
 */
export async function applySecretUpdate(
  thing: ThingId,
  existing: VaultTokenRef | null,
  update: SecretUpdate | undefined,
  ctx: Ctx<PiRoamPrincipal>,
): Promise<VaultTokenRef | null | undefined> {
  if (update === undefined || update.kind === "keep") {
    return undefined;
  }
  if (update.kind === "clear") {
    if (existing !== null) {
      const secrets = await ctx.get(Secrets, {});
      await secrets.remove({ thing: existing.thing, token: existing.token }, ctx);
    }
    return null;
  }
  return writeVaultSecret(thing, existing, update.value, ctx);
}

/** Reads and UTF-8 decodes a secret stored in Pi Roam's Secrets vault. */
export async function readVaultSecret(
  ref: VaultTokenRef,
  ctx: Ctx<PiRoamPrincipal>,
): Promise<string> {
  const secrets = await ctx.get(Secrets, {});
  return withSecret(
    secrets,
    { thing: ref.thing, token: ref.token },
    (bytes) => new TextDecoder().decode(bytes),
    ctx,
  );
}

/** Asserts that `person` is defined and holds `OwnerAccess` on the machine, else throws `forbidden`. */
export async function requireOwner(
  person: PersonId | undefined,
  errorPrefix: string,
  message: MessageData,
  ctx: Ctx<PiRoamPrincipal>,
): Promise<PersonId> {
  if (person === undefined) {
    throw forbidden(`${errorPrefix}: only the machine owner may perform this action`, { message });
  }
  const access = await ctx.get(OwnerAccess, {
    callerKey: callerKey({ kind: "person", person, name: "" }),
  });
  if (!access.owner.value) {
    throw forbidden(`${errorPrefix}: only the machine owner may perform this action`, { message });
  }
  return person;
}

/** Builds a `thingServer` `policy.value` descriptor that reports `written` for every applied field. */
export function createPolicyValue<
  const TFields extends Readonly<Record<string, Schema<unknown>>>,
>(spec: {
  readonly fields: TFields;
  readonly read: (
    thing: ThingId,
    ctx: Ctx<PiRoamPrincipal>,
  ) => Promise<{
    [K in keyof TFields]: TFields[K] extends Schema<infer V> ? V : never;
  }>;
  readonly apply: (
    thing: ThingId,
    values: Partial<{
      [K in keyof TFields]: TFields[K] extends Schema<infer V> ? V : never;
    }>,
    ctx: Ctx<PiRoamPrincipal>,
  ) => Promise<void>;
}) {
  const fieldNames = Object.keys(spec.fields) as (keyof TFields)[];
  return {
    fields: spec.fields,
    read: spec.read,
    apply: async (
      thing: ThingId,
      values: Partial<{
        [K in keyof TFields]: TFields[K] extends Schema<infer V> ? V : never;
      }>,
      ctx: Ctx<PiRoamPrincipal>,
    ) => {
      await spec.apply(thing, values, ctx);
      const applied: { -readonly [K in keyof TFields]?: Applied } = {};
      for (const field of fieldNames) {
        if (values[field] !== undefined) {
          applied[field] = WRITTEN;
        }
      }
      return applied;
    },
  };
}
