"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderRouter = void 0;
const express_1 = require("express");
const render_schema_1 = require("../schemas/render.schema");
const render_service_1 = require("../services/render.service");
exports.renderRouter = (0, express_1.Router)();
/**
 * Main Presentation Deck Render Endpoint
 * POST /api/v1/render
 */
exports.renderRouter.post('/render', async (req, res, next) => {
    try {
        // 1. Validate payload against Zod schema
        const parseResult = render_schema_1.RenderRequestSchema.safeParse(req.body);
        if (!parseResult.success) {
            const formattedErrors = parseResult.error.format();
            return res.status(422).json({
                error: {
                    code: 'VALIDATION_FAILED',
                    message: 'Invalid render request payload',
                    details: formattedErrors,
                },
            });
        }
        // 2. Execute rendering pipeline
        const result = await render_service_1.renderService.renderDeck(parseResult.data);
        // 3. Return manifest
        return res.status(200).json(result);
    }
    catch (err) {
        console.error('[RenderRouter] Error processing render request:', err);
        return res.status(500).json({
            error: {
                code: 'PPTX_RENDER_FAILED',
                message: err.message || 'Internal rendering error',
            },
        });
    }
});
