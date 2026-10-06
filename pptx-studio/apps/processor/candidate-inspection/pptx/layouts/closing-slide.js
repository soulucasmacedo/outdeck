"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderClosingSlide = renderClosingSlide;
const shared_1 = require("./shared");
function renderClosingSlide(slide, spec, theme) {
    const content = spec.structured_content || {};
    const ink = 'F6F7FB';
    slide.background = { color: theme.primaryColor };
    (0, shared_1.addAccentBlock)(slide, 0, 0, 0.18, theme.height, theme.accentColor);
    slide.addShape('ellipse', {
        x: theme.width - 4.0, y: 1.0, w: 3.0, h: 3.0,
        fill: { color: theme.secondaryColor, transparency: 87 },
        line: { color: theme.secondaryColor, width: 1.1, transparency: 15 },
    });
    slide.addShape('ellipse', {
        x: theme.width - 3.1, y: 1.9, w: 1.2, h: 1.2,
        fill: { color: theme.accentColor }, line: { color: theme.accentColor, transparency: 100 },
    });
    (0, shared_1.addEyebrow)(slide, (0, shared_1.asText)(content.eyebrow, 'OUTDECK  /  NEXT'), theme, 0.92, 0.98);
    slide.addText(spec.title, {
        x: 0.92, y: 1.62, w: theme.width - 4.7, h: 2.25,
        fontFace: theme.fontHeader, fontSize: spec.title.length > 48 ? 34 : 43,
        bold: true, color: ink, margin: 0, valign: 'middle', fit: 'shrink',
    });
    const takeaway = (0, shared_1.asText)(content.takeaway, spec.subtitle);
    if (takeaway) {
        slide.addText(takeaway, {
            x: 0.96, y: 4.12, w: theme.width - 4.9, h: 0.75,
            fontFace: theme.fontBody, fontSize: 16, color: theme.mutedColor,
            margin: 0, fit: 'shrink',
        });
    }
    const cta = (0, shared_1.asText)(content.cta, 'Vamos construir o próximo passo.');
    slide.addShape('roundRect', {
        x: 0.96, y: 5.38, w: Math.min(4.3, theme.width - 2), h: 0.62, rectRadius: 0.08,
        fill: { color: theme.accentColor }, line: { color: theme.accentColor, transparency: 100 },
    });
    slide.addText(cta, {
        x: 1.2, y: 5.55, w: Math.min(3.85, theme.width - 2.48), h: 0.25,
        fontFace: theme.fontBody, fontSize: 12, bold: true,
        color: theme.primaryColor, align: 'center', margin: 0, fit: 'shrink',
    });
    const contacts = (0, shared_1.asTextList)(content.contact);
    if (contacts.length) {
        slide.addText(contacts.join('   /   '), {
            x: 0.96, y: 6.42, w: theme.width - 1.9, h: 0.24,
            fontFace: theme.fontBody, fontSize: 9, color: theme.mutedColor, margin: 0, fit: 'shrink',
        });
    }
}
