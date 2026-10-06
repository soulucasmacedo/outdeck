import * as fs from 'fs/promises';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import JSZip from 'jszip';
import pptxgen from 'pptxgenjs';
import { RenderRequest } from '../schemas/render.schema';
import { normalizeTheme } from './theme';
import { renderTitleSlide } from './layouts/title-slide';
import { renderBulletPointsSlide } from './layouts/bullet-points';
import { renderTwoColumnsSlide } from './layouts/two-columns';
import { renderStatHighlightSlide } from './layouts/stat-highlight';
import { renderQuoteSlide } from './layouts/quote';
import { renderTableGridSlide } from './layouts/table-grid';
import { renderClosingSlide } from './layouts/closing-slide';
import { renderDesignSlide } from './design-elements';

const EMU_PER_INCH = 914400;
const SVG_RASTER_DPI = 300;
const MAX_SVG_RASTER_PX = 3000;
const MAX_RASTER_PNG_BYTES = 32 * 1024 * 1024;

function xmlAttribute(tag: string, name: string): string | undefined {
  return tag.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`))?.[1];
}

function resolveRelationshipTarget(slideName: string, target: string): string {
  return target.startsWith('/')
    ? path.posix.normalize(target.slice(1))
    : path.posix.normalize(path.posix.join(path.posix.dirname(slideName), target));
}

function rasterizeSvg(svg: Buffer, width: number, height: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn('rsvg-convert', [
      '--format', 'png',
      '--keep-aspect-ratio',
      '--width', String(width),
      '--height', String(height),
    ], { stdio: ['pipe', 'pipe', 'pipe'] });
    const output: Buffer[] = [];
    const errors: Buffer[] = [];
    let outputBytes = 0;
    let settled = false;

    const finishWithError = (error: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      child.kill('SIGKILL');
      reject(error);
    };

    const timeout = setTimeout(() => finishWithError(new Error('SVG rasterization timed out')), 15000);
    child.stdout.on('data', (chunk: Buffer) => {
      outputBytes += chunk.length;
      if (outputBytes > MAX_RASTER_PNG_BYTES) {
        finishWithError(new Error('SVG raster output exceeded 32 MiB'));
        return;
      }
      output.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (Buffer.concat(errors).length < 8192) errors.push(chunk);
    });
    child.stdin.on('error', finishWithError);
    child.on('error', finishWithError);
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (code !== 0) {
        reject(new Error(`rsvg-convert failed (${code}): ${Buffer.concat(errors).toString('utf8').trim()}`));
        return;
      }
      const png = Buffer.concat(output);
      if (png.length < 8 || !png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
        reject(new Error('rsvg-convert returned invalid PNG data'));
        return;
      }
      resolve(png);
    });
    child.stdin.end(svg);
  });
}

function rasterDimension(emu: string | undefined): number {
  const inches = Number(emu) / EMU_PER_INCH;
  if (!Number.isFinite(inches) || inches <= 0) return 512;
  return Math.max(128, Math.min(MAX_SVG_RASTER_PX, Math.round(inches * SVG_RASTER_DPI)));
}

async function patchPptxImages(outputPath: string): Promise<void> {
  const zip = await JSZip.loadAsync(await fs.readFile(outputPath));
  let changed = false;
  const slideEntries = Object.keys(zip.files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name));
  const imageGeometry = (adjustment: string) => `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${adjustment}"/></a:avLst></a:prstGeom>`;

  for (const name of slideEntries) {
    const entry = zip.file(name);
    if (!entry) continue;
    const xml = await entry.async('string');
    const relsName = `${path.posix.dirname(name)}/_rels/${path.posix.basename(name)}.rels`;
    const relsEntry = zip.file(relsName);
    const relTargets = new Map<string, string>();
    if (relsEntry) {
      const relsXml = await relsEntry.async('string');
      for (const relation of relsXml.matchAll(/<Relationship\b[^>]*\/?\s*>/g)) {
        const id = xmlAttribute(relation[0], 'Id');
        const target = xmlAttribute(relation[0], 'Target');
        if (id && target) relTargets.set(id, resolveRelationshipTarget(name, target));
      }
    }

    const picturePattern = /<p:pic>[\s\S]*?<\/p:pic>/g;
    let patchedXml = '';
    let cursor = 0;
    for (const match of xml.matchAll(picturePattern)) {
      const picture = match[0];
      const pictureStart = match.index ?? 0;
      patchedXml += xml.slice(cursor, pictureStart);
      let updated = picture;
      const objectName = picture.match(/<p:cNvPr\b[^>]*\bname="([^"]*)"/)?.[1] || '';
      if (objectName.includes('grayscale-')) {
        updated = updated.replace(/<a:blip\b[^>]*>/, match => match + '<a:grayscl/>');
        changed = true;
      }
      const adjustment = objectName.match(/^outdeck-rounded-image-r(\d+)-/)?.[1];
      if (adjustment) {
        const geometry = imageGeometry(adjustment);
        const rounded = updated.replace('<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>', geometry);
        if (rounded !== updated) {
          updated = rounded;
          changed = true;
        }
      }

      const svgRelationId = updated.match(/<asvg:svgBlip\b[^>]*\br:embed="([^"]+)"/)?.[1];
      const fallbackRelationId = updated.match(/<a:blip\b[^>]*\br:embed="([^"]+)"/)?.[1];
      const svgName = svgRelationId ? relTargets.get(svgRelationId) : undefined;
      const fallbackName = fallbackRelationId ? relTargets.get(fallbackRelationId) : undefined;
      if (svgName?.toLowerCase().endsWith('.svg') && fallbackName?.toLowerCase().endsWith('.png')) {
        const svgEntry = zip.file(svgName);
        if (!svgEntry) throw new Error(`SVG image is missing from PPTX package: ${svgName}`);
        const xfrm = updated.match(/<a:xfrm\b[\s\S]*?<\/a:xfrm>/)?.[0];
        const extent = xfrm?.match(/<a:ext\b[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/);
        const width = rasterDimension(extent?.[1]);
        const height = rasterDimension(extent?.[2]);
        const png = await rasterizeSvg(await svgEntry.async('nodebuffer'), width, height);
        zip.file(fallbackName, png);
        changed = true;
      }

      patchedXml += updated;
      cursor = pictureStart + picture.length;
    }
    patchedXml += xml.slice(cursor);
    if (patchedXml !== xml) zip.file(name, patchedXml);
  }

  if (changed) {
    await fs.writeFile(outputPath, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  }
}

/**
 * Builds a complete native PowerPoint deck from structured slide specs.
 */
export async function createPresentationDeck(
  request: RenderRequest,
  outputPath: string
): Promise<void> {
  const pres = new pptxgen();
  const theme = normalizeTheme(request.theme_config);

  // Set Presentation Properties
  pres.title = request.presentation_title;
  pres.author = 'OutDeck';
  pres.company = 'OutDeck';
  pres.layout = theme.aspectRatio === '4:3' ? 'LAYOUT_4x3' : 'LAYOUT_WIDE';
  pres.theme = { headFontFace: theme.fontDisplay, bodyFontFace: theme.fontBody };

  // Sort slides by index to guarantee correct slide sequence
  const sortedSlides = [...request.slides].sort((a, b) => a.slide_index - b.slide_index);

  for (const slideSpec of sortedSlides) {
    const slide = pres.addSlide();
    let imageCredits: string[] = [];

    if (slideSpec.elements?.length) {
      imageCredits = await renderDesignSlide(slide, slideSpec, theme);
    } else switch (slideSpec.layout_type) {
      case 'title_slide':
        renderTitleSlide(slide, slideSpec, theme);
        break;

      case 'bullet_points':
        renderBulletPointsSlide(slide, slideSpec, theme);
        break;

      case 'two_columns':
        renderTwoColumnsSlide(slide, slideSpec, theme);
        break;

      case 'stat_highlight':
        renderStatHighlightSlide(slide, slideSpec, theme);
        break;

      case 'quote':
        renderQuoteSlide(slide, slideSpec, theme);
        break;

      case 'table_grid':
        renderTableGridSlide(slide, slideSpec, theme);
        break;

      case 'closing_slide':
        renderClosingSlide(slide, slideSpec, theme);
        break;

      case 'freeform':
        throw new Error(`Slide ${slideSpec.slide_index}: freeform slides require design elements.`);

      default:
        // Graceful fallback for unrecognized layouts
        renderBulletPointsSlide(slide, slideSpec, theme);
        break;
    }

    // Attach speaker notes if present
    const notes = [
      slideSpec.speaker_notes,
      ...imageCredits,
    ].filter(Boolean).join('\n\n');
    if (notes) {
      slide.addNotes(notes);
    }
  }

  // Write file to scratch path
  await pres.writeFile({ fileName: outputPath });
  await patchPptxImages(outputPath);
}
