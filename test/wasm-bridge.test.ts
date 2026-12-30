import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveWasmBundle, WasmLinearMemoryBridge } from "../src/server-wasm.ts";
import { withEnvSync } from "../src/testing.ts";

function makeFakeAllocator() {
  const memory = new WebAssembly.Memory({ initial: 1 });
  let cursor = 16;
  const freed: { readonly ptr: number; readonly len: number }[] = [];
  const alloc = (len: number): number => {
    const ptr = cursor;
    cursor += len;
    return ptr;
  };
  const dealloc = (ptr: number, len: number): void => {
    freed.push({ ptr, len });
  };
  return { memory, alloc, dealloc, freed };
}

describe("WASM bundle resolution and linear-memory bridge", () => {
  it("resolves bundle sources following option and env precedence", () => {
    withEnvSync({ TEST_WASM_DIR: "/env/dir", TEST_WASM_PATH: "/env/file.wasm" }, () => {
      assert.equal(
        resolveWasmBundle({ filename: "mod.wasm", envPrefix: "TEST_WASM" }).wasmPath,
        "/env/dir/mod.wasm",
      );
      assert.equal(
        resolveWasmBundle({
          filename: "mod.wasm",
          envPrefix: "TEST_WASM",
          options: { wasmPath: "/explicit/mod.wasm" },
        }).wasmPath,
        "/explicit/mod.wasm",
      );
      const bytes = new Uint8Array([0, 97, 115, 109]);
      const resolved = resolveWasmBundle({
        filename: "mod.wasm",
        envPrefix: "TEST_WASM",
        options: { wasmBytes: bytes },
      });
      assert.equal(resolved.wasmBytes, bytes);
      assert.equal(resolved.wasmPath, undefined);
    });
  });

  it("always deallocates input and output buffers on success and failure", () => {
    const fake = makeFakeAllocator();
    const bridge = new WasmLinearMemoryBridge(fake, "test-wasm");

    const packed = bridge.withUtf8Input("hello", (ptr, len) => {
      const readBack = new TextDecoder().decode(new Uint8Array(fake.memory.buffer, ptr, len));
      assert.equal(readBack, "hello");
      return (BigInt(ptr) << 32n) | BigInt(len);
    });
    assert.equal(fake.freed.length, 1);

    const decoded = bridge.readPackedU64(packed);
    assert.equal(decoded, "hello");
    assert.equal(fake.freed.length, 2);

    assert.throws(() => {
      bridge.withUtf8Input("boom", () => {
        throw new Error("kernel error");
      });
    }, /kernel error/);
    assert.equal(fake.freed.length, 3);
  });
});
