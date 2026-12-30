import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pluginFile } from "@earendil-works/chord/plugins";

/** Options for resolving a Nix-injected or locally built `.wasm` bundle. */
export interface WasmBundleOptions {
  readonly wasmBytes?: BufferSource | WebAssembly.Module;
  readonly wasmPath?: string;
  readonly wasmDir?: string;
}

/** Resolved location or in-memory source for a `.wasm` binary. */
export interface ResolvedWasmBundle {
  readonly wasmPath: string | undefined;
  readonly wasmBytes: BufferSource | WebAssembly.Module | undefined;
}

/** Linear-memory allocator hooks exported by Rust `wasm32-unknown-unknown` modules. */
export interface WasmAllocatorExports {
  readonly memory: WebAssembly.Memory;
  readonly alloc: (len: number) => number;
  readonly dealloc: (ptr: number, len: number) => void;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function defaultPluginWasmPath(filename: string): string {
  try {
    return pluginFile(`wasm/${filename}`);
  } catch {
    return resolve("wasm", filename);
  }
}

/**
 * Resolves a `.wasm` binary using precedence:
 * `options.wasmBytes` -> `options.wasmDir` -> `options.wasmPath` ->
 * `<envPrefix>_DIR` -> `<envPrefix>_PATH` -> `pluginFile("wasm/<filename>")`.
 */
export function resolveWasmBundle(spec: {
  readonly filename: string;
  readonly envPrefix: string;
  readonly options?: WasmBundleOptions;
}): ResolvedWasmBundle {
  const options = spec.options ?? {};
  if (options.wasmBytes !== undefined) {
    return { wasmPath: undefined, wasmBytes: options.wasmBytes };
  }
  if (options.wasmDir !== undefined && options.wasmDir.length > 0) {
    return { wasmPath: join(options.wasmDir, spec.filename), wasmBytes: undefined };
  }
  if (options.wasmPath !== undefined && options.wasmPath.length > 0) {
    return { wasmPath: options.wasmPath, wasmBytes: undefined };
  }
  const envDir = process.env[`${spec.envPrefix}_DIR`];
  if (envDir !== undefined && envDir.length > 0) {
    return { wasmPath: join(envDir, spec.filename), wasmBytes: undefined };
  }
  const envPath = process.env[`${spec.envPrefix}_PATH`];
  if (envPath !== undefined && envPath.length > 0) {
    return { wasmPath: envPath, wasmBytes: undefined };
  }
  return { wasmPath: defaultPluginWasmPath(spec.filename), wasmBytes: undefined };
}

/** Loads a `.wasm` source buffer or `WebAssembly.Module` from resolved bundle options. */
export async function loadWasmSource(spec: {
  readonly filename: string;
  readonly envPrefix: string;
  readonly options?: WasmBundleOptions;
  readonly installHint?: string;
}): Promise<BufferSource | WebAssembly.Module> {
  const resolved = resolveWasmBundle(spec);
  if (resolved.wasmBytes !== undefined) {
    return resolved.wasmBytes;
  }
  if (resolved.wasmPath === undefined || !existsSync(resolved.wasmPath)) {
    const hint =
      spec.installHint ??
      `Set ${spec.envPrefix}_DIR / ${spec.envPrefix}_PATH or populate ./wasm/${spec.filename}.`;
    throw new Error(
      `${spec.filename} not found (checked ${resolved.wasmPath ?? "unspecified"}). ${hint}`,
    );
  }
  const raw = await readFile(resolved.wasmPath);
  return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
}

/** Leak-safe UTF-8 linear-memory marshaler for Rust->WASM JSON-IR modules. */
export class WasmLinearMemoryBridge {
  readonly #exports: WasmAllocatorExports;
  readonly #label: string;

  constructor(exports: WasmAllocatorExports, label = "wasm") {
    this.#exports = exports;
    this.#label = label;
  }

  /** Copies UTF-8 input into WASM linear memory and always deallocates in `finally`. */
  withUtf8Input<R>(text: string, fn: (ptr: number, len: number) => R): R {
    const bytes = encoder.encode(text);
    const len = bytes.byteLength;
    const ptr = len > 0 ? this.#exports.alloc(len) : 0;
    if (len > 0 && ptr === 0) {
      throw new RangeError(`${this.#label}: alloc(${len}) returned null`);
    }
    if (len > 0) {
      new Uint8Array(this.#exports.memory.buffer, ptr, len).set(bytes);
    }
    try {
      return fn(ptr, len);
    } finally {
      if (len > 0) {
        this.#exports.dealloc(ptr, len);
      }
    }
  }

  /** Reads a `(outPtr << 32) | outLen` packed `bigint` result and frees it in `finally`. */
  readPackedU64(packed: bigint): string {
    const unsigned = BigInt.asUintN(64, packed);
    const outPtr = Number(unsigned >> 32n);
    const outLen = Number(unsigned & 0xffff_ffffn);
    return this.readPtrLen(outPtr, outLen);
  }

  /** Reads a `(ptr, len)` UTF-8 result with fatal decoding and frees it in `finally`. */
  readPtrLen(ptr: number, len: number): string {
    if (len === 0) {
      return "";
    }
    if (ptr === 0) {
      throw new RangeError(`${this.#label}: call returned null output buffer`);
    }
    try {
      return decoder.decode(new Uint8Array(this.#exports.memory.buffer, ptr, len));
    } finally {
      this.#exports.dealloc(ptr, len);
    }
  }
}
