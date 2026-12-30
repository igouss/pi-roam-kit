import type { SecretUpdate } from "./contract.ts";

/** Result of parsing a bounded integer text field. */
export type IntRangeResult = { readonly ok: true; readonly value: number } | { readonly ok: false };

/** Builds a `SecretUpdate` action (`clear`, `set`, or `keep`) from password input state. */
export function secretUpdateOf(input: string, clear: boolean): SecretUpdate {
  if (clear) {
    return { kind: "clear" };
  }
  const trimmed = input.trim();
  if (trimmed.length > 0) {
    return { kind: "set", value: trimmed };
  }
  return { kind: "keep" };
}

/** Formats a millisecond epoch timestamp with `toLocaleString()`, or returns `neverLabel`. */
export function formatEpoch(epochMs: number | null, neverLabel: string): string {
  if (epochMs === null) {
    return neverLabel;
  }
  return new Date(epochMs).toLocaleString();
}

/** Splits comma- or whitespace-separated tokens, dropping empty entries. */
export function splitTokens(raw: string): string[] {
  return raw
    .split(/[\s,]+/)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

/** Splits newline-separated entries, stripping `#` comment lines and empty entries. */
export function splitLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
}

/** Parses a base-10 integer within `[min, max]` inclusive. */
export function parseIntRange(raw: string, min: number, max: number): IntRangeResult {
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    return { ok: false };
  }
  const value = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    return { ok: false };
  }
  return { ok: true, value };
}
