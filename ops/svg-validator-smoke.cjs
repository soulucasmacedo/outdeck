'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, 'presentation-spec-validator.js.txt'), 'utf8');
const runValidator = new Function('$input', '$items', '$', source);
const candidates = [
  { id: 'phosphor:brain', variants: ['duotone'], default_variant: 'duotone' },
  { id: 'phosphor:users', variants: ['duotone'], default_variant: 'duotone' },
  { id: 'phosphor:check', variants: ['duotone'], default_variant: 'duotone' },
  { id: 'flowbite:group-brainstorming', variants: ['light', 'dark'], default_variant: 'light' },
  { id: 'flowbite:meeting', variants: ['light', 'dark'], default_variant: 'light' },
];
const svg = (assetId, x) => ({
  id: assetId,
  type: 'svg_asset',
  asset_id: assetId,
  variant: assetId.startsWith('flowbite:') ? 'light' : 'duotone',
  frame: { x, y: 0.2, width: 0.2, height: 0.2 },
});
const text = {
  id: 'headline',
  type: 'text',
  text: 'Slide de validação',
  frame: { x: 0.1, y: 0.1, width: 0.8, height: 0.2 },
};
const spec = {
  presentation_title: 'Smoke SVG validator',
  slides: [
    {
      title: 'Slide com excesso',
      layout_type: 'freeform',
      elements: [text, svg('phosphor:brain', 0.1), svg('phosphor:users', 0.3), svg('flowbite:group-brainstorming', 0.5), svg('flowbite:meeting', 0.7)],
    },
    {
      title: 'Slide seguinte preservado',
      layout_type: 'freeform',
      elements: [text, svg('phosphor:check', 0.3)],
    },
  ],
};
const input = { first: () => ({ json: { output: spec } }) };
const items = (name) => {
  if (name === 'Juntar SVGs') return [{ json: { svg_candidates: candidates } }];
  if (name === 'Juntar Pexels e roteiro') return [{ json: { pexels_candidates: [] } }];
  throw new Error(`Unexpected node lookup: ${name}`);
};
const normalizarBriefing = () => ({ item: { json: { slide_count: 2 } } });
const result = runValidator(input, items, normalizarBriefing);
const { slides, normalization } = result[0].json;
const slideOneSvg = slides[0].elements.filter((element) => element.type === 'svg_asset');
const slideTwoSvg = slides[1].elements.filter((element) => element.type === 'svg_asset');

assert.equal(slideOneSvg.length, 2, 'caps first slide at two SVGs');
assert.deepEqual(slideOneSvg.map((element) => element.asset_id).sort(), ['flowbite:group-brainstorming', 'phosphor:brain']);
assert.equal(slideTwoSvg.length, 1, 'keeps the next slide SVG after pruning');
assert.equal(slideTwoSvg[0].asset_id, 'phosphor:check');
assert.equal(normalization.removed_excess_svg_assets, 2);

console.log(JSON.stringify({ result: 'passed', keptFirstSlide: slideOneSvg.map((element) => element.asset_id), keptSecondSlide: slideTwoSvg.map((element) => element.asset_id), removed: normalization.removed_excess_svg_assets }));
