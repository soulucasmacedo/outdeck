"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderTwoColumnsSlide = renderTwoColumnsSlide;
const shared_1 = require("./shared");
function renderColumn(slide, x, w, index, heading, bullets, theme) {
    const color = index === 0 ? theme.secondaryColor : theme.accentColor;
    slide.addShape('roundRect', {
        x, y: 2.14, w, h: 4.52, rectRadius: 0.08,
        fill: { color: theme.surfaceColor }, line: { color: theme.borderColor, width: 0.75 },
    });
    slide.addShape('rect', {
        x, y: 2.14, w, h: 0.1,
        fill: { color }, line: { color, transparency: 100 },
    });
    slide.addText(String(index + 1).padStart(2, '0'), {
        x: x + 0.3, y: 2.48, w: 0.8, h: 0.62,
        fontFace: theme.fontHeader, fontSize: 30, bold: true,
        color, margin: 0,
    });
    slide.addText(heading, {
        x: x + 1.28, y: 2.53, w: w - 1.58, h: 0.56,
        fontFace: theme.fontHeader, fontSize: 19, bold: true,
        color: theme.textColor, margin: 0, valign: 'middle', fit: 'shrink',
    });
    slide.addShape('line', {
        x: x + 0.3, y: 3.34, w: w - 0.6, h: 0,
        line: { color: theme.borderColor, width: 0.8 },
    });
    const rowHeight = Math.min(0.82, 3.02 / Math.max(bullets.length, 1));
    bullets.forEach((bullet, bulletIndex) => {
        const y = 3.57 + bulletIndex * rowHeight;
        slide.addShape('ellipse', {
            x: x + 0.34, y: y + 0.13, w: 0.12, h: 0.12,
            fill: { color }, line: { color, transparency: 100 },
        });
        slide.addText(bullet, {
            x: x + 0.62, y, w: w - 0.95, h: rowHeight - 0.05,
            fontFace: theme.fontBody, fontSize: bullet.length > 82 ? 13 : 15,
            color: theme.textColor, valign: 'middle', margin: 0, fit: 'shrink',
        });
    });
}
function renderTwoColumnsSlide(slide, spec, theme) {
    (0, shared_1.addContentHeader)(slide, spec, theme);
    const left = spec.structured_content?.left_column || {};
    const right = spec.structured_content?.right_column || {};
    const leftHeading = (0, shared_1.asText)(left.heading, 'Ponto de partida');
    const rightHeading = (0, shared_1.asText)(right.heading, 'Oportunidade');
    const leftBullets = (0, shared_1.asTextList)(left.bullets);
    const rightBullets = (0, shared_1.asTextList)(right.bullets);
    if (!leftBullets.length || !rightBullets.length)
        throw new Error(`Slide ${spec.slide_index}: two_columns requires both columns`);
    const gap = 0.28;
    const w = (theme.width - 1.64 - gap) / 2;
    renderColumn(slide, 0.82, w, 0, leftHeading, leftBullets, theme);
    renderColumn(slide, 0.82 + w + gap, w, 1, rightHeading, rightBullets, theme);
}
