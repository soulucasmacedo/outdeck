# Native design document

`outdeck.design/1` is the source document. Units are logical pixels at 96 dpi.
Artboards have independent sizes and world positions; node frames are relative
to their parent or artboard. IDs and asset/font/dataset references are stable.

Rust owns validation, atomic operations, capability checks, version conflicts,
inverse operations and scene resolution. `packages/design-model` supplies the
TypeScript contract, conservative deck migration and transport adapters. It does
not contain a second reducer. Native CLI and WASM call the same dispatch.

```sh
cargo test --locked --manifest-path design-core/Cargo.toml
cargo build --locked --release --manifest-path design-core/Cargo.toml
cargo build --locked --release --target wasm32-unknown-unknown --manifest-path design-core/Cargo.toml
cd packages/design-model && npm ci && npm test
```

The `design-core` binary reads one JSON request from stdin and writes one JSON
response to stdout. It does not read files or call providers. Actions: `create`,
`validate`, `resolve`, `capabilities`, `apply`, `chart`. The chart factory returns
ordinary editable primitives with a dataset binding and an explicit visible
label for synthetic data. The controller must establish consent before calling it.

Transactions validate a clone and commit only a complete valid result. No-op
receipts preserve version. `receipt.undo` must be applied by an authorized
controller with the `system` actor so original protection flags are restored.
Agents cannot change locks or manual content without explicit scoped node IDs;
those IDs and the actor must never be accepted from a public/model request.

Migration preserves original source and unsupported elements as `legacy` nodes
with warnings. Lossless storage does not imply visual equivalence: a renderer
must reject or explicitly disclose content it cannot render.
