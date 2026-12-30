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
/**
 * Resolves a `.wasm` binary using precedence:
 * `options.wasmBytes` -> `options.wasmDir` -> `options.wasmPath` ->
 * `<envPrefix>_DIR` -> `<envPrefix>_PATH` -> `pluginFile("wasm/<filename>")`.
 */
export declare function resolveWasmBundle(spec: {
    readonly filename: string;
    readonly envPrefix: string;
    readonly options?: WasmBundleOptions;
}): ResolvedWasmBundle;
/** Loads a `.wasm` source buffer or `WebAssembly.Module` from resolved bundle options. */
export declare function loadWasmSource(spec: {
    readonly filename: string;
    readonly envPrefix: string;
    readonly options?: WasmBundleOptions;
    readonly installHint?: string;
}): Promise<BufferSource | WebAssembly.Module>;
/** Leak-safe UTF-8 linear-memory marshaler for Rust->WASM JSON-IR modules. */
export declare class WasmLinearMemoryBridge {
    #private;
    constructor(exports: WasmAllocatorExports, label?: string);
    /** Copies UTF-8 input into WASM linear memory and always deallocates in `finally`. */
    withUtf8Input<R>(text: string, fn: (ptr: number, len: number) => R): R;
    /** Reads a `(outPtr << 32) | outLen` packed `bigint` result and frees it in `finally`. */
    readPackedU64(packed: bigint): string;
    /** Reads a `(ptr, len)` UTF-8 result with fatal decoding and frees it in `finally`. */
    readPtrLen(ptr: number, len: number): string;
}
