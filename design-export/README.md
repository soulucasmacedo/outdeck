# Scene-first export worker

`outdeck-export` consumes the canonical `outdeck.design/1` document, validates it through `design-core`, and renders its resolved scene through `design-renderer`. No format is produced through PowerPoint or LibreOffice. The crate is native Rust; it does not start a browser or call an AI provider.

```sh
cargo build --release --manifest-path design-export/Cargo.toml
design-export/target/release/outdeck-export --output /server-owned/new-file.pdf < request.json
```

The request comes from stdin. Output consists of one JSON receipt on stdout, and artifact bytes in the new file supplied through `--output`. Existing files are never overwritten. The API must choose a path under its job directory; user-controlled paths are not part of the JSON request. Failed requests exit with code 1 and `{ "ok": false, "error": { "code", "message" } }`; no artifact is created until validation and conversion have completed.

```json
{
  "document": { "schema": "outdeck.design/1", "...": "canonical document" },
  "format": "pdf",
  "artboard_ids": ["artboard:1"],
  "scale": 2,
  "background": "transparent",
  "quality": 90,
  "assets": { "asset:photo": "BASE64_BYTES" }
}
```

`artboard_ids` is optional and defaults to all artboards; supplied order becomes page order. Raster and SVG formats require exactly one artboard. PNG, JPEG, WebP, SVG, PDF, PPTX and `.outdeck` JSON are supported. `jpg` aliases `jpeg`. Raster/SVG requests may supply `width` and `height` together; original aspect ratio is contained and centered. Dimensions are limited to 8192 per side and 64 million pixels, `scale` to 0.1–8, total decoded resources to 128 MiB. `background` optionally overrides the artboard with `#RRGGBB`, `#RRGGBBAA`, or `transparent`.

Resource IDs map to base64 bytes. The worker never resolves arbitrary HTTP URLs or filesystem paths. The host resolves image/font assets through its authorized storage and font catalog; the renderer supplies its bundled Manrope catalog. Fonts remain explicit, never loaded from the machine's system font directory.

Ordinary wrapped text with rectangular overflow clipping remains editable in PPTX.
The adapter writes DrawingML `vertOverflow` and `horzOverflow` explicitly, following
[Microsoft's body property documentation](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.drawing.bodyproperties.verticaloverflow?view=openxml-3.0.1).

Every successful receipt contains MIME type, extension, byte length, SHA-256, document ID/version, selected artboard IDs, fidelity and detailed warnings. The API can associate this with the exact saved document version. Fidelity is not a claim of visual verification.

- **PNG** keeps straight RGBA transparency; **JPEG** composites transparency over white and reports this; `quality` applies only to JPEG. **WebP** currently uses lossless encoding and reports this.
- **SVG** preserves scene vectors; font portability is handled by converting text to vector paths using the renderer font catalog. Raster photos remain embedded image data.
- **PDF** is multipage, one physical page per independent artboard at 96 logical px/in. Paths remain vector and supported text is embedded/selectable. SVG filter regions are rasterized with a warning. `scale` controls the resolution of those regions, not page size.
- **PPTX** writes genuine OOXML shapes, text runs and photos. Any complex layer triggers rasterization of the background and all roots through that layer. This conservative prefix includes the real backdrop, preserving blending semantics; later ordinary text/shapes stay editable. The receipt names the affected prefix. Editable fonts are referenced by family and must be installed in the presentation viewer; font embedding is not implemented.
- PowerPoint has one slide size per file. The target defaults to the first selected artboard. Mixed artboards are contained/centered with explicit warnings. `slide_size: {"width":1280,"height":720}` sets an optional PPTX target; dimensions must be 96–5376 px. Native geometry/text scales proportionally.
- **`.outdeck`** saves the complete canonical JSON, including asset registry/provenance/history version. It is not a bundled offline asset archive; asset bytes are supplied separately by the host. Artboard/background/dimension filters are rejected for this format.

Blend If uses the shared CPU compositor. SVG/PDF targets bake its complete artboard with a fidelity warning because conditional backdrop thresholds have no faithful SVG representation. PPTX bakes the backdrop-safe prefix and retains supported upper text. Features the shared renderer cannot reproduce (including unconverted legacy content) are rejected explicitly. The worker never silently drops unsupported nodes/effects, even when a target format could otherwise encode part of the document.

## Offline verification

`cargo test --manifest-path design-export/Cargo.toml` exercises actual image decoding/pixels, SVG XML/path structure, PDF pages/vector/text objects, PPTX ZIP relationships/native text plus backdrop-safe effect fallback, native-document round trips, limits and unsupported-feature rejection. No AI/network requests are used by tests.

## HTTP host integration

The API registers `designExportRoutes` under `/api/v1`. `POST /designs/:id/export` accepts the format/options above plus optional `source_version`; it loads the saved canonical document rather than accepting document/resource bytes from the browser. A stale requested version returns 409. Feature flag `DESIGN_STUDIO_ENABLED=1` and the normal authenticated workspace access are required.

The response is an attachment. `X-Outdeck-Source-Version` identifies the saved revision; `X-Outdeck-Export-Receipt` is a base64url JSON receipt with verified SHA-256/byte length and bounded fidelity-warning previews. It reports `warning_count`, `artboard_count` and `report_truncated` when the full native report would exceed ordinary proxy header limits. CORS hosts must expose these two headers and `Content-Disposition` to the frontend.

The API allows one active export per user and two globally, caps artifacts at 128 MiB, uses a server-created temporary directory, verifies the output receipt/bytes, and removes temporary files before sending the artifact. It does not create a public download URL. The export process has a 90-second limit.

`DESIGN_EXPORT_BIN` selects the installed native binary. `DESIGN_FONT_CATALOG_ROOT` selects the trusted application font directory; packaged deployments copy the bundled `ops/reference-v4/processor/assets/fonts` there. The resource resolver accepts only known `catalog/*.ttf` names and application-managed image URIs (`/api/v1/media/assets/<uuid>` or migrated `assets/<uuid>.<png|jpg|webp>`). It rejects external URLs, arbitrary paths and symlink escapes. It follows the existing authenticated internal workspace's shared media-read policy.

`node api/scripts/test-design-exports.cjs` (after the API build) checks HTTP source-version/integrity boundaries, temporary cleanup, concurrency limits, bounded headers and resource whitelists with local fixtures. Native format fidelity remains covered by the Rust tests above.
