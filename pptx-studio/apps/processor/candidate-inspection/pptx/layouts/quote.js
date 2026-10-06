"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderQuoteSlide = renderQuoteSlide;
const shared_1 = require("./shared");
function renderQuoteSlide(slide, spec, theme) {
    const content = spec.structured_content || {};
    const quote = (0, shared_1.asText)(content.quote, spec.subtitle || spec.title);
    const attribution = (0, shared_1.asText)(content.attribution, (0, shared_1.asText)(content.author));
    const role = (0, shared_1.asText)(content.role, (0, shared_1.asText)(content.source));
    slide.background = { color: theme.primaryColor };
    (0, shared_1.addAccentBlock)(slide, 0, 0, 0.16, theme.height, theme.accentColor);
    (0, shared_1.addEyebrow)(slide, (0, shared_1.asText)(content.eyebrow, 'PERSPECTIVE  /  OUTDECK'), theme, 0.92, 0.76);
    slide.addText('“', {
        x: 0.88, y: 1.18, w: 1.45, h: 1.55,
        fontFace: 'Georgia', fontSize: 104, bold: true,
        color: theme.secondaryColor, margin: 0,
    });
    slide.addText(quote, {
        x: 1.18, y: 2.05, w: theme.width - 2.36, h: 2.72,
        fontFace: theme.fontHeader, fontSize: quote.length > 160 ? 28 : quote.length > 100 ? 34 : 40,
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
            fontFace: theme.fontBody, fontSize: 11, color: theme.mutedColor, margin: 0,
        });
    }
    if (spec.title && spec.title !== quote) {
        slide.addText(spec.title, {
            x: 1.2, y: 6.53, w: theme.width - 2.4, h: 0.24,
            fontFace: theme.fontBody, fontSize: 9, color: theme.mutedColor, margin: 0,
        });
    }
}
