# Architecture — `igouss/pi-roam-kit`

Tier-0 shared infrastructure kit for first-party Pi Roam plugins. Contains zero domain contracts, zero plugin-specific message catalogs, and zero third-party runtime dependencies.

## Boundary Rules

- `src/contract.ts` and `src/form.ts` stay pure and environment-neutral (no Node imports, no `/v1/server`, `/v1/worker`, or `/v1/web` imports).
- `src/relayed.ts` and `src/worker-machine-env.ts` stay worker-safe (zero runtime imports from `@earendil-works/pi-roam/v1/server*` and zero UI imports).
- `src/web.tsx` stays browser-safe (zero Node, server, or worker imports; composes strictly on Elanor and Pi Roam native primitives with zero custom CSS and zero iframes).
- `src/server-*.ts` encapsulate server-only config, vault secrets, HTTP fetching, ticketed local Unix relays, async queues, and Rust->WASM linear-memory loading.
- `src/testing-page.ts` (`./testing/page`) stays browser-safe with zero Node or server imports so in-page `*.test.tsx` bundles never pull Node built-ins.
- `src/testing.ts` and `bin/*.mjs` remain dev/test-only helpers using dereferenced transitive dependency copies so Chord's `realpath` containment checks pass cleanly.

## Referenced Architecture Decision Records

- `adr:shared-pi-roam-kit` _(Proposed, `igouss/pi-roam-workspace`)_ — Domain-agnostic base kit for Pi Roam plugins
- `adr:separate-repos-per-component` _(Accepted, `igouss/pi-roam-workspace`)_ — Independent repos per component with zero cross-plugin domain contracts
- `adr:builtin-pi-roam-shell`, `adr:pi-roam-things-and-vault-storage` _(Accepted, `igouss/pi-roam-workspace`)_
- `adr:polyglot-services-and-thin-ts-adapters` _(Proposed, `igouss/pi-roam-workspace`)_
