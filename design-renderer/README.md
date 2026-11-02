# OutDeck design renderer

The canonical `outdeck.design/1` scene is independent of PowerPoint. This crate renders the resolved scene supplied by `design-core`; it never calls an AI provider or fetches URLs.

This first renderer is deliberately hybrid: owned Rust scene traversal and layer semantics; resvg/rustybuzz for vector/text/image rasterization; an owned wgpu/WGSL compositor for top-level layer opacity, eight blend modes and source/backdrop Blend If. Nested isolated groups, clipping and blur/shadow raster stages currently run on the CPU. The zoomed-out overview adaptively precomposes clipped artboards at their displayed size and culls offscreen clipped artboards to keep memory bounded. It does **not** claim GPU vector tessellation, Illustrator feature parity or a completed tile cache. These can replace primitive raster stages behind the same interface.

The deterministic CPU compositor uses the same straight sRGB blend equations. It supports headless export and browser fallback. Native exporters should depend on this crate with `default-features = false`; they need no GPU driver. Both backends enforce output/layer memory budgets and reject unsupported legacy nodes explicitly.

Build the browser engine with Rust's `wasm32-unknown-unknown` target and `wasm-bindgen-cli 0.2.116` installed:

```sh
node design-renderer/build.mjs
cargo test --locked --manifest-path design-renderer/Cargo.toml --no-default-features
# Requires an actual adapter; validates WGSL against CPU output:
cargo test --locked --manifest-path design-renderer/Cargo.toml wgsl_blends_match_cpu_pixels -- --ignored
```

`DESIGN_RUST_TOOLCHAIN` optionally selects a rustup toolchain. `WASM_BINDGEN_BIN` optionally selects the CLI executable. Generated WASM/glue go to `pptx-studio/apps/web/public/design/` and are not committed.

`web/renderer.ts` exposes `createDesignRenderer(canvas)`, `setDocument(document, resources)`, `render(camera)`, `hitTest(worldX,worldY)` and `destroy()`. Coordinates are CSS logical pixels, camera x/y is the world origin at the viewport top-left, and DPR only affects output density. Resource values are base64 byte strings keyed by canonical asset id; credentials and remote URLs stay outside WASM. Manrope and its OFL license are bundled for deterministic default typography. Hit testing uses transformed bounds followed by the same one-pixel raster geometry, including paths.

`image.crop` is the source region in **normalized image fractions**, unlike the node's logical-pixel frame: `{x:0,y:0,w:1,h:1}` selects the complete source; `{x:0.5,y:0,w:0.5,h:1}` selects its right half. Raster intrinsic dimensions are decoded directly from supplied PNG/JPEG/WebP bytes (SVG uses its parsed viewport), so uploads and Pexels images work without width/height metadata. The same crop implementation powers editor rendering and exports.

Limitations: color is sRGB (no CMYK/ICC print workflow), text wrapping measures glyph advances before shaping each rendered run, and huge scenes require zooming into fewer artboards until tiling/culling work lands. SVG consumers may differ in their support for blend/filter semantics; the export layer reports or rasterizes such cases.
