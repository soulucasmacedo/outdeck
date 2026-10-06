# OutDeck visual contract v3

This document defines one model-independent contract for copy, art direction, image references, and editable slide composition. It replaces the old expectation that an LLM must choose one of seven fixed layouts. A model provider can change without changing the design format.

## What changed in the code

- The processor accepts `layout_type: "freeform"` and a `elements` list, while retaining the old seven layouts for earlier jobs.
- Scene coordinates are normalized fractions of the slide (`0` to `1`). Elements render in `style.z_index` order.
- Each slide can contain native text, PowerPoint shapes, and cropped images as independent editable objects. Shapes, text, and images support transparency, rotation, and shadows. Rounded image corners are written as rounded picture geometry in the PPTX; cards and common geometric forms use PowerPoint shapes.
- Data visuals can be native editable bar, line, and doughnut charts. The schema checks that each series has one value per category and rejects negative doughnut values.
- D3 produces original data-driven SVG diagrams (network, flow, radial and area) from a bounded semantic schema. The model chooses visual intent and supplies only the facts; the processor owns geometry and SVG markup.
- Three.js produces a bounded set of vector scene compositions for orbital systems and layered processes. The server renders static SVG with Three.js SVGRenderer; it does not execute model-supplied scripts or put a live WebGL runtime inside PowerPoint.
- Uploaded and imported images are stored in the shared Docker volume under `assets/`; generation requests carry asset references rather than base64 image data.
- The generation API adds this contract to both `payload.prompt` and `payload.designContract`. The existing LLM connection is left to the owner; the contract has no model or provider dependency.
- The v3 art direction asks for a deck-wide visual thesis, concrete photographic intent, asymmetrical crops, intentional image and type overlap, distinct slide rhythm, and a final check for irrelevant clipart. It uses D3 for real relationships/data and Three.js only when spatial depth helps explain a real ecosystem or process.
- The new Studio direction field is free text. The fixed Editorial/Expressiva/Noturna selector is removed. The brand palette remains available as four color tokens and does not dictate the slide compositions.

## Model instruction

The API includes `DESIGN_CONTRACT_PROMPT` in `api/src/services/design-contract.ts`. This is the instruction that every planner and slide composer should receive, regardless of provider. It directs the model to:

1. Build a persuasive sequence of claims from the brief, with concise on-slide copy and detail in speaker notes.
2. Choose a visual metaphor and composition for each slide based on its narrative role.
3. Return `presentation_title` and `slides`; use `layout_type: "freeform"` and `elements` for each new slide.
4. Keep source assets intact and reference only `storage_key` values supplied by OutDeck or imported through the media API.
5. Avoid repeated page structures, unsupported claims, invented sources, and text-only slides when an image or visual explanation improves the message.

## Render request shape

```json
{
  "job_id": "00000000-0000-4000-8000-000000000000",
  "presentation_title": "A tese da apresentação",
  "theme_config": {
    "primary_color": "3A2726",
    "secondary_color": "7A3444",
    "accent_color": "C49A78",
    "background_color": "F4EDE2"
  },
  "slides": [
    {
      "slide_index": 0,
      "layout_type": "freeform",
      "title": "A cidade muda quando a água volta",
      "background_color": "3A2726",
      "speaker_notes": "Explique a evidência e a transição para o próximo capítulo.",
      "elements": [
        {
          "id": "photo",
          "type": "image",
          "frame": { "x": 0.48, "y": 0.06, "width": 0.48, "height": 0.88 },
          "style": { "z_index": 0, "rotation": 0, "opacity": 1, "shadow": { "color": "140E0D", "blur": 12, "offset": 4, "angle": 45, "opacity": 0.32 } },
          "asset_source": "pexels",
          "storage_key": "assets/00000000-0000-4000-8000-000000000001.jpg",
          "fit": "cover",
          "corner_radius": 0.05,
          "alt_text": "Vegetação ao redor de um curso d'água",
          "photographer": "Nome do fotógrafo",
          "photographer_url": "https://www.pexels.com/@photographer",
          "source_url": "https://www.pexels.com/photo/example/"
        },
        {
          "id": "headline",
          "type": "text",
          "frame": { "x": 0.07, "y": 0.2, "width": 0.53, "height": 0.34 },
          "style": { "z_index": 2, "rotation": 0, "opacity": 1 },
          "text": "A cidade muda\nquando a água volta",
          "font_face": "Aptos Display",
          "font_size": 36,
          "color": "F4EDE2",
          "bold": true,
          "italic": false,
          "align": "left",
          "valign": "middle",
          "margin": 0
        },
        {
          "id": "accent",
          "type": "shape",
          "frame": { "x": 0.07, "y": 0.62, "width": 0.16, "height": 0.02 },
          "style": { "z_index": 1, "rotation": 0, "opacity": 1 },
          "shape": "rect",
          "fill_color": "C49A78",
          "fill_transparency": 0,
          "stroke_width": 0
        }
      ]
    }
  ]
}
```

Fractions are converted to the selected 16:9 or 4:3 canvas. Keep each element inside the slide. The actual processor schema at `apps/processor/src/schemas/render.schema.ts` is authoritative and validates sizes, colors, shapes, image paths, and URLs.

## Image flow

The Studio uses the authenticated OutDeck API:

- `GET /api/v1/media/pexels/search?q=...&orientation=landscape&per_page=12` searches the Pexels catalog. Optional `color` values can guide the search.
- `POST /api/v1/media/pexels/import` with `{"photoId": 123}` imports a chosen result to shared storage and returns its `storage_key`, alt text, photographer, and source links.
- `POST /api/v1/media/uploads` accepts raw binary with `Content-Type: application/octet-stream`; only PNG, JPEG, and WebP files up to 12 MB are accepted.
- `GET /api/v1/media/assets/{asset_id}` returns an authenticated image stream for a multimodal model node. A text-only model can use the asset label and alt text without claiming it inspected the pixels.

The Pexels key belongs in `PEXELS_API_KEY` on the API container. It is never sent to the browser. Set it in the API's protected environment file and recreate the API container so Docker injects it. The gallery links to Pexels and photographers; Pexels image credits are also recorded in the relevant slide's speaker notes.

Cloudinary texture patterns are listed from `CLOUDINARY_TEXTURE_FOLDER` in dynamic-folder mode by `GET /api/v1/media/cloudinary/textures`. The authenticated API imports selected patterns into shared storage through the internal media workflow; the processor receives only a local `storage_key`. Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, and `CLOUDINARY_TEXTURE_FOLDER` in the API container's protected environment file. The API Secret stays on the server and is never sent to n8n prompts, the browser, or the processor. The account must use dynamic folders for this folder listing route.

## Art direction and image licensing

Treat the deck as an editorial publication or campaign. Each slide needs a visual focus tied to its argument. Search Pexels with a concrete subject, action, setting, lighting, angle and reserved text area. Use up to six distinct photos across a deck; do not reuse a photo to fill slides. Prefer a meaningful photo or a user-supplied asset over an unrelated vector scene. Use a Flowbite illustration only when its scene directly represents the slide's message.

unDraw is not an OutDeck catalog source. Its current license permits using individual illustrations in creative projects but prohibits compiling the assets into packs and automated or in-app search, embedding or downloading without permission. Users can supply assets they have selected for a specific deck; OutDeck must not scrape or bundle the unDraw library. See https://undraw.co/license. Open Peeps is a possible bundled CC0 source for a deliberately hand-drawn illustration style, but it will not serve as the default editorial art direction; see https://www.openpeeps.com/.

Chart.js draws to HTML canvas. Embedding those charts in a PPTX would turn them into raster images. OutDeck therefore keeps PowerPoint-native charts as the export default so the audience can edit the data, and the visual language around charts should come from the slide's art direction. Chart.js can be evaluated for an interactive Studio preview or an explicit image-rendering mode.

## D3 and Three.js visuals

The processor pins D3 7.9.0 and Three.js 0.186.1. The slide contract does not accept arbitrary JavaScript or arbitrary SVG from an LLM. It accepts a bounded object specification, checks its relationships and data, and renders it on the server.

`d3_visual` supports `network`, `flow`, `radial` and `area`. Network links must refer to supplied node IDs. Area charts require supplied categories and one value per category. The server generates vector paths with D3's force, scale, link and shape tools. D3 marks and their labels are placed in a single SVG image object; a slide title, explanation and source can remain separate native PowerPoint text.

`three_scene` supports `orbital_system` and `layered_process`, with two to eight semantically named nodes. Three.js SVGRenderer projects the 3D geometry into a static vector SVG. This keeps output crisp and compatible with PPTX/PDF, but SVGRenderer does not provide advanced shading, textures or shadows. It is suited to designed low-poly/isometric vector scenes, not a photorealistic PBR render or an interactive 3D model. A cinematic WebGL/PBR output would require a separate raster renderer and a larger server runtime.

Native PowerPoint charts remain the preferred output when a recipient must edit data. A D3/Three visual is a vector illustration stored as one slide image object, not an editable PowerPoint chart or a collection of independent 3D objects. Keep its purpose factual and the source values in the slide notes when relevant.

## n8n integration still required

The API now passes the versioned contract in `payload.prompt` and `payload.designContract`, and accepts the new `visualDirection` and `assets` fields. The n8n visual-composition step must pass the contract to the currently selected model, accept `layout_type: "freeform"`, preserve each `elements` array, and send the resulting object unchanged to the processor's `POST /api/v1/render` endpoint. Remove any fixed seven-layout enum from that step's prompt or parser. Keep the model node and credentials already selected in n8n.

When automatic Pexels selection is enabled in n8n, call the search endpoint with the OutDeck bearer token, derive several concrete queries from the planned narrative, and import only the images chosen by the model. Add the returned references to the matching image elements. No API key should be placed in workflow prompts or model output.

When Cloudinary textures are enabled, fetch candidates from `/internal/media/cloudinary/textures` and pass only asset ID, name, description, dimensions, and tags to the model. Accept `texture` elements referencing one of those candidate IDs, import the selected patterns through the internal media batch endpoint, and replace IDs with their returned `storage_key` before sending slides to the processor. Keep textures as separate slide elements with low opacity and a deliberate z-index.

The running n8n workflow export was not present in this repository, so its existing provider/model configuration is not rewritten by this code change. The contract is ready for that node-level update.

## Notabstract extraction and merge path

The OutDeck scene graph adapts the useful parts of Notabstract's editor model: independent layers, z-order, position, crop mode, rotation, opacity, rounded image treatment, shadows, and composable shapes. Notabstract also has richer blend modes, image blend-if, gradients, pattern fills, filters, and clip paths; those remain candidate capabilities for a later renderer integration. They are not part of the current PPTX schema. Its deterministic preset-based layout generator and its whole-canvas raster renderer are not used for PPTX composition. The existing Konva editor can later be connected by converting its page/elements into this versioned scene document; OutDeck does not need to merge both applications before the same document can drive generation and editing.
