"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.asText = asText;
exports.asTextList = asTextList;
exports.addEyebrow = addEyebrow;
exports.addContentHeader = addContentHeader;
exports.addAccentBlock = addAccentBlock;
function asText(value, fallback = '') {
    return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}
function asTextList(value, fallback = []) {
    if (!Array.isArray(value))
        return fallback;
    return value.map((entry) => asText(entry)).filter(Boolean);
}
function addEyebrow(slide, text, theme, x = 0.82, y = 0.46) {
    slide.addText(text.toUpperCase(), {
        x, y, w: theme.width - x - 0.82, h: 0.22,
        fontFace: theme.fontBody, fontSize: 9, bold: true,
        charSpacing: 2, color: theme.secondaryColor, margin: 0,
    });
}
function addContentHeader(slide, spec, theme) {
    slide.background = { color: theme.backgroundColor };
    const label = asText(spec.structured_content?.eyebrow, 'OUTDECK  /  INSIGHT');
    addEyebrow(slide, label, theme);
    slide.addText(spec.title, {
        x: 0.82, y: 0.88, w: theme.width - 1.64, h: 0.62,
        fontFace: theme.fontHeader, fontSize: 26, bold: true,
        color: theme.textColor, margin: 0, breakLine: false,
        fit: 'shrink',
    });
    if (spec.subtitle) {
        slide.addText(spec.subtitle, {
            x: 0.82, y: 1.5, w: theme.width - 1.64, h: 0.36,
            fontFace: theme.fontBody, fontSize: 12, color: theme.mutedColor, margin: 0,
            fit: 'shrink',
        });
    }
    slide.addShape('line', {
        x: 0.82, y: 7.02, w: theme.width - 1.64, h: 0,
        line: { color: theme.borderColor, width: 0.8 },
    });
    slide.addText(String(spec.slide_index + 1).padStart(2, '0'), {
        x: theme.width - 1.2, y: 7.1, w: 0.38, h: 0.18,
        fontFace: theme.fontBody, fontSize: 8, bold: true,
        color: theme.mutedColor, align: 'right', margin: 0,
    });
}
function addAccentBlock(slide, x, y, w, h, color, transparency = 0) {
    slide.addShape('rect', {
        x, y, w, h,
        line: { color, transparency: 100 },
        fill: { color, transparency },
    });
}
