# D3 and Three.js visuals in OutDeck

OutDeck uses model-generated visual descriptions, not model-generated SVG source code. The processor validates the description and creates the vector scene. This keeps every LLM provider on the same safe contract and prevents malformed or executable markup from entering PPTX files.

## D3 diagrams

Use `d3_visual` when the slide contains a real relationship, process, radial ecosystem, or supplied data series:

| `visual_type` | Purpose | Required content |
| --- | --- | --- |
| `network` | Connected entities and dependencies | `nodes` and `links` |
| `flow` | Ordered or branched steps | `nodes`; links can be inferred in sequence |
| `radial` | A central idea with related components | `nodes`; links can be inferred around the center |
| `area` | A supplied time or category series | `categories` and matching `series[].values` |

Nodes and edges must come from the brief or supplied source material. The D3 renderer computes layout, paths, sizes, curves and color treatment. It draws into a vector SVG, which PowerPoint stores as one image object. Keep the slide headline, explanation, citations and key takeaway in separate text elements.

## Three.js scenes

Use `three_scene` only when depth clarifies the subject:

- `orbital_system` places real system components around a core.
- `layered_process` shows real phases or layers in sequence.

Each scene accepts two to eight named nodes. Use their labels in separate PowerPoint text when the audience needs to read them. Do not add objects just to fill the canvas. Use at most one Three.js scene per slide.

The processor uses Three.js `SVGRenderer` and emits a static vector image. This is reliable for sharp, restrained isometric or low-poly artwork in PPTX and PDF. SVGRenderer documents limitations around advanced shading, textures and shadows; photorealistic PBR art would require a WebGL or offline raster renderer instead.

## Example: process flow

```json
{
  "id": "d3-content-workflow",
  "type": "d3_visual",
  "visual_type": "flow",
  "title": "Fluxo de aprovação",
  "alt_text": "Briefing segue para organização, rascunho com IA e revisão humana",
  "nodes": [
    { "id": "brief", "label": "Briefing", "visual_weight": "secondary" },
    { "id": "draft", "label": "Rascunho com IA", "visual_weight": "focal" },
    { "id": "review", "label": "Revisão humana", "visual_weight": "secondary" }
  ],
  "links": [
    { "source": "brief", "target": "draft", "visual_weight": "regular" },
    { "source": "draft", "target": "review", "visual_weight": "regular" }
  ],
  "colors": ["542A35", "8D4352", "A96D58"],
  "frame": { "x": 0.1, "y": 0.25, "width": 0.8, "height": 0.55 },
  "style": { "z_index": 0, "opacity": 1 }
}
```

## Example: Three.js system scene

```json
{
  "id": "three-pilot-system",
  "type": "three_scene",
  "scene_type": "orbital_system",
  "title": "Componentes do piloto",
  "alt_text": "Revisão humana no centro, conectada a briefing, rascunho e aprovação",
  "nodes": [
    { "id": "brief", "label": "Briefing", "visual_weight": "secondary" },
    { "id": "draft", "label": "Rascunho IA", "visual_weight": "secondary" },
    { "id": "human", "label": "Revisão humana", "visual_weight": "focal" },
    { "id": "approval", "label": "Aprovação", "visual_weight": "supporting" }
  ],
  "colors": ["542A35", "8D4352", "A96D58"],
  "frame": { "x": 0.55, "y": 0.12, "width": 0.38, "height": 0.72 },
  "style": { "z_index": 0, "opacity": 1 }
}
```

The examples are schema demonstrations. `visual_weight` controls only hierarchy and cannot be used as a quantitative claim. Area chart values, unlike these stylistic weights, must be sourced from the briefing or supplied material.
