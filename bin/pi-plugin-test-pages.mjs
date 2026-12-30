#!/usr/bin/env node
import { resolve } from "node:path";
import { runPageTests } from "../dist/testing.js";

function parseArgs(argv) {
  let prefix;
  let wasmEnv;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--prefix" && argv[i + 1] !== undefined) {
      prefix = argv[i + 1];
      i += 1;
    } else if (arg === "--wasm-env" && argv[i + 1] !== undefined) {
      wasmEnv = argv[i + 1];
      i += 1;
    }
  }
  return { prefix, wasmEnv };
}

async function main() {
  const root = resolve(process.cwd());
  const { prefix, wasmEnv } = parseArgs(process.argv.slice(2));
  const env = {};
  if (wasmEnv !== undefined && !(process.env[`${wasmEnv}_DIR`] || process.env[`${wasmEnv}_PATH`])) {
    env[`${wasmEnv}_DIR`] = resolve(root, "wasm");
  }
  const exitCode = await runPageTests({
    root,
    ...(prefix === undefined ? {} : { prefix }),
    ...(Object.keys(env).length === 0 ? {} : { env }),
  });
  process.exitCode = exitCode;
}

main().catch((error) => {
  process.stderr.write(
    `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  process.exitCode = 1;
});
