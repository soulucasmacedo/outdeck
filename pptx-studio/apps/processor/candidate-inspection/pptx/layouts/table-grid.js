"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderTableGridSlide = renderTableGridSlide;
const shared_1 = require("./shared");
function cell(value) {
    return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}
function renderTableGridSlide(slide, spec, theme) {
    (0, shared_1.addContentHeader)(slide, spec, theme);
    const content = spec.structured_content || {};
    const headers = Array.isArray(content.columns) ? content.columns.map(cell).filter(Boolean).slice(0, 4) : [];
    const rows = Array.isArray(content.rows) ? content.rows.slice(0, 5) : [];
    const normalizedRows = rows.map((row) => {
        if (Array.isArray(row))
            return row.slice(0, headers.length || 4).map(cell);
        if (row && typeof row === 'object')
            return (headers.length ? headers : Object.keys(row)).map((key) => cell(row[key]));
        return [cell(row)];
    });
    const cols = Math.max(2, headers.length || normalizedRows.reduce((max, row) => Math.max(max, row.length), 0) || 2);
    const normalizedHeaders = headers.length ? headers : Array.from({ length: cols }, (_, i) => `Campo ${i + 1}`);
    if (!normalizedRows.length)
        throw new Error(`Slide ${spec.slide_index}: table_grid requires structured_content.rows`);
    const x = 0.82;
    const y = 2.12;
    const width = theme.width - 1.64;
    const rowHeight = Math.min(0.72, 4.3 / (normalizedRows.length + 1));
    const colWidth = width / cols;
    normalizedHeaders.slice(0, cols).forEach((header, colIndex) => {
        const cx = x + colIndex * colWidth;
        slide.addShape('rect', {
            x: cx, y, w: colWidth - 0.04, h: rowHeight - 0.04,
            fill: { color: theme.primaryColor }, line: { color: theme.primaryColor, transparency: 100 },
        });
        slide.addText(header, {
            x: cx + 0.16, y: y + 0.08, w: colWidth - 0.34, h: rowHeight - 0.2,
            fontFace: theme.fontBody, fontSize: 11, bold: true,
            color: 'FFFFFF', margin: 0, valign: 'middle', fit: 'shrink',
        });
    });
    normalizedRows.forEach((row, rowIndex) => {
        for (let colIndex = 0; colIndex < cols; colIndex++) {
            const cx = x + colIndex * colWidth;
            const cy = y + (rowIndex + 1) * rowHeight;
            const fill = rowIndex % 2 === 0 ? theme.surfaceColor : theme.backgroundColor;
            slide.addShape('rect', {
                x: cx, y: cy, w: colWidth - 0.04, h: rowHeight - 0.04,
                fill: { color: fill }, line: { color: theme.borderColor, width: 0.55 },
            });
            slide.addText((0, shared_1.asText)(row[colIndex], '—'), {
                x: cx + 0.16, y: cy + 0.07, w: colWidth - 0.34, h: rowHeight - 0.18,
                fontFace: theme.fontBody, fontSize: 11, color: theme.textColor,
                margin: 0, valign: 'middle', fit: 'shrink',
            });
        }
    });
}
