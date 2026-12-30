import { checkValue } from "@earendil-works/pi-roam/v1";
import { redactSecret } from "./contract.js";
/** Hard ceiling on HTTP response bytes read from external endpoints (2 MiB). */
export const MAX_HTTP_RESPONSE_BYTES = 2 * 1024 * 1024;
/** Default per-request timeout for external HTTP calls (10 seconds). */
export const DEFAULT_HTTP_TIMEOUT_MS = 10_000;
/** Safe error class carrying only fixed/redacted diagnostic text and optional HTTP status. */
export class HttpClientError extends Error {
    status;
    constructor(message, status) {
        super(message);
        this.name = "HttpClientError";
        if (status !== undefined) {
            this.status = status;
        }
    }
}
/** Combines an optional caller `AbortSignal` with a per-request timeout signal. */
export function combineAbortTimeout(signal, timeoutMs = DEFAULT_HTTP_TIMEOUT_MS) {
    const timeout = AbortSignal.timeout(timeoutMs);
    return signal === undefined ? timeout : AbortSignal.any([signal, timeout]);
}
/** Clones an object schema with `additionalProperties: true` for forward-compatible wire parsing. */
export function openSchema(schema) {
    return { ...schema, additionalProperties: true };
}
/** Reads a `Response` body as UTF-8 text while enforcing a hard byte ceiling. */
export async function readBoundedText(response, label, maxBytes = MAX_HTTP_RESPONSE_BYTES) {
    const contentLength = response.headers.get("content-length");
    if (contentLength !== null) {
        const declared = Number.parseInt(contentLength, 10);
        if (Number.isFinite(declared) && declared > maxBytes) {
            await response.body?.cancel().catch(() => undefined);
            throw new HttpClientError(`${label} response exceeded ${maxBytes} bytes`);
        }
    }
    if (response.body === null) {
        throw new HttpClientError(`${label} returned an empty body`);
    }
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) {
                break;
            }
            total += value.byteLength;
            if (total > maxBytes) {
                await reader.cancel().catch(() => undefined);
                throw new HttpClientError(`${label} response exceeded ${maxBytes} bytes`);
            }
            chunks.push(value);
        }
    }
    finally {
        reader.releaseLock();
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
    }
    try {
        return new TextDecoder("utf-8", { fatal: true }).decode(merged);
    }
    catch {
        throw new HttpClientError(`${label} response was not valid UTF-8`);
    }
}
/** Reads and parses a bounded UTF-8 JSON `Response` body. */
export async function readBoundedJson(response, label, maxBytes = MAX_HTTP_RESPONSE_BYTES) {
    const text = await readBoundedText(response, label, maxBytes);
    try {
        return JSON.parse(text);
    }
    catch {
        throw new HttpClientError(`${label} response was not valid JSON`);
    }
}
function buildJsonHeaders(options) {
    const headers = {
        Accept: "application/json",
        ...(options.headers ?? {}),
    };
    if (options.token !== undefined && options.token.length > 0) {
        headers.Authorization = `Bearer ${options.token}`;
    }
    if (options.body !== undefined) {
        headers["Content-Type"] = "application/json";
    }
    return headers;
}
function formatFetchError(label, error, token) {
    const raw = error instanceof Error ? error.message : String(error);
    const detail = token === undefined ? raw : redactSecret(raw, token);
    return `${label} request failed: ${detail}`;
}
/**
 * Performs a hardened JSON HTTP call with `redirect: "error"`, combined abort+timeout,
 * secret redaction on failures, bounded response reading, and optional schema validation.
 */
export async function fetchBoundedJson(options) {
    const init = {
        method: options.method ?? "GET",
        headers: buildJsonHeaders(options),
        redirect: "error",
        signal: combineAbortTimeout(options.context.abortSignal, options.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS),
    };
    if (options.body !== undefined) {
        init.body = JSON.stringify(options.body);
    }
    let response;
    try {
        response = await fetch(options.url, init);
    }
    catch (error) {
        options.context.abortSignal?.throwIfAborted();
        throw new HttpClientError(formatFetchError(options.label, error, options.token));
    }
    if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        throw new HttpClientError(`${options.label} request returned HTTP ${response.status}`, response.status);
    }
    const parsed = await readBoundedJson(response, options.label, options.maxBytes ?? MAX_HTTP_RESPONSE_BYTES);
    if (options.schema !== undefined) {
        const reason = checkValue(options.schema, parsed);
        if (reason !== undefined) {
            throw new HttpClientError(`Unexpected ${options.label} response: ${reason}`);
        }
    }
    return parsed;
}
