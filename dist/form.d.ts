import type { SecretUpdate } from "./contract.ts";
/** Result of parsing a bounded integer text field. */
export type IntRangeResult = {
    readonly ok: true;
    readonly value: number;
} | {
    readonly ok: false;
};
/** Builds a `SecretUpdate` action (`clear`, `set`, or `keep`) from password input state. */
export declare function secretUpdateOf(input: string, clear: boolean): SecretUpdate;
/** Formats a millisecond epoch timestamp with `toLocaleString()`, or returns `neverLabel`. */
export declare function formatEpoch(epochMs: number | null, neverLabel: string): string;
/** Splits comma- or whitespace-separated tokens, dropping empty entries. */
export declare function splitTokens(raw: string): string[];
/** Splits newline-separated entries, stripping `#` comment lines and empty entries. */
export declare function splitLines(raw: string): string[];
/** Parses a base-10 integer within `[min, max]` inclusive. */
export declare function parseIntRange(raw: string, min: number, max: number): IntRangeResult;
