"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderBulletPointsSlide = renderBulletPointsSlide;
const shared_1 = require("./shared");
function renderBulletPointsSlide(slide, spec, theme) {
    (0, shared_1.addContentHeader)(slide, spec, theme);
    const bullets = (0, shared_1.asTextList)(spec.structured_content?.bullets);
    if (!bullets.length)
        throw new Error(`Slide ${spec.slide_index}: bullet_points requires structured_content.bullets`);
    const twoColumn = bullets.length > 4;
    const columns = twoColumn ? [bullets.filter((_, index) => index % 2 === 0), bullets.filter((_, index) => index % 2 === 1)] : [bullets];
    const left = 0.82;
    const gap = 0.25;
    const cardWidth = twoColumn ? (theme.width - 1.64 - gap) / 2 : theme.width - 1.64;
    const top = 2.08;
    const availableHeight = 4.72;
    columns.forEach((items, columnIndex) => {
        const x = left + columnIndex * (cardWidth + gap);
        const rowHeight = Math.min(1.22, availableHeight / Math.max(items.length, 1));
        items.forEach((item, index) => {
            const y = top + index * rowHeight;
            const ordinal = String((twoColumn ? columnIndex * 4 : 0) + index + 1).padStart(2, '0');
            const fill = theme.isDark ? theme.surfaceColor : theme.surfaceColor;
            slide.addShape('roundRect', {
                x, y, w: cardWidth, h: rowHeight - 0.13, rectRadius: 0.08,
                fill: { color: fill }, line: { color: theme.borderColor, width: 0.65 },
            });
            (0, shared_1.addAccentBlock)(slide, x + 0.12, y + 0.14, 0.05, rowHeight - 0.42, index % 2 === 0 ? theme.secondaryColor : theme.accentColor);
            slide.addText(ordinal, {
                x: x + 0.32, y: y + 0.22, w: 0.52, h: 0.32,
                fontFace: theme.fontBody, fontSize: 10, bold: true,
                color: index % 2 === 0 ? theme.secondaryColor : theme.primaryColor, margin: 0,
            });
            const fontSize = item.length > 110 ? 13 : item.length > 72 ? 15 : items.length > 4 ? 16 : 18;
            slide.addText(item, {
                x: x + 0.92, y: y + 0.12, w: cardWidth - 1.16, h: rowHeight - 0.36,
                fontFace: theme.fontBody, fontSize, bold: false,
                color: theme.textColor, valign: 'middle', margin: 0, breakLine: false, fit: 'shrink',
            });
        });
    });
}
