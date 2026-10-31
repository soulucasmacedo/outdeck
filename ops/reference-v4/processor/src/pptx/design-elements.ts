import pptxgen from 'pptxgenjs';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { imageSize } from 'image-size';
import { icons as phosphorIcons } from '@phosphor-icons/core';
import { DesignElement, SlideSpec } from '../schemas/render.schema';
import { storageService } from '../services/storage.service';
import { NormalizedTheme, curatedFont } from './theme';
import { renderD3Visual } from './visuals/d3-visual';
import { renderThreeScene } from './visuals/three-scene';
import { renderChartPng } from './visuals/echarts-visual';

function fittedImage(source: string, box: {x:number;y:number;w:number;h:number}, mode: 'cover'|'contain') {
  const bytes = source.startsWith('data:') ? Buffer.from(source.slice(source.indexOf('base64,') + 7), 'base64') : fs.readFileSync(source);
  const dimensions = imageSize(bytes);
  if (!dimensions.width || !dimensions.height) throw new Error('Invalid intrinsic image dimensions');
  const ratio = dimensions.width / dimensions.height;
  if (mode === 'contain') {
    const w = Math.min(box.w, box.h * ratio), h = w / ratio;
    return {x:box.x+(box.w-w)/2,y:box.y+(box.h-h)/2,w,h};
  }
  // PptxGenJS 3.x derives source ratio from supplied dimensions, not image bytes.
  return {x:box.x,y:box.y,w:box.w,h:box.w/ratio,sizing:{type:'cover' as const,w:box.w,h:box.h}};
}
const phosphorNames = new Set<string>(phosphorIcons.map((icon) => icon.name));
const phosphorSvgCache = new Map<string, string>();

function phosphorSvg(element: Extract<DesignElement, { type: 'svg_asset' }>, theme: NormalizedTheme): string {
  if (element.asset_id.startsWith('flowbite:')) {
    const slug = element.asset_id.slice('flowbite:'.length);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error(`SVG de catálogo desconhecido: ${element.asset_id}`);
    const mode = element.variant === 'dark' ? 'dark' : 'light';
    const filename = mode === 'dark' ? `${slug}-dark.svg` : `${slug}.svg`;
    const cacheKey = `${element.asset_id}:${mode}`;
    const cached = phosphorSvgCache.get(cacheKey);
    if (cached) return cached;
    const assetPath = path.resolve(__dirname, '../../assets/flowbite/3d', mode, filename);
    if (!fs.existsSync(assetPath)) throw new Error(`Ilustração Flowbite não encontrada: ${element.asset_id}:${mode}`);
    const svg = fs.readFileSync(assetPath, 'utf8');
    phosphorSvgCache.set(cacheKey, svg);
    return svg;
  }

  const prefix = 'phosphor:';
  const iconName = element.asset_id.slice(prefix.length);
  if (!element.asset_id.startsWith(prefix) || !phosphorNames.has(iconName)) {
    throw new Error(`SVG de catálogo desconhecido: ${element.asset_id}`);
  }

  const cacheKey = `${iconName}:${element.variant}:${element.color ?? theme.primaryColor}:${element.secondary_color ?? theme.accentColor}`;
  const cached = phosphorSvgCache.get(cacheKey);
  if (cached) return cached;

  const iconFile = element.variant === 'regular' ? `${iconName}.svg` : `${iconName}-${element.variant}.svg`;
  const assetPath = require.resolve(`@phosphor-icons/core/assets/${element.variant}/${iconFile}`);
  const primary = hex(element.color ?? theme.primaryColor);
  const secondary = hex(element.secondary_color ?? theme.accentColor);
  let svg = fs.readFileSync(assetPath, 'utf8').replace(/fill="currentColor"/gi, `fill="#${primary}"`);

  // Phosphor's duotone background layer is the path with opacity 0.2. Recolor
  // it separately so the model selects an asset, while OutDeck owns its palette.
  svg = svg.replace(/<(path|circle|rect|ellipse|line|polyline|polygon)\b([^>]*)>/gi, (match, tag: string, rawAttributes: string) => {
    const isDuotoneLayer = element.variant === 'duotone' && /\bopacity="0\.2"/.test(rawAttributes);
    const selfClosing = /\/\s*$/.test(rawAttributes);
    let attributes = rawAttributes.replace(/\/\s*$/, '').replace(/\sfill="[^"]*"/gi, '');
    if (isDuotoneLayer) attributes = attributes.replace(/\bopacity="0\.2"/, 'opacity="0.58"');
    const fill = isDuotoneLayer ? secondary : primary;
    return `<${tag}${attributes} fill="#${fill}"${selfClosing ? ' /' : ''}>`;
  });

  phosphorSvgCache.set(cacheKey, svg);
  return svg;
}

function svgDataUri(svg: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

function hex(value: string): string {
  return value.replace(/^#/, '').toUpperCase();
}

function transparency(base: number, opacity: number): number {
  return Math.max(0, Math.min(100, 100 - (100 - base) * opacity));
}

function position(element: DesignElement, theme: NormalizedTheme) {
  const { x, y, width, height } = element.frame;
  return { x: x * theme.width, y: y * theme.height, w: width * theme.width, h: height * theme.height };
}

function texturePatternSvg(buffer: Buffer, boxWidthIn: number, boxHeightIn: number, tileWidthIn: number): string {
  const dimensions = imageSize(buffer);
  if (!dimensions.width || !dimensions.height) throw new Error('Cloudinary pattern has invalid image dimensions');
  const mime = dimensions.type === 'jpg' || dimensions.type === 'jpeg'
    ? 'image/jpeg'
    : dimensions.type === 'webp' ? 'image/webp' : 'image/png';
  const dpi = 300;
  const width = Math.max(1, Math.round(boxWidthIn * dpi));
  const height = Math.max(1, Math.round(boxHeightIn * dpi));
  const tileWidth = Math.max(1, Math.round(tileWidthIn * dpi));
  const tileHeight = Math.max(1, Math.round(tileWidth * dimensions.height / dimensions.width));
  const data = `data:${mime};base64,${buffer.toString('base64')}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}px" height="${height}px" viewBox="0 0 ${width} ${height}"><defs><pattern id="outdeck-pattern" patternUnits="userSpaceOnUse" width="${tileWidth}" height="${tileHeight}"><image href="${data}" x="0" y="0" width="${tileWidth}" height="${tileHeight}" preserveAspectRatio="none"/></pattern></defs><rect width="${width}" height="${height}" fill="url(#outdeck-pattern)"/></svg>`;
}

function textFont(element: Extract<DesignElement, { type: 'text' }>, theme: NormalizedTheme): string {
  if (element.font_face) return curatedFont(element.font_face, theme.fontBody);
  const role = element.font_role || (element.font_size >= 32 ? 'display' : 'body');
  if (role === 'display') return theme.fontDisplay;
  if (role === 'heading') return theme.fontHeader;
  return theme.fontBody;
}

function shadow(element: DesignElement) {
  const value = element.style.shadow;
  if (!value) return undefined;
  return {
    type: 'outer' as const,
    color: hex(value.color),
    blur: value.blur,
    offset: value.offset,
    angle: value.angle,
    opacity: value.opacity * element.style.opacity,
  };
}

const NATIVE_CHARTS: Partial<Record<string, 'bar' | 'line' | 'area' | 'pie' | 'doughnut' | 'radar'>> = {
  bar: 'bar', bar_horizontal: 'bar', bar_stacked: 'bar', line: 'line', area: 'area', pie: 'pie', doughnut: 'doughnut', radar: 'radar',
};

async function addElement(slide: pptxgen.Slide, element: DesignElement, theme: NormalizedTheme): Promise<void> {
  const box = position(element, theme);
  const opacity = element.style.opacity;
  const effect = shadow(element);

  if (element.type === 'shape') {
    const shapeName: Record<typeof element.shape, string> = {
      rect: 'rect', round_rect: 'roundRect', ellipse: 'ellipse', line: 'line', cut_rect: 'snip1Rect',
    };
    const lineColor = element.stroke_color || element.fill_color;
    const lineWidth = element.shape === 'line' ? (element.stroke_width || 1.5) : element.stroke_width;
    slide.addShape(shapeName[element.shape] as any, {
      ...box,
      rotate: element.style.rotation,
      fill: {
        color: hex(element.fill_color),
        transparency: transparency(element.fill_transparency, opacity),
      },
      line: (element.stroke_color || element.shape === 'line') && lineWidth > 0
        ? { color: hex(lineColor), width: lineWidth, transparency: transparency(0, opacity) }
        : { color: hex(element.fill_color), transparency: 100 },
      rectRadius: element.shape === 'round_rect' ? element.corner_radius : undefined,
      shadow: effect,
    });
    return;
  }

  if (element.type === 'svg_asset') {
    const svg = phosphorSvg(element, theme);
    slide.addImage({
      data: svgDataUri(svg),
      ...box,
      ...fittedImage(svgDataUri(svg), box, 'contain'),
      rotate: element.style.rotation,
      flipH: element.flip_horizontal,
      transparency: transparency(0, opacity),
      shadow: effect,
      altText: element.alt_text || element.asset_id.replace(/^phosphor:/, '').replaceAll('-', ' '),
      objectName: `outdeck-${element.asset_id.replace(/[^a-zA-Z0-9_-]/g, '-')}-${element.variant}`,
    });
    return;
  }

  if (element.type === 'image') {
    const absolutePath = storageService.resolveStorageKey(element.storage_key);
    slide.addImage({
      path: absolutePath,
      ...box,
      ...(element.fit === 'contain' ? fittedImage(absolutePath, box, 'contain') : fittedImage(absolutePath, box, 'cover')),
      rounding: false,
      objectName: element.corner_radius > 0
        ? `outdeck-rounded-image-r${Math.round(element.corner_radius * 100000)}-${element.treatment === 'grayscale' ? 'grayscale-' : ''}${element.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`
        : element.treatment === 'grayscale' ? `outdeck-grayscale-${element.id}` : undefined,
      rotate: element.style.rotation,
      transparency: transparency(0, opacity),
      shadow: effect,
      altText: element.alt_text || element.photographer || 'Imagem',
      hyperlink: element.source_url ? { url: element.source_url, tooltip: 'Fonte da imagem' } : undefined,
    });
    return;
  }

  if (element.type === 'texture') {
    const absolutePath = storageService.resolveStorageKey(element.storage_key);
    const source = fs.readFileSync(absolutePath);
    const patternSvg = texturePatternSvg(source, box.w, box.h, element.tile_width_in);
    slide.addImage({
      data: svgDataUri(patternSvg),
      ...box,
      rotate: element.style.rotation,
      transparency: transparency(0, opacity),
      shadow: effect,
      altText: element.alt_text || 'Textura visual',
      objectName: `outdeck-texture-${element.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
    });
    return;
  }

  if (element.type === 'chart' && element.render === 'native' && NATIVE_CHARTS[element.chart_type]) {
    const data = (element.series ?? []).map((series) => ({ name: series.name, labels: element.categories ?? [], values: series.values }));
    const chartColors = element.colors.length ? element.colors.map(hex) : [theme.primaryColor, theme.secondaryColor, theme.accentColor, theme.mutedColor];
    slide.addChart(NATIVE_CHARTS[element.chart_type]!, data, {
      ...box,
      objectName: `outdeck-chart-${element.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
      altText: element.title || 'Gráfico editável',
      chartColors,
      showTitle: Boolean(element.title),
      title: element.title,
      titleColor: hex(theme.textColor),
      titleFontFace: theme.fontHeader,
      titleFontSize: 15,
      showLegend: element.show_legend,
      showValue: element.show_values,
      showPercent: (element.chart_type === 'doughnut' || element.chart_type === 'pie') && element.show_values,
      dataLabelColor: hex(theme.textColor),
      dataLabelFontFace: theme.fontBody,
      dataLabelFontSize: 10,
      catAxisLabelColor: hex(theme.mutedColor),
      catAxisLabelFontFace: theme.fontBody,
      catAxisLabelFontSize: 9,
      catAxisLineShow: false,
      valAxisLabelColor: hex(theme.mutedColor),
      valAxisLabelFontFace: theme.fontBody,
      valAxisLabelFontSize: 9,
      valAxisLineShow: false,
      valGridLine: { color: hex(theme.borderColor), style: 'solid', size: 0.5 },
      chartArea: { fill: { transparency: 100 }, roundedCorners: true },
      plotArea: { fill: { transparency: 100 } },
      barDir: element.chart_type === 'bar_horizontal' ? 'bar' : 'col',
      barGrouping: element.chart_type === 'bar_stacked' ? 'stacked' : 'clustered',
      barGapWidthPct: 75,
      holeSize: element.hole_size,
      shadow: effect,
    });
    return;
  }

  if (element.type === 'chart') {
    const png = await renderChartPng(element, theme, theme.raw ?? {}, box.w, box.h);
    slide.addImage({
      data: `data:image/png;base64,${png.toString('base64')}`,
      ...box,
      rotate: element.style.rotation,
      transparency: transparency(0, opacity),
      shadow: effect,
      altText: element.title || `Gráfico ${element.chart_type}`,
      objectName: `outdeck-chart-${element.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
    });
    return;
  }

  if (element.type === 'd3_visual') {
    const svg = await renderD3Visual(element, [theme.primaryColor, theme.secondaryColor, theme.accentColor, theme.mutedColor], theme.fontBody);
    slide.addImage({
      data: svgDataUri(svg),
      ...box,
      ...fittedImage(svgDataUri(svg), box, 'contain'),
      rotate: element.style.rotation,
      transparency: transparency(0, opacity),
      shadow: effect,
      altText: element.alt_text || element.title || `Visualização ${element.visual_type}`,
      objectName: `outdeck-d3-${element.visual_type}-${element.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
    });
    return;
  }

  if (element.type === 'three_scene') {
    const svg = await renderThreeScene(element, [theme.primaryColor, theme.secondaryColor, theme.accentColor, theme.mutedColor]);
    slide.addImage({
      data: svgDataUri(svg),
      ...box,
      ...fittedImage(svgDataUri(svg), box, 'contain'),
      rotate: element.style.rotation,
      transparency: transparency(0, opacity),
      shadow: effect,
      altText: element.alt_text || element.title || `Cena 3D ${element.scene_type}`,
      objectName: `outdeck-three-${element.scene_type}-${element.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
    });
    return;
  }

  if (element.fill_color) {
    const boxShape = element.corner_radius > 0 ? 'roundRect' : 'rect';
    slide.addShape(boxShape, {
      ...box,
      rotate: element.style.rotation,
      fill: { color: hex(element.fill_color), transparency: transparency(element.fill_transparency, opacity) },
      line: element.border_color && element.border_width > 0
        ? { color: hex(element.border_color), width: element.border_width, transparency: transparency(0, opacity) }
        : { color: hex(element.fill_color), transparency: 100 },
      rectRadius: element.corner_radius,
      shadow: effect,
    });
  }

  slide.addText(element.text, {
    ...box,
    rotate: element.style.rotation,
    fontFace: textFont(element, theme),
    fontSize: element.font_size,
    color: hex(element.color),
    bold: element.bold,
    italic: element.italic,
    align: element.align,
    valign: element.valign,
    margin: element.margin,
    breakLine: false,
    fit: 'shrink',
    transparency: transparency(0, opacity),
    shadow: element.fill_color ? undefined : effect,
  });
}

export async function renderDesignSlide(slide: pptxgen.Slide, spec: SlideSpec, theme: NormalizedTheme): Promise<string[]> {
  slide.background = { color: hex(spec.background_color || theme.backgroundColor) };
  const sorted = [...(spec.elements || [])].sort((a, b) => a.style.z_index - b.style.z_index);
  const credits = new Map<string, string>();

  for (const element of sorted) {
    const background = spec.background_color || theme.backgroundColor;
    const elementTheme = element.type === 'chart' ? { ...theme, backgroundColor: background,
      raw: { ...theme.raw, background_color: background, brand_palette: { ...(theme.raw?.brand_palette as Record<string, unknown> ?? {}), background } } } : theme;
    await addElement(slide, element, elementTheme);
    if (element.type === 'svg_asset' && element.asset_id.startsWith('flowbite:')) {
      credits.set('flowbite-illustrations', 'Ilustrações: Berin Holy e Robert Tanislav; integração Figma por Robert Tanislav; código por Zoltán Szőgyényi. Flowbite Illustrations, MIT: https://github.com/themesberg/flowbite-illustrations');
    }
    if (element.type === 'image' && element.photographer && element.photographer_url) {
      credits.set(element.photographer_url, `Imagem Pexels: ${element.photographer} (${element.photographer_url})`);
    }
  }

  return [...credits.values()];
}
