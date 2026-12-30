# `@igouss/pi-roam-kit`

Domain-agnostic foundational TypeScript kit, extendable Biome fitness presets, CLI check scripts, test harnesses, and zero-input Nix overlay shared by first-party Pi Roam plugins.

## Design Rules

- Zero third-party runtime dependencies: every peer package (`@earendil-works/pi-roam`, `@earendil-works/elanor-react`, `react`) stays external.
- Explicit subpath exports with zero barrel files (`noBarrelFile: "error"`). See `package.json` (`exports`, `bin`) and `flake.nix` for the authoritative inventory.
- Compiled `dist/` outputs are committed and verified against fresh `tsc` builds in CI so consumer repos work with `npm ci --ignore-scripts`.
- Domain contracts, plugin messages, and domain-specific UI stay inside each plugin repository (`adr:shared-pi-roam-kit`, `adr:separate-repos-per-component`).
