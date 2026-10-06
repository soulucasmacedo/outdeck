"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createPresentationDeck = createPresentationDeck;
const pptxgenjs_1 = __importDefault(require("pptxgenjs"));
const theme_1 = require("./theme");
const title_slide_1 = require("./layouts/title-slide");
const bullet_points_1 = require("./layouts/bullet-points");
const two_columns_1 = require("./layouts/two-columns");
const stat_highlight_1 = require("./layouts/stat-highlight");
const quote_1 = require("./layouts/quote");
const table_grid_1 = require("./layouts/table-grid");
const closing_slide_1 = require("./layouts/closing-slide");
/**
 * Builds a complete native PowerPoint deck from structured slide specs.
 */
async function createPresentationDeck(request, outputPath) {
    const pres = new pptxgenjs_1.default();
    const theme = (0, theme_1.normalizeTheme)(request.theme_config);
    // Set Presentation Properties
    pres.title = request.presentation_title;
    pres.author = 'OutDeck';
    pres.company = 'OutDeck';
    pres.layout = theme.aspectRatio === '4:3' ? 'LAYOUT_4x3' : 'LAYOUT_WIDE';
    // Sort slides by index to guarantee correct slide sequence
    const sortedSlides = [...request.slides].sort((a, b) => a.slide_index - b.slide_index);
    for (const slideSpec of sortedSlides) {
        const slide = pres.addSlide();
        switch (slideSpec.layout_type) {
            case 'title_slide':
                (0, title_slide_1.renderTitleSlide)(slide, slideSpec, theme);
                break;
            case 'bullet_points':
                (0, bullet_points_1.renderBulletPointsSlide)(slide, slideSpec, theme);
                break;
            case 'two_columns':
                (0, two_columns_1.renderTwoColumnsSlide)(slide, slideSpec, theme);
                break;
            case 'stat_highlight':
                (0, stat_highlight_1.renderStatHighlightSlide)(slide, slideSpec, theme);
                break;
            case 'quote':
                (0, quote_1.renderQuoteSlide)(slide, slideSpec, theme);
                break;
            case 'table_grid':
                (0, table_grid_1.renderTableGridSlide)(slide, slideSpec, theme);
                break;
            case 'closing_slide':
                (0, closing_slide_1.renderClosingSlide)(slide, slideSpec, theme);
                break;
            default:
                // Graceful fallback for unrecognized layouts
                (0, bullet_points_1.renderBulletPointsSlide)(slide, slideSpec, theme);
                break;
        }
        // Attach speaker notes if present
        if (slideSpec.speaker_notes) {
            slide.addNotes(slideSpec.speaker_notes);
        }
    }
    // Write file to scratch path
    await pres.writeFile({ fileName: outputPath });
}
