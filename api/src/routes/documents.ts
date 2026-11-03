import * as fs from 'node:fs';
import { icons } from '@phosphor-icons/core';
import { FastifyInstance, FastifyPluginAsync, FastifyReply } from 'fastify';
import { z } from 'zod/v3';
import { AgentEvent, chatHistory, runAgentTurn } from '../services/agent.js';
import { applyToDocument, documentHistory, DocumentError, loadDocument, redoDocument, startExport, undoDocument } from '../services/documents.js';

const IdParams = z.object({ id: z.string().uuid({ message: 'ID de apresentação inválido.' }) });
const OpsBody = z.object({
  base_version: z.number().int().min(0),
  operation_id: z.string().uuid().optional(),
  summary: z.string().max(200).optional(),
  commands: z.array(z.object({ type: z.string().min(1).max(60), args: z.record(z.any()).default({}) })).min(1).max(200),
});
const ChatBody = z.object({
  message: z.string().trim().min(1, 'Escreva uma mensagem.').max(8000),
  session_id: z.string().uuid().optional(),
  focus_slide_id: z.string().max(80).optional(),
  selected_element_id: z.string().max(80).optional(),
  plan_id: z.string().uuid().optional(),
  mode: z.enum(['auto','discuss']).default('auto'),
});
const PHOSPHOR_NAMES = new Set<string>(icons.map((icon) => icon.name));
const PHOSPHOR_VARIANTS = new Set(['thin', 'light', 'regular', 'bold', 'fill', 'duotone']);
const HEX = /^[0-9A-Fa-f]{6}$/;

function sendError(reply: FastifyReply, err: unknown) {
  if (err instanceof DocumentError) return reply.code(err.statusCode).send({ error: err.code, message: err.message, ...(err.details ?? {}) });
  throw err;
}

function parseId(params: unknown, reply: FastifyReply): string | null {
  const parsed = IdParams.safeParse(params);
  if (!parsed.success) { reply.code(400).send({ error: 'INVALID_ID', message: parsed.error.issues[0]?.message }); return null; }
  return parsed.data.id;
}

/** Phosphor SVG recolored like the processor does, so the canvas matches the export. */
function phosphorSvg(name: string, variant: string, primary: string, secondary: string): string {
  const file = variant === 'regular' ? `${name}.svg` : `${name}-${variant}.svg`;
  const svg = fs.readFileSync(require.resolve(`@phosphor-icons/core/assets/${variant}/${file}`), 'utf8').replace(/fill="currentColor"/gi, `fill="#${primary}"`);
  return svg.replace(/<(path|circle|rect|ellipse|line|polyline|polygon)\b([^>]*)>/gi, (_match, tag: string, rawAttributes: string) => {
    const duotoneLayer = variant === 'duotone' && /\bopacity="0\.2"/.test(rawAttributes);
    const selfClosing = /\/\s*$/.test(rawAttributes);
    let attributes = rawAttributes.replace(/\/\s*$/, '').replace(/\sfill="[^"]*"/gi, '');
    if (duotoneLayer) attributes = attributes.replace(/\bopacity="0\.2"/, 'opacity="0.58"');
    return `<${tag}${attributes} fill="#${duotoneLayer ? secondary : primary}"${selfClosing ? ' /' : ''}>`;
  });
}

export const documentRoutes: FastifyPluginAsync = async (fastify: FastifyInstance) => {
  fastify.get('/presentations/:id/document', async (request, reply) => {
    const id = parseId(request.params, reply); if (!id) return;
    try { return { status: 'ready', ...(await loadDocument(id, request.principal?.id)) }; } catch (err) {
      // A deck still being created is a normal state for the studio, not an error.
      if (err instanceof DocumentError && err.code === 'NO_REVISION') return { status: 'empty', message: err.message };
      return sendError(reply, err);
    }
  });

  fastify.post('/presentations/:id/document/ops', async (request, reply) => {
    const id = parseId(request.params, reply); if (!id) return;
    const body = OpsBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: 'INVALID_OPS', message: body.error.issues[0]?.message });
    try {
      return await applyToDocument(id, {
        commands: body.data.commands, actor: 'user', actorId: request.principal?.id,
        baseVersion: body.data.base_version, summary: body.data.summary ?? body.data.commands.map((c) => c.type).join(', '),
        requestId: body.data.operation_id,
      });
    } catch (err) { return sendError(reply, err); }
  });

  fastify.post('/presentations/:id/document/undo', async (request, reply) => {
    const id = parseId(request.params, reply); if (!id) return;
    try { return await undoDocument(id, request.principal?.id); } catch (err) { return sendError(reply, err); }
  });

  fastify.post('/presentations/:id/document/redo', async (request, reply) => {
    const id = parseId(request.params, reply); if (!id) return;
    try { return await redoDocument(id, request.principal?.id); } catch (err) { return sendError(reply, err); }
  });

  fastify.get('/presentations/:id/document/history', async (request, reply) => {
    const id = parseId(request.params, reply); if (!id) return;
    return { items: await documentHistory(id) };
  });

  fastify.post('/presentations/:id/document/export', async (request, reply) => {
    const id = parseId(request.params, reply); if (!id) return;
    const body = z.object({ base_version: z.number().int().min(0).optional() }).safeParse(request.body ?? {});
    if (!body.success) return reply.code(400).send({ error: 'INVALID_VERSION', message: 'Informe uma versão válida.' });
    try { return reply.code(202).send(await startExport(fastify, id, request.principal!.id, body.data.base_version)); } catch (err) { return sendError(reply, err); }
  });

  fastify.get('/presentations/:id/chat', async (request, reply) => {
    const id = parseId(request.params, reply); if (!id) return;
    return chatHistory(id);
  });

  // Public reply deltas and activities stream while commands stay server-side until validated.
  fastify.post('/presentations/:id/chat', async (request, reply) => {
    const id = parseId(request.params, reply); if (!id) return;
    const body = ChatBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: 'INVALID_MESSAGE', message: body.error.issues[0]?.message });
    const exists = await loadDocument(id, request.principal?.id).then(() => true).catch((err) => !(err instanceof DocumentError && err.code === 'PRESENTATION_NOT_FOUND'));
    if (!exists) return reply.code(404).send({ error: 'PRESENTATION_NOT_FOUND', message: 'Apresentação não encontrada.' });

    reply.hijack();
    const raw = reply.raw;
    const controller = new AbortController();
    const disconnected = () => { if (!raw.writableEnded) controller.abort(); };
    raw.on('close',disconnected);
    raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const emit = (event: AgentEvent, data: unknown) => { if (!raw.writableEnded && !raw.destroyed) raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
    const heartbeat = setInterval(() => { if (!raw.writableEnded && !raw.destroyed) raw.write(': ping\n\n'); }, 15000);
    try {
      await runAgentTurn({
        fastify, presentationId: id, sessionId: body.data.session_id, message: body.data.message, principal: request.principal!,
        authorization: String(request.headers.authorization ?? ''), focusSlideId: body.data.focus_slide_id,
        selectedElementId: body.data.selected_element_id, emit,
        planId: body.data.plan_id,
        mode:body.data.mode,signal:controller.signal,
      });
    } catch (err) {
      request.log.error({ err }, 'Chat stream failed');
      emit('error', { message: 'O agente encontrou um erro inesperado.' });
    } finally {
      clearInterval(heartbeat);
      raw.off('close',disconnected);
      emit('done', {});
      if (!raw.destroyed) raw.end();
    }
  });

  // Chart preview for the canvas: the processor renders the same PNG it embeds in PPTX/PDF.
  fastify.post('/design/chart', async (request, reply) => {
    const processorUrl = process.env.PROCESSOR_URL?.replace(/\/$/, '');
    const body = request.body as { element?: unknown; theme_config?: unknown } | undefined;
    if (!processorUrl || !process.env.PROCESSOR_TOKEN) return reply.code(503).send({ error: 'PROCESSOR_NOT_CONFIGURED', message: 'O desenho de gráficos não está configurado.' });
    if (!body?.element || typeof body.element !== 'object') return reply.code(400).send({ error: 'INVALID_CHART', message: 'Envie o elemento do gráfico.' });
    try {
      const upstream = await fetch(`${processorUrl}/api/v1/charts/render`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.PROCESSOR_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ element: body.element, theme_config: body.theme_config ?? {} }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!upstream.ok) {
        const error = await upstream.json().catch(() => ({})) as { error?: { message?: string } };
        return reply.code(upstream.status === 422 ? 422 : 502).send({ error: 'CHART_FAILED', message: error.error?.message ?? 'Não foi possível desenhar o gráfico.' });
      }
      return reply.header('Content-Type', 'image/png').header('Cache-Control', 'private, max-age=86400').send(Buffer.from(await upstream.arrayBuffer()));
    } catch (err) {
      request.log.warn({ err }, 'Chart preview failed');
      return reply.code(502).send({ error: 'CHART_FAILED', message: 'Não foi possível desenhar o gráfico.' });
    }
  });

  fastify.get('/design/svg', async (request, reply) => {
    const { asset_id: assetId = '', variant = 'duotone', color = '', secondary = '' } = request.query as Record<string, string>;
    const name = assetId.startsWith('phosphor:') ? assetId.slice('phosphor:'.length) : '';
    if (!PHOSPHOR_NAMES.has(name) || !PHOSPHOR_VARIANTS.has(variant)) return reply.code(404).send({ error: 'NOT_FOUND', message: 'Ícone indisponível no canvas.' });
    const primary = HEX.test(color) ? color : '382824';
    const svg = phosphorSvg(name, variant, primary, HEX.test(secondary) ? secondary : primary);
    return reply.header('Content-Type', 'image/svg+xml').header('Cache-Control', 'private, max-age=86400').send(svg);
  });
};
