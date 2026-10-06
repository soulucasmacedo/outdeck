import { Router, Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { RenderRequestSchema } from '../schemas/render.schema';
import { renderService } from '../services/render.service';

export const renderRouter = Router();

/**
 * Main Presentation Deck Render Endpoint
 * POST /api/v1/render
 */
renderRouter.post('/render', async (req: Request, res: Response, next: NextFunction) => {
  try {
    // 1. Validate payload against Zod schema
    const parseResult = RenderRequestSchema.safeParse(req.body);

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
    const result = await renderService.renderDeck(parseResult.data);

    // 3. Return manifest
    return res.status(200).json(result);
  } catch (err: any) {
    console.error('[RenderRouter] Error processing render request:', err);
    return res.status(500).json({
      error: {
        code: 'PPTX_RENDER_FAILED',
        message: err.message || 'Internal rendering error',
      },
    });
  }
});
