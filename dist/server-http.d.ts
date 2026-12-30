import { type Context, type Schema } from "@earendil-works/pi-roam/v1";
/** Hard ceiling on HTTP response bytes read from external endpoints (2 MiB). */
export declare const MAX_HTTP_RESPONSE_BYTES: number;
/** Default per-request timeout for external HTTP calls (10 seconds). */
export declare const DEFAULT_HTTP_TIMEOUT_MS = 10000;
/** Safe error class carrying only fixed/redacted diagnostic text and optional HTTP status. */
export declare class HttpClientError extends Error {
    readonly status?: number;
    constructor(message: string, status?: number);
}
/** Combines an optional caller `AbortSignal` with a per-request timeout signal. */
export declare function combineAbortTimeout(signal: AbortSignal | undefined, timeoutMs?: number): AbortSignal;
/** Clones an object schema with `additionalProperties: true` for forward-compatible wire parsing. */
export declare function openSchema<T>(schema: Schema<T>): Schema<T>;
/** Reads a `Response` body as UTF-8 text while enforcing a hard byte ceiling. */
export declare function readBoundedText(response: Response, label: string, maxBytes?: number): Promise<string>;
/** Reads and parses a bounded UTF-8 JSON `Response` body. */
export declare function readBoundedJson(response: Response, label: string, maxBytes?: number): Promise<unknown>;
/** Options for `fetchBoundedJson`. */
export interface FetchBoundedJsonOptions<T = unknown> {
    readonly url: string | URL;
    readonly method?: "GET" | "POST" | "PUT" | "DELETE";
    readonly token?: string;
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: unknown;
    readonly schema?: Schema<T>;
    readonly label: string;
    readonly context: Context;
    readonly timeoutMs?: number;
    readonly maxBytes?: number;
}
/**
 * Performs a hardened JSON HTTP call with `redirect: "error"`, combined abort+timeout,
 * secret redaction on failures, bounded response reading, and optional schema validation.
 */
export declare function fetchBoundedJson<T = unknown>(options: FetchBoundedJsonOptions<T>): Promise<T>;
