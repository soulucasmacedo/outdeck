'use strict';

process.env.DATA_ROOT = process.env.DATA_ROOT || '/data';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('/app/node_modules/jszip');
const { RenderRequestSchema } = require('/app/dist/schemas/render.schema.js');
const { renderService } = require('/app/dist/services/render.service.js');

async function main() {
  const phosphorPackagePath = '/app/node_modules/@phosphor-icons/core';
  const { icons } = require(phosphorPackagePath);
  const phosphorVariants = ['thin', 'light', 'regular', 'bold', 'fill', 'duotone'];
  const phosphorRoot = path.resolve(path.dirname(require.resolve(phosphorPackagePath)), '..');
  let phosphorAssetsChecked = 0;
  for (const icon of icons) for (const variant of phosphorVariants) {
    const filename = variant === 'regular' ? `${icon.name}.svg` : `${icon.name}-${variant}.svg`;
    const file = path.join(phosphorRoot, 'assets', variant, filename);
    if (!fs.existsSync(file)) throw new Error(`Missing bundled Phosphor asset: ${icon.name}/${variant}`);
    phosphorAssetsChecked++;
  }
  const flowbiteRoot = '/app/assets/flowbite/3d';
  const flowbiteCounts = {
    light: fs.readdirSync(path.join(flowbiteRoot, 'light')).filter((name) => name.endsWith('.svg')).length,
    dark: fs.readdirSync(path.join(flowbiteRoot, 'dark')).filter((name) => name.endsWith('.svg')).length,
  };
  if (flowbiteCounts.light !== 54 || flowbiteCounts.dark !== 53) throw new Error(`Unexpected bundled Flowbite inventory: ${JSON.stringify(flowbiteCounts)}`);
  if (!fs.existsSync('/app/assets/flowbite/LICENSE')) throw new Error('Bundled Flowbite license is missing');

  const jobId = crypto.randomUUID();
  const request = RenderRequestSchema.parse({
    job_id: jobId,
    presentation_title: 'OutDeck SVG renderer preflight',
    theme_config: {
      primary_color: '542A35',
      secondary_color: '8D4352',
      accent_color: 'A96D58',
      background_color: 'EFE3D4',
      aspect_ratio: '16:9',
    },
    slides: [{
      slide_index: 0,
      layout_type: 'freeform',
      title: 'Catalog artwork preflight',
      background_color: 'EFE3D4',
      elements: [
        {
          id: 'phosphor-brain',
          type: 'svg_asset',
          asset_id: 'phosphor:brain',
          variant: 'duotone',
          alt_text: 'Brain icon',
          frame: { x: 0.08, y: 0.2, width: 0.18, height: 0.26 },
          style: { z_index: 2, opacity: 1 },
        },
        {
          id: 'phosphor-brain-regular',
          type: 'svg_asset',
          asset_id: 'phosphor:brain',
          variant: 'regular',
          color: '542A35',
          alt_text: 'Brain icon in regular weight',
          frame: { x: 0.29, y: 0.2, width: 0.18, height: 0.26 },
          style: { z_index: 2, opacity: 1 },
        },
        {
          id: 'flowbite-brainstorm',
          type: 'svg_asset',
          asset_id: 'flowbite:group-brainstorming',
          variant: 'light',
          alt_text: 'Team brainstorming illustration',
          frame: { x: 0.51, y: 0.12, width: 0.42, height: 0.72 },
          style: { z_index: 2, opacity: 1 },
        },
        {
          id: 'three-layered-process',
          type: 'three_scene',
          scene_type: 'layered_process',
          title: 'Three.js layered content process',
          alt_text: 'Briefing, draft and human review represented as ordered process layers',
          nodes: [
            { id: 'brief', label: 'Briefing', visual_weight: 'secondary' },
            { id: 'draft', label: 'Draft', visual_weight: 'secondary' },
            { id: 'review', label: 'Human review', visual_weight: 'focal' },
          ],
          colors: ['542A35', '8D4352', 'A96D58'],
          frame: { x: 0.48, y: 0.53, width: 0.43, height: 0.36 },
          style: { z_index: 3, opacity: 1 },
        },
        {
          id: 'preflight-label',
          type: 'text',
          text: 'Phosphor + Flowbite',
          font_face: 'Aptos',
          font_size: 22,
          color: '382824',
          frame: { x: 0.08, y: 0.56, width: 0.39, height: 0.12 },
          style: { z_index: 3, opacity: 1 },
        },
      ],
      speaker_notes: 'Temporary renderer smoke validation.',
    }, {
      slide_index: 1,
      layout_type: 'freeform',
      title: 'Dark illustration variant',
      background_color: '382824',
      elements: [{
        id: 'flowbite-brainstorm-dark',
        type: 'svg_asset',
        asset_id: 'flowbite:group-brainstorming',
        variant: 'dark',
        alt_text: 'Team brainstorming illustration on dark background',
        frame: { x: 0.2, y: 0.12, width: 0.6, height: 0.72 },
        style: { z_index: 2, opacity: 1 },
      }, {
        id: 'd3-workflow-flow',
        type: 'd3_visual',
        visual_type: 'flow',
        title: 'D3 workflow vector',
        alt_text: 'Briefing moves to draft creation and then human review',
        nodes: [
          { id: 'brief', label: 'Briefing', visual_weight: 'secondary' },
          { id: 'draft', label: 'Draft', visual_weight: 'focal' },
          { id: 'review', label: 'Human review', visual_weight: 'secondary' },
        ],
        links: [
          { source: 'brief', target: 'draft', visual_weight: 'regular' },
          { source: 'draft', target: 'review', visual_weight: 'regular' },
        ],
        colors: ['EEDBC6', 'D78C78', 'A94E60'],
        frame: { x: 0.12, y: 0.58, width: 0.76, height: 0.3 },
        style: { z_index: 3, opacity: 1 },
      }],
      speaker_notes: 'Temporary dark-variant smoke validation.',
    }],
  });

  const result = await renderService.renderDeck(request);
  if (result.status !== 'completed') throw new Error(`render status: ${result.status}`);
  if (!result.validation.pptx_zip_valid || !result.validation.pptx_non_empty) throw new Error('PPTX validation failed');
  if (!result.artifacts.pdf || !result.validation.pdf_generated) throw new Error('PDF conversion failed');
  if (result.artifacts.thumbnails.length !== 2 || !result.validation.thumbnails_generated) throw new Error('PNG thumbnail generation failed');

  const pptxPath = path.join(process.env.DATA_ROOT, result.artifacts.pptx.storage_key);
  if (process.env.PREFLIGHT_PREVIEW_PATH) {
    const previewPath = path.join(process.env.DATA_ROOT, result.artifacts.thumbnails[0].storage_key);
    fs.copyFileSync(previewPath, process.env.PREFLIGHT_PREVIEW_PATH);
  }
  if (process.env.PREFLIGHT_PPTX_PATH) fs.copyFileSync(pptxPath, process.env.PREFLIGHT_PPTX_PATH);
  if (process.env.PREFLIGHT_PDF_PATH && result.artifacts.pdf) {
    fs.copyFileSync(path.join(process.env.DATA_ROOT, result.artifacts.pdf.storage_key), process.env.PREFLIGHT_PDF_PATH);
  }
  const zip = await JSZip.loadAsync(fs.readFileSync(pptxPath));
  const svgNames = Object.keys(zip.files).filter((name) => /^ppt\/media\/.*\.svg$/i.test(name));
  if (svgNames.length < 6) throw new Error(`Expected two D3/Three visuals plus Flowbite and Phosphor assets, found ${svgNames.length}`);

  const svgFallbacks = [];
  const slideNames = Object.keys(zip.files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name));
  for (const slideName of slideNames) {
    const slideXml = await zip.file(slideName).async('string');
    const relsName = `${path.posix.dirname(slideName)}/_rels/${path.posix.basename(slideName)}.rels`;
    const relsXml = await zip.file(relsName).async('string');
    const relations = new Map();
    for (const match of relsXml.matchAll(/<Relationship\b[^>]*\/?\s*>/g)) {
      const id = match[0].match(/(?:^|\s)Id="([^"]*)"/)?.[1];
      const target = match[0].match(/(?:^|\s)Target="([^"]*)"/)?.[1];
      if (id && target) relations.set(id, path.posix.normalize(path.posix.join(path.posix.dirname(slideName), target)));
    }
    for (const match of slideXml.matchAll(/<p:pic>[\s\S]*?<\/p:pic>/g)) {
      const picture = match[0];
      const fallbackId = picture.match(/<a:blip\b[^>]*\br:embed="([^"]+)"/)?.[1];
      const svgId = picture.match(/<asvg:svgBlip\b[^>]*\br:embed="([^"]+)"/)?.[1];
      const fallbackName = fallbackId && relations.get(fallbackId);
      const svgName = svgId && relations.get(svgId);
      if (!fallbackName?.toLowerCase().endsWith('.png') || !svgName?.toLowerCase().endsWith('.svg')) continue;
      const png = await zip.file(fallbackName).async('nodebuffer');
      const width = png.readUInt32BE(16);
      const height = png.readUInt32BE(20);
      if (png.length <= 2048 || width < 128 || height < 128) {
        throw new Error(`SVG fallback is still a placeholder or too small: ${fallbackName} (${width}x${height}, ${png.length} bytes)`);
      }
      svgFallbacks.push({ file: fallbackName, width, height, bytes: png.length });
    }
  }
  if (svgFallbacks.length < 6) throw new Error(`Expected six raster fallbacks paired with SVGs, found ${svgFallbacks.length}`);

  const media = await Promise.all(svgNames.map(async (name) => ({ name, content: await zip.files[name].async('string') })));
  if (!media.some(({ content }) => content.includes('D3 workflow vector'))) throw new Error('D3 flow visual was not embedded as SVG');
  if (!media.some(({ content }) => content.includes('Three.js layered content process'))) throw new Error('Three.js scene was not embedded as SVG');
  const flowbiteLight = fs.readFileSync('/app/assets/flowbite/3d/light/group-brainstorming.svg', 'utf8').trim();
  const flowbiteDark = fs.readFileSync('/app/assets/flowbite/3d/dark/group-brainstorming-dark.svg', 'utf8').trim();
  const hasFlowbiteLight = media.some(({ content }) => content.trim() === flowbiteLight);
  const hasFlowbiteDark = media.some(({ content }) => content.trim() === flowbiteDark);
  if (!hasFlowbiteLight || !hasFlowbiteDark) throw new Error('Flowbite light/dark source SVG was not embedded intact');
  const hasPhosphorDuotonePalette = media.some(({ content }) => content.includes('#542A35') && content.includes('#A96D58'));
  if (!hasPhosphorDuotonePalette) throw new Error('Phosphor duotone SVG did not receive the deck palette');

  const notesFiles = Object.keys(zip.files).filter((name) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/i.test(name));
  const notes = await Promise.all(notesFiles.map((name) => zip.files[name].async('string')));
  if (!notes.some((xml) => xml.includes('Flowbite Illustrations') && xml.includes('Berin Holy'))) {
    throw new Error('Flowbite attribution is missing from speaker notes');
  }

  console.log(JSON.stringify({
    result: 'passed',
    jobId,
    phosphorAssetsChecked,
    flowbiteCounts,
    slides: request.slides.length,
    svgEntries: svgNames.length,
    svgRasterFallbacks: svgFallbacks,
    phosphorRegularEmbedded: true,
    phosphorDuotoneRecolored: hasPhosphorDuotonePalette,
    d3VectorEmbedded: true,
    threeSceneVectorEmbedded: true,
    flowbiteLightAndDarkEmbedded: hasFlowbiteLight && hasFlowbiteDark,
    flowbiteAttributionInNotes: true,
    pptxBytes: result.artifacts.pptx.size_bytes,
    pdfBytes: result.artifacts.pdf.size_bytes,
    thumbnails: result.artifacts.thumbnails.length,
    warnings: result.validation.warnings,
  }));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
