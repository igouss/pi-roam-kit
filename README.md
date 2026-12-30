# `@igouss/pi-roam-kit`

Domain-agnostic foundational TypeScript kit, extendable Biome fitness presets, CLI check scripts, and test harnesses shared by first-party Pi Roam plugins.

## Design Rules

- Zero third-party runtime dependencies: every peer package (`@earendil-works/pi-roam`, `@earendil-works/elanor-react`, `react`) stays external.
- Explicit subpath exports with zero barrel files (`noBarrelFile: "error"`).
- Compiled `dist/` outputs are committed and verified against fresh `tsc` builds in CI so consumer repos work with `npm ci --ignore-scripts`.
- Domain contracts, plugin messages, and domain-specific UI stay inside each plugin repository (`adr:shared-pi-roam-kit`, `adr:separate-repos-per-component`).

## Subpath Exports

| Subpath                           | Purpose                                                                                                                                                                    |
| :-------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `./contract`                      | Pure schemas (`SecretUpdate`, `VaultTokenRef`, `RelayTarget`, `ChannelHolder`), `problemOf`, `redactSecret`, `hostnameOf`, `omitUndefined` |
| `./form`                          | Pure form helpers (`secretUpdateOf`, `formatEpoch`, `splitTokens`, `splitLines`, `parseIntRange`)                                                                          |
| `./relayed`                       | Worker- and server-safe Unix-socket `pi-env` relay client transport (`relayed`)                                                                                            |
| `./server/async`                  | `SerialQueue` and `KeyedQueue` FIFO async serialization primitives                                                                                                         |
| `./server/config`                 | Vault secret helpers, `*_FILE` env fallback, `requireOwner`, `createPolicyValue`, hardened URL normalization                                                               |
| `./server/http`                   | `combineAbortTimeout`, `openSchema`, `HttpClientError`, `readBoundedText`, `readBoundedJson`, `fetchBoundedJson`                                                           |
| `./server/machine-relay`          | `LocalRelay`, `worksOnMachineKind`, `serveMachineTargets`, `createTicketedChannelHub`, `createRelayedMachineConnector`                                                     |
| `./server/wasm`                   | `resolveWasmBundle`, `loadWasmSource`, `WasmLinearMemoryBridge`                                                                                                            |
| `./worker/machine-env`            | `RelayedMachineConnections` and `contributeRelayedMachineEnvs`                                                                                                             |
| `./web`                           | `useIsOwner`, `useSettingsDraft`, `useSafeAction`, `SwitchRow`, `VaultSecretField`, `ProblemBanner`, `SectionTable`, `CopyableValueRow`                                    |
| `./testing`                       | `stagePlugin`, `runPageTests`, `withEnv`, `withEnvSync`, `withTestScope`, `waitFor`, `makeTestHttpRequest`, `createPageHeadScriptsFacet`, `assertNoPageErrors`             |
| `./biome/{base,ui,headless}.json` | Extendable Biome architecture-fitness presets                                                                                                                              |

## CLI Binaries

- `pi-plugin-typecheck` — Runs `tsc --noEmit -p .` and verifies at least one local project file was checked.
- `pi-plugin-check` — Runs `pi-roam plugin check . --json` and exits non-zero on any finding.
- `pi-plugin-test-pages [--prefix <name>] [--wasm-env <VAR>]` — Stages the plugin and runs `test/*.test.tsx` page tests via Pi Roam's register hook.
