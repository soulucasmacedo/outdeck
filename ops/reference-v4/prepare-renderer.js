const fs=require('node:fs'),path=require('node:path');
const source=path.resolve('pptx-studio/apps/processor'),target=path.join(__dirname,'processor');
fs.mkdirSync(target,{recursive:true});
for(const name of ['src','assets','Dockerfile','package.json','package-lock.json','tsconfig.json'])fs.cpSync(path.join(source,name),path.join(target,name),{recursive:true});
const patch=(file,fn)=>{const p=path.join(target,file);fs.writeFileSync(p,fn(fs.readFileSync(p,'utf8')));};
patch('src/pptx/theme.ts',s=>s.replace("['Anton', 'DM Serif Display', 'Manrope']","['Anton', 'DM Serif Display', 'Manrope', 'Poppins', 'Montserrat', 'Barlow Condensed']").replace('function curatedFont','export function curatedFont'));
patch('src/schemas/render.schema.ts',s=>s.replace("['rect', 'round_rect', 'ellipse', 'line']","['rect', 'round_rect', 'ellipse', 'line', 'cut_rect']").replace("  fit: z.enum(['cover', 'contain']).default('cover'),","  fit: z.enum(['cover', 'contain']).default('cover'),\n  treatment: z.enum(['original','grayscale']).default('original'),"));
patch('src/pptx/design-elements.ts',s=>{
  s=s.replace("import { NormalizedTheme } from './theme';","import { NormalizedTheme, curatedFont } from './theme';");
  s=s.replace('const phosphorNames =', `function fittedImage(source: string, box: {x:number;y:number;w:number;h:number}, mode: 'cover'|'contain') {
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
const phosphorNames =`);
  s=s.replace("  const role = element.font_role ||", "  if (element.font_face) return curatedFont(element.font_face, theme.fontBody);\n  const role = element.font_role ||");
  s=s.replace("line: 'line',","line: 'line', cut_rect: 'snip1Rect',");
  // Legacy sizing derives aspect ratio from the supplied w/h, so it stretched assets.
  // Calculate the contained/cropped geometry from the actual bytes instead.
  s=s.replace("sizing: { type: 'contain', w: box.w, h: box.h },","...pptxgen.imageSizingContain(svgDataUri(svg), box.x, box.y, box.w, box.h),");
  // Texture already matches the box's physical aspect ratio.
  s=s.replace("...pptxgen.imageSizingContain(svgDataUri(svg), box.x, box.y, box.w, box.h),\n      rotate: element.style.rotation,\n      transparency: transparency(0, opacity),\n      shadow: effect,\n      altText: element.alt_text || 'Textura visual',","rotate: element.style.rotation,\n      transparency: transparency(0, opacity),\n      shadow: effect,\n      altText: element.alt_text || 'Textura visual',");
  // Above replace() affects only the first contain occurrence; all SVG types need the fix.
  s=s.replaceAll("sizing: { type: 'contain', w: box.w, h: box.h },","...pptxgen.imageSizingContain(svgDataUri(svg), box.x, box.y, box.w, box.h),");
  s=s.replace("...pptxgen.imageSizingContain(svgDataUri(svg), box.x, box.y, box.w, box.h),\n      rotate: element.style.rotation,\n      transparency: transparency(0, opacity),\n      shadow: effect,\n      altText: element.alt_text || 'Textura visual',","rotate: element.style.rotation,\n      transparency: transparency(0, opacity),\n      shadow: effect,\n      altText: element.alt_text || 'Textura visual',");
  s=s.replace("sizing: { type: element.fit, w: box.w, h: box.h },","...(element.fit === 'contain' ? pptxgen.imageSizingContain(absolutePath, box.x, box.y, box.w, box.h) : pptxgen.imageSizingCrop(absolutePath, box.x, box.y, box.w, box.h)),");
  s=s.replace("}-${element.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`", "}-${element.treatment === 'grayscale' ? 'grayscale-' : ''}${element.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`");
  s=s.replace("        : undefined,\n      rotate:","        : element.treatment === 'grayscale' ? `outdeck-grayscale-${element.id}` : undefined,\n      rotate:");
  return s.replaceAll('pptxgen.imageSizingContain(svgDataUri(svg), box.x, box.y, box.w, box.h)',"fittedImage(svgDataUri(svg), box, 'contain')")
    .replaceAll('pptxgen.imageSizingContain(absolutePath, box.x, box.y, box.w, box.h)',"fittedImage(absolutePath, box, 'contain')")
    .replaceAll('pptxgen.imageSizingCrop(absolutePath, box.x, box.y, box.w, box.h)',"fittedImage(absolutePath, box, 'cover')");
});
// Preserve SVG aspect ratio in the PNG fallback used by LibreOffice.
patch('src/pptx/create-deck.ts',s=>s.replace("      '--format', 'png',","      '--format', 'png',\n      '--keep-aspect-ratio',").replace("      const adjustment = objectName.match", "      if (objectName.includes('grayscale-')) {\n        updated = updated.replace(/<a:blip\\b[^>]*>/, match => match + '<a:grayscl/>');\n        changed = true;\n      }\n      const adjustment = objectName.match"));
// The 21-page style gallery exposed the old 30-second thumbnail deadline on this one-CPU VPS.
patch('src/services/process.service.ts',s=>s.replaceAll('timeout: 30000','timeout: 180000'));
patch('Dockerfile',s=>s.replace('RUN fc-cache -f', 'RUN rm -f /usr/local/share/fonts/truetype/outdeck/Manrope-Variable.ttf /usr/local/share/fonts/truetype/outdeck/Montserrat-Variable.ttf && chmod -R a+rX /app/assets /usr/local/share/fonts/truetype/outdeck && fc-cache -f'));
console.log(JSON.stringify({rendererContext:target,baselineUntouched:true}));
