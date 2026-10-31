import { Router, Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { ChartElementSchema, RenderRequestSchema, ThemeConfigSchema } from '../schemas/render.schema';
import { normalizeTheme } from '../pptx/theme';
import { renderChartPng } from '../pptx/visuals/echarts-visual';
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

/**
 * Chart preview for the studio canvas: the exact PNG that the export embeds.
 * POST /api/v1/charts/render  { element, theme_config }
 */
renderRouter.post('/charts/render', async (req: Request, res: Response) => {
  const element = ChartElementSchema.safeParse(req.body?.element);
  if (!element.success) {
    const issue = element.error.issues[0];
    return res.status(422).json({ error: { code: 'INVALID_CHART', message: `${issue?.path.join('.') || 'chart'}: ${issue?.message}` } });
  }
  try {
    const rawTheme = (req.body?.theme_config ?? {}) as Record<string, unknown>;
    const theme = normalizeTheme(ThemeConfigSchema.passthrough().parse(rawTheme));
    theme.raw = rawTheme;
    const { width, height } = element.data.frame;
    const png = await renderChartPng(element.data, theme, rawTheme, width * theme.width, height * theme.height);
    return res.status(200).type('image/png').set('Cache-Control', 'private, max-age=86400').send(png);
  } catch (err: any) {
    console.error('[ChartPreview] failed:', err);
    return res.status(500).json({ error: { code: 'CHART_RENDER_FAILED', message: 'Não foi possível desenhar o gráfico.' } });
  }
});
