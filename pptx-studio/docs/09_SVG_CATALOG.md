# SVG catalog

OutDeck combines two MIT-licensed sources: the pinned `@phosphor-icons/core` 2.1.1 catalog (1,512 semantic icons, categories, tags, six visual weights) and 54 Flowbite 3D illustration scenes (107 light/dark SVG files). The Flowbite SVGs are checked into the processor assets directory with the upstream license. Their author attribution is added to speaker notes whenever one appears on a slide.

## Search contract

The internal API exposes `GET /internal/design/svg/search?q=<concept>&limit=6&variant=duotone`. It returns catalog rows with this shape:

| Field | Meaning |
| --- | --- |
| `id` | Stable asset identifier such as `phosphor:brain` or `flowbite:group-brainstorming` |
| `name` | Human readable icon name |
| `library` | Asset family (`phosphor` or `flowbite`) |
| `svg_path` | Relative source path for the requested variant |
| `summary` | Short concept description, enriched from category and tag metadata |
| `categories` | Phosphor's semantic categories |
| `tags` | Phosphor's search terms and synonyms |
| `variants` | Phosphor weights (`thin`, `light`, `regular`, `bold`, `fill`, `duotone`) or available Flowbite light/dark scenes |
| `license` | `MIT` |
| `source` | Upstream library name for provenance and attribution |

Portuguese and English terms are expanded before ranking so queries can use the language of a slide brief. Search results combine crisp semantic icons and full 3D scenes. The visual compositor must copy a candidate `id` into an `svg_asset` element. It cannot submit arbitrary SVG markup or path commands.

## Rendering

The processor validates each ID against the same catalog, resolves its bundled or package SVG, and embeds the vector in the PPTX. The model chooses the semantic asset and placement. OutDeck applies primary and secondary theme colors to Phosphor icons, and preserves Flowbite scene artwork and colors. Freehand path elements and arbitrary polygon shapes are rejected; basic panels, image masks, and dividers remain available as purposeful shapes.

Each embedded SVG also receives a high-resolution PNG fallback rendered with `rsvg-convert` so LibreOffice can produce correct PDFs and thumbnails. PowerPoint keeps the original SVG vector. The processor image must include `librsvg2-bin` for this conversion; SVG self-closing tags are preserved when Phosphor colors are applied.
