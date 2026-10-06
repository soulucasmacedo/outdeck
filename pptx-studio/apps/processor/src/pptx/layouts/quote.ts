import pptxgen from 'pptxgenjs';
import { SlideSpec } from '../../schemas/render.schema';
import { NormalizedTheme } from '../theme';
import { addAccentBlock, addEyebrow, asText } from './shared';

export function renderQuoteSlide(slide: pptxgen.Slide, spec: SlideSpec, theme: NormalizedTheme): void {
  const content = spec.structured_content || {};
  const quote = asText(content.quote, spec.subtitle || spec.title);
  const attribution = asText(content.attribution, asText(content.author));
  const role = asText(content.role, asText(content.source));
  slide.background = { color: theme.primaryColor };
  addAccentBlock(slide, 0, 0, 0.16, theme.height, theme.accentColor);
  addEyebrow(slide, asText(content.eyebrow, 'PERSPECTIVE  /  OUTDECK'), theme, 0.92, 0.76);
  slide.addText('“', {
    x: 0.88, y: 1.18, w: 1.45, h: 1.55,
    fontFace: theme.fontDisplay, fontSize: 104, bold: true,
    color: theme.secondaryColor, margin: 0,
  });
  slide.addText(quote, {
    x: 1.18, y: 2.05, w: theme.width - 2.36, h: 2.72,
    fontFace: theme.fontDisplay, fontSize: quote.length > 160 ? 28 : quote.length > 100 ? 34 : 40,
    bold: true, color: 'F6F7FB', margin: 0, valign: 'middle', fit: 'shrink',
  });
  slide.addShape('line', {
    x: 1.2, y: 5.25, w: 1.0, h: 0,
    line: { color: theme.accentColor, width: 2.1 },
  });
  if (attribution) {
    slide.addText(attribution, {
      x: 1.2, y: 5.55, w: theme.width - 2.4, h: 0.36,
      fontFace: theme.fontHeader, fontSize: 15, bold: true,
      color: 'F6F7FB', margin: 0,
    });
  }
  if (role) {
    slide.addText(role, {
      x: 1.2, y: 5.96, w: theme.width - 2.4, h: 0.3,
      fontFace: theme.fontBody, fontSize: 11, color: 'B7BECE', margin: 0,
    });
  }
  if (spec.title && spec.title !== quote) {
    slide.addText(spec.title, {
      x: 1.2, y: 6.53, w: theme.width - 2.4, h: 0.24,
      fontFace: theme.fontBody, fontSize: 9, color: 'B7BECE', margin: 0,
    });
  }
}
