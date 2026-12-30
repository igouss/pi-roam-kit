import { type Context, checkValue, type Schema } from "@earendil-works/pi-roam/v1";
import { redactSecret } from "./contract.ts";

/** Hard ceiling on HTTP response bytes read from external endpoints (2 MiB). */
export const MAX_HTTP_RESPONSE_BYTES = 2 * 1024 * 1024;

/** Default per-request timeout for external HTTP calls (10 seconds). */
export const DEFAULT_HTTP_TIMEOUT_MS = 10_000;

/** Safe error class carrying only fixed/redacted diagnostic text and optional HTTP status. */
export class HttpClientError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "HttpClientError";
    if (status !== undefined) {
      this.status = status;
    }
  }
}

/** Combines an optional caller `AbortSignal` with a per-request timeout signal. */
export function combineAbortTimeout(
  signal: AbortSignal | undefined,
  timeoutMs: number = DEFAULT_HTTP_TIMEOUT_MS,
): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal === undefined ? timeout : AbortSignal.any([signal, timeout]);
}

/** Clones an object schema with `additionalProperties: true` for forward-compatible wire parsing. */
export function openSchema<T>(schema: Schema<T>): Schema<T> {
  return { ...schema, additionalProperties: true } as Schema<T>;
}

/** Reads a `Response` body as UTF-8 text while enforcing a hard byte ceiling. */
export async function readBoundedText(
  response: Response,
  label: string,
  maxBytes: number = MAX_HTTP_RESPONSE_BYTES,
): Promise<string> {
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
  const chunks: Uint8Array[] = [];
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
  } finally {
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
  } catch {
    throw new HttpClientError(`${label} response was not valid UTF-8`);
  }
}

/** Reads and parses a bounded UTF-8 JSON `Response` body. */
export async function readBoundedJson(
  response: Response,
  label: string,
  maxBytes: number = MAX_HTTP_RESPONSE_BYTES,
): Promise<unknown> {
  const text = await readBoundedText(response, label, maxBytes);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new HttpClientError(`${label} response was not valid JSON`);
  }
}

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

function buildJsonHeaders<T>(options: FetchBoundedJsonOptions<T>): Record<string, string> {
  const headers: Record<string, string> = {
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

function formatFetchError(label: string, error: unknown, token: string | undefined): string {
  const raw = error instanceof Error ? error.message : String(error);
  const detail = token === undefined ? raw : redactSecret(raw, token);
  return `${label} request failed: ${detail}`;
}

/**
 * Performs a hardened JSON HTTP call with `redirect: "error"`, combined abort+timeout,
 * secret redaction on failures, bounded response reading, and optional schema validation.
 */
export async function fetchBoundedJson<T = unknown>(
  options: FetchBoundedJsonOptions<T>,
): Promise<T> {
  const init: RequestInit = {
    method: options.method ?? "GET",
    headers: buildJsonHeaders(options),
    redirect: "error",
    signal: combineAbortTimeout(
      options.context.abortSignal,
      options.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS,
    ),
  };
  if (options.body !== undefined) {
    init.body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(options.url, init);
  } catch (error) {
    options.context.abortSignal?.throwIfAborted();
    throw new HttpClientError(formatFetchError(options.label, error, options.token));
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new HttpClientError(
      `${options.label} request returned HTTP ${response.status}`,
      response.status,
    );
  }

  const parsed = await readBoundedJson(
    response,
    options.label,
    options.maxBytes ?? MAX_HTTP_RESPONSE_BYTES,
  );
  if (options.schema !== undefined) {
    const reason = checkValue(options.schema, parsed);
    if (reason !== undefined) {
      throw new HttpClientError(`Unexpected ${options.label} response: ${reason}`);
    }
  }
  return parsed as T;
}
