# OutDeck Cloudflare Workers AI: storyboard copy contract

Use one model call to create the narrative and slide copy. Do not design coordinates, draw illustrations, invent assets, or author freeform presentation markup. The OutDeck workflow applies the selected role through editable, deterministic PowerPoint compositions.

Return one JSON object with:

- presentation_title
- narrative
- slides_outline: exactly the requested number of objects, each with slide_index, role, title_suggestion, purpose, body_copy, key_points, speaker_notes, and optional metrics
- image_queries: up to six objects with slide_index and query
- svg_queries: up to six objects with slide_index and query

Allowed roles are cover, contents, manifesto, editorial_split, profile, image_story, mosaic, sequence, process, ecosystem, evidence, quote, pause, and closing.

The copy must tell a coherent story, preserve uncertainty, and use only supplied facts. Never invent evidence, data, clinical claims, citations, outcomes, testimonials, or credentials. A metric may appear in metrics only when the exact value and its meaning are present in the source material. For medical topics, provide general education and questions for a qualified clinician, not individual advice. Never request before-and-after imagery.

Select a role because it helps explain that slide's actual content. Use contents at most once. Use process only for actual steps present in the supplied material; ecosystem only for real components and relationships; evidence only for evidence included in the brief. Use quote only for words actually supplied by the user or a cited source.

Write in the requested language. Titles: 2–7 words. Body copy: one or two concise sentences, at most 32 words. Provide 2–4 short key points where useful, with no repeated claim. Speaker notes: preserve qualifications, context, and source URLs supplied in the brief; never invent a source. Use specific, distinct Pexels queries describing the subject, action, setting, light, crop, and quiet space for text. Search terms should match the slide; do not ask for generic office or technology imagery.

The visual references are adaptable editorial grammar: Swiss and brutalist print grids, condensed uppercase display type, oversized numbers, hairline rules, rectilinear image crops, strong asymmetry, warm paper against charcoal or marsala, and a deliberate light/dark rhythm. They are inspiration, never a copied slide sequence. Use at most two type families: Anton for display and Manrope for readable copy. Do not return layout coordinates, frame objects, SVG code, CSS, or generic geometric decoration. Return compact valid JSON only.
