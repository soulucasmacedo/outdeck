"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderStatHighlightSlide = renderStatHighlightSlide;
const shared_1 = require("./shared");
function readMetrics(content) {
    if (Array.isArray(content.metrics)) {
        return content.metrics.slice(0, 4).map((item) => ({
            value: (0, shared_1.asText)(item?.value, '—'),
            label: (0, shared_1.asText)(item?.label, (0, shared_1.asText)(item?.name, 'Indicador')),
            detail: (0, shared_1.asText)(item?.detail),
            delta: (0, shared_1.asText)(item?.delta),
        }));
    }
    return [{
            value: (0, shared_1.asText)(content.metric, (0, shared_1.asText)(content.value, '—')),
            label: (0, shared_1.asText)(content.label, (0, shared_1.asText)(content.unit, 'Indicador principal')),
            detail: (0, shared_1.asText)(content.detail, (0, shared_1.asText)(content.context)),
            delta: (0, shared_1.asText)(content.delta),
        }];
}
function renderStatHighlightSlide(slide, spec, theme) {
    (0, shared_1.addContentHeader)(slide, spec, theme);
    const metrics = readMetrics(spec.structured_content || {});
    if (!metrics.length || metrics.some((metric) => !metric.value || metric.value === '—')) {
        throw new Error(`Slide ${spec.slide_index}: stat_highlight requires a numeric or textual metric value`);
    }
    const count = metrics.length;
    const gap = 0.2;
    const columns = count === 1 ? 1 : 2;
    const rows = Math.ceil(count / columns);
    const cardW = (theme.width - 1.64 - gap * (columns - 1)) / columns;
    const cardH = (4.38 - gap * (rows - 1)) / rows;
    metrics.forEach((metric, index) => {
        const x = 0.82 + (index % columns) * (cardW + gap);
        const y = 2.08 + Math.floor(index / columns) * (cardH + gap);
        slide.addShape('roundRect', {
            x, y, w: cardW, h: cardH, rectRadius: 0.08,
            fill: { color: theme.surfaceColor }, line: { color: theme.borderColor, width: 0.7 },
        });
        slide.addShape('rect', {
            x, y, w: 0.09, h: cardH,
            fill: { color: index % 2 === 0 ? theme.secondaryColor : theme.accentColor },
            line: { color: index % 2 === 0 ? theme.secondaryColor : theme.accentColor, transparency: 100 },
        });
        slide.addText(metric.value, {
            x: x + 0.35, y: y + 0.34, w: cardW - 0.72, h: cardH > 2.1 ? 0.94 : 0.62,
            fontFace: theme.fontHeader, fontSize: count === 1 ? 66 : 43, bold: true,
            color: theme.textColor, margin: 0, fit: 'shrink',
        });
        slide.addText(metric.label, {
            x: x + 0.38, y: y + (cardH > 2.1 ? 1.42 : 1.05), w: cardW - 0.78, h: 0.4,
            fontFace: theme.fontHeader, fontSize: 17, bold: true,
            color: theme.secondaryColor, margin: 0, fit: 'shrink',
        });
        if (metric.detail) {
            slide.addText(metric.detail, {
                x: x + 0.38, y: y + (cardH > 2.1 ? 1.95 : 1.48), w: cardW - 0.78,
                h: Math.max(0.32, cardH - (cardH > 2.1 ? 2.34 : 1.82)),
                fontFace: theme.fontBody, fontSize: 12, color: theme.mutedColor,
                margin: 0, fit: 'shrink', valign: 'top',
            });
        }
        if (metric.delta) {
            slide.addText(metric.delta, {
                x: x + cardW - 1.62, y: y + 0.35, w: 1.25, h: 0.26,
                fontFace: theme.fontBody, fontSize: 10, bold: true,
                color: theme.secondaryColor, align: 'right', margin: 0, fit: 'shrink',
            });
        }
    });
}
