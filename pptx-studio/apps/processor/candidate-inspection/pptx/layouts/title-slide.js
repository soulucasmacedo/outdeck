"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderTitleSlide = renderTitleSlide;
const shared_1 = require("./shared");
function renderTitleSlide(slide, spec, theme) {
    const content = spec.structured_content || {};
    const ink = theme.isDark ? 'F6F7FB' : theme.textColor;
    const titleSize = spec.title.length > 58 ? 34 : spec.title.length > 38 ? 40 : 46;
    slide.background = { color: theme.backgroundColor };
    if (theme.visualStyle === 'bold_future') {
        (0, shared_1.addAccentBlock)(slide, 8.7, 0, theme.width - 8.7, theme.height, theme.accentColor);
        slide.addShape('ellipse', {
            x: 9.35, y: 1.05, w: 2.9, h: 2.9,
            fill: { color: theme.backgroundColor, transparency: 100 },
            line: { color: theme.primaryColor, width: 1.5, transparency: 35 },
        });
        slide.addShape('ellipse', {
            x: 10.05, y: 1.75, w: 1.5, h: 1.5,
            fill: { color: theme.secondaryColor }, line: { color: theme.secondaryColor, transparency: 100 },
        });
        (0, shared_1.addEyebrow)(slide, (0, shared_1.asText)(content.eyebrow, 'OUTDECK  /  PRESENTATION'), theme, 0.92, 0.92);
        slide.addShape('rect', {
            x: 0.92, y: 1.78, w: 0.11, h: 3.65,
            fill: { color: theme.secondaryColor }, line: { color: theme.secondaryColor, transparency: 100 },
        });
        slide.addText(spec.title, {
            x: 1.28, y: 1.9, w: 7.25, h: 2.7,
            fontFace: theme.fontHeader, fontSize: titleSize, bold: true,
            color: ink, breakLine: false, valign: 'middle', margin: 0, fit: 'shrink',
        });
        slide.addText(spec.subtitle || '', {
            x: 1.3, y: 4.8, w: 6.7, h: 0.82,
            fontFace: theme.fontBody, fontSize: 17, color: theme.mutedColor, margin: 0, fit: 'shrink',
        });
    }
    else if (theme.visualStyle === 'executive_dark') {
        (0, shared_1.addAccentBlock)(slide, 0, 0, theme.width, 0.12, theme.accentColor);
        slide.addShape('line', {
            x: 8.3, y: 0.85, w: 3.8, h: 5.9,
            line: { color: theme.secondaryColor, width: 0.8, transparency: 62 },
        });
        slide.addShape('ellipse', {
            x: 9.05, y: 1.55, w: 2.65, h: 2.65,
            fill: { color: theme.secondaryColor, transparency: 89 },
            line: { color: theme.secondaryColor, width: 1.2, transparency: 10 },
        });
        slide.addShape('ellipse', {
            x: 9.85, y: 2.35, w: 1.05, h: 1.05,
            fill: { color: theme.accentColor }, line: { color: theme.accentColor, transparency: 100 },
        });
        (0, shared_1.addEyebrow)(slide, (0, shared_1.asText)(content.eyebrow, 'OUTDECK  /  STRATEGY'), theme, 0.92, 1.28);
        slide.addText(spec.title, {
            x: 0.92, y: 1.9, w: 7.2, h: 2.5,
            fontFace: theme.fontHeader, fontSize: titleSize, bold: true,
            color: ink, valign: 'middle', margin: 0, fit: 'shrink',
        });
        slide.addText(spec.subtitle || '', {
            x: 0.95, y: 4.62, w: 6.9, h: 0.9,
            fontFace: theme.fontBody, fontSize: 17, color: theme.mutedColor, margin: 0, fit: 'shrink',
        });
    }
    else {
        (0, shared_1.addAccentBlock)(slide, 0.82, 0.85, 0.11, 4.9, theme.secondaryColor);
        (0, shared_1.addEyebrow)(slide, (0, shared_1.asText)(content.eyebrow, 'OUTDECK  /  PRESENTATION'), theme, 1.25, 1.12);
        slide.addText(spec.title, {
            x: 1.25, y: 1.72, w: 8.5, h: 2.3,
            fontFace: theme.fontHeader, fontSize: titleSize, bold: true,
            color: ink, valign: 'middle', margin: 0, fit: 'shrink',
        });
        slide.addText(spec.subtitle || '', {
            x: 1.29, y: 4.3, w: 7.45, h: 0.85,
            fontFace: theme.fontBody, fontSize: 18, color: theme.mutedColor, margin: 0, fit: 'shrink',
        });
        slide.addText(String(spec.slide_index + 1).padStart(2, '0'), {
            x: theme.width - 4.35, y: 1.14, w: 3.0, h: 2.7,
            fontFace: theme.fontHeader, fontSize: 102, bold: true,
            color: theme.borderColor, transparency: 26, align: 'center', valign: 'middle', margin: 0,
        });
    }
    const author = (0, shared_1.asText)(content.author);
    const date = (0, shared_1.asText)(content.date);
    const footer = [author, date].filter(Boolean).join('   /   ');
    if (footer) {
        slide.addText(footer, {
            x: 1.27, y: 6.35, w: theme.width - 2.2, h: 0.3,
            fontFace: theme.fontBody, fontSize: 10, color: theme.mutedColor, margin: 0,
        });
    }
}
