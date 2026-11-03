import type { FastifyPluginAsync } from "fastify";
import { z } from "zod/v3";
import { DesignError } from "../services/design-core.js";
import { mutateDesign, readDesign } from "../services/design-documents.js";
import {
  runDesignAgentTurn,
  type DesignAgentEvent,
} from "../services/design-agent.js";
import {
  beginDesignAgentTurn,
  checkpointDesignAgent,
  finishDesignAgentTurn,
  listDesignAgentTasks,
} from "../services/design-agent-store.js";
import {findDesignReferences} from '../services/reference-store.js';
import {uploadBriefingImage,readBriefingImage,analyzeBriefingImage} from '../services/design-briefing-store.js';
import {readDesignArtifact} from '../services/design-delivery.js';
import {createProposalPreviews} from '../services/design-proposal-preview.js';

const idSchema = z.string().uuid();
const inputSchema = z
  .object({
    message_id: idSchema,
    message: z.string().trim().min(1).max(8000),
    selection_ids: z.array(z.string().min(1).max(160)).max(100).optional(),
    artboard_id: z.string().min(1).max(160).optional(),
    task_id: idSchema.optional(),
    attachment_ids:z.array(idSchema).max(1).optional(),
    scope:z.enum(['selection','page','document']).optional(),
    proposal_action:z.object({action:z.enum(['approve','revise','discard']),proposal_id:idSchema,revision:z.number().int().positive()}).strict().optional(),
  })
  .strict().refine(value=>!value.proposal_action||!value.attachment_ids?.length,{message:'Envie a referência antes de aprovar a direção.'});
export const designAgentRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", async (request, reply) => {
    if (process.env.DESIGN_STUDIO_ENABLED !== "1")
      return reply.code(503).send({
        error: "DESIGN_STUDIO_DISABLED",
        message: "O novo estúdio ainda não foi habilitado neste ambiente.",
      });
    if (!request.principal)
      return reply
        .code(401)
        .send({
          error: "Unauthorized",
          message: "Entre com uma conta para usar o agente de design.",
        });
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof DesignError)
      return reply
        .code(error.status)
        .send({ error: error.code, message: error.message });
    request.log.error({ err: error }, "Design agent request failed");
    return reply.code(500).send({
      error: "DESIGN_AGENT_FAILED",
      message: "Não foi possível iniciar o agente de design.",
    });
  });
  app.get("/designs/:id/agent/tasks", async (request, reply) => {
    const id = idSchema.safeParse((request.params as any).id);
    if (!id.success)
      return reply
        .code(400)
        .send({ error: "DESIGN_INPUT", message: "Documento inválido." });
    return listDesignAgentTasks(id.data, request.principal!);
  });
  app.get('/designs/:id/exports/:artifactId',async(request,reply)=>{
    const params=z.object({id:idSchema,artifactId:idSchema}).safeParse(request.params);
    if(!params.success)return reply.code(404).send({error:'DESIGN_DELIVERY_MISSING',message:'Arquivo não encontrado.'});
    const result=await readDesignArtifact(params.data.id,request.principal!.id,params.data.artifactId);
    return reply.header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff').header('Content-Disposition',`attachment; filename="${result.item.filename}"`).type(result.item.mime).send(result.data);
  });
  app.post('/designs/:id/agent/attachments',{bodyLimit:3*1024*1024},async(request,reply)=>{
    const id=idSchema.safeParse((request.params as any).id),body=z.object({name:z.string().min(1).max(160),data_url:z.string().max(2800000)}).strict().safeParse(request.body);
    if(!id.success||!body.success)return reply.code(422).send({error:'DESIGN_REFERENCE_IMAGE',message:'Envie uma imagem PNG, JPG ou WebP de até 2 MB.'});
    return {attachment:await uploadBriefingImage(id.data,request.principal!,body.data.name,body.data.data_url)};
  });
  app.get('/designs/:id/agent/attachments/:imageId',async(request,reply)=>{
    const params=z.object({id:idSchema,imageId:idSchema}).safeParse(request.params);
    if(!params.success)return reply.code(400).send({error:'DESIGN_INPUT',message:'Referência inválida.'});
    const image=await readBriefingImage(params.data.id,request.principal!,params.data.imageId);
    return reply.header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff').type(image.mime).send(image.data);
  });
  app.post("/designs/:id/agent/messages", async (request, reply) => {
    const id = idSchema.safeParse((request.params as any).id),
      input = inputSchema.safeParse(request.body);
    if (!id.success || !input.success)
      return reply.code(400).send({
        error: "DESIGN_INPUT",
        message: "Envie uma mensagem e identificadores válidos.",
      });
    const principal = request.principal!;
    const stored = await beginDesignAgentTurn(id.data, principal, input.data);
    let state;
    try {
      state = await readDesign(id.data);
    } catch (error) {
      if (!stored.replay)
        await finishDesignAgentTurn(input.data.message_id, stored.task, {
          status: "failed",
          reply: "Não foi possível abrir o documento.",
          receipts: [],
          error_code: "DESIGN_READ_FAILED",
        });
      throw error;
    }
    reply.hijack();
    const raw = reply.raw,
      controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8 * 60_000);
    const disconnected = () => {
      if (!raw.writableEnded) controller.abort();
    };
    raw.on("close", disconnected);
    raw.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    const emit = (event: DesignAgentEvent, value: unknown) => {
      if (!raw.destroyed && !raw.writableEnded)
        raw.write(`event: ${event}\ndata: ${JSON.stringify(value)}\n\n`);
    };
    const heartbeat = setInterval(() => {
      if (!raw.destroyed && !raw.writableEnded) raw.write(": ping\n\n");
    }, 15000);
    let status = stored.task.status;
    try {
      emit("task", stored.task);
      emit("document", state);
      if (stored.replay) {
        status = stored.replay.status as typeof status;
        emit("message", { text: stored.replay.reply, replayed: true });
        if (stored.replay.error_code)
          emit("error", {
            code: stored.replay.error_code,
            message: stored.replay.reply,
          });
      } else {
        const outcome = await runDesignAgentTurn(
          {
            input: input.data,
            principal,
            state,
            task: stored.task,
            history: stored.history,
            signal: controller.signal,
            emit,
          },
          {
            mutate: (change, signal) =>
              mutateDesign(id.data, principal, change, signal),
            checkpoint: (task, receipts) =>
              checkpointDesignAgent(input.data.message_id, task, receipts),
            references:process.env.DESIGN_REFERENCES_ENABLED==='1'?findDesignReferences:undefined,
            visualReference:(imageId,signal)=>analyzeBriefingImage(id.data,principal,imageId,input.data.message_id,signal),
            previewProposal:(document,boards,signal)=>createProposalPreviews(document,principal.id,input.data.message_id,boards,signal),
            exportDesign:async body=>{
              if(controller.signal.aborted)throw new DesignError(499,'DESIGN_CANCELLED','Exportação interrompida.');
              const response=await app.inject({method:'POST',url:`/api/v1/designs/${id.data}/export`,headers:{authorization:String(request.headers.authorization??''),'content-type':'application/json'},payload:JSON.stringify(body)});
              if(response.statusCode>=400){const error=response.json();throw new DesignError(response.statusCode,String(error.error??'DESIGN_EXPORT_FAILED'),String(error.message??'Não foi possível exportar.'));}
              return {data:response.rawPayload,receipt:String(response.headers['x-outdeck-export-receipt']??'')};
            },
            media: async (method, path, body) => {
              if (controller.signal.aborted)
                throw new DesignError(
                  499,
                  "DESIGN_CANCELLED",
                  "Pedido interrompido.",
                );
              const response = await app.inject({
                method,
                url: path,
                headers: {
                  authorization: String(request.headers.authorization ?? ""),
                  ...(body ? { "content-type": "application/json" } : {}),
                },
                payload: body === undefined ? undefined : JSON.stringify(body),
              });
              const result = response.json();
              if (response.statusCode >= 400)
                throw new DesignError(
                  response.statusCode,
                  String(result.error ?? "DESIGN_MEDIA_FAILED"),
                  String(
                    result.message ??
                      "A biblioteca de imagens não concluiu o pedido.",
                  ),
                );
              return result;
            },
          },
        );
        status = outcome.status;
        await finishDesignAgentTurn(
          input.data.message_id,
          stored.task,
          outcome,
        );
      }
    } catch (error) {
      request.log.error({ err: error }, "Design agent stream failed");
      status = "failed";
      emit("error", {
        code: "DESIGN_AGENT_PERSISTENCE",
        message:
          "A conexão da tarefa foi interrompida. Reabra o documento para conferir as etapas confirmadas.",
      });
    } finally {
      clearInterval(heartbeat);
      clearTimeout(timeout);
      raw.off("close", disconnected);
      emit("done", { task_id: stored.task.id, status });
      if (!raw.destroyed) raw.end();
    }
  });
};
