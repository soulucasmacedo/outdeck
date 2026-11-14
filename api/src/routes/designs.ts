import { randomUUID } from "node:crypto";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod/v3";
import { migrateDeckV2 } from "@outdeck/design-model";
import { query } from "../db/index.js";
import {
  createDesign,
  mutateDesign,
  readDesign,
} from "../services/design-documents.js";
import { designCore, DesignError } from "../services/design-core.js";
import { loadDocument, DocumentError } from "../services/documents.js";
import {planNativeDesignTool} from '../services/design-native-tools.js';

const Id = z.string().uuid();
const Body = z
  .object({
    operation_id: z.string().uuid(),
    base_version: z.number().int().min(0),
    operations: z.array(z.record(z.unknown())).min(1).max(500),
    summary: z.string().max(200).optional(),
  })
  .strict();
export const designRoutes: FastifyPluginAsync = async (app) => {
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
          message: "Entre com uma conta para usar o Design Studio.",
        });
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof DocumentError)
      return reply
        .code(error.statusCode)
        .send({ error: error.code, message: error.message });
    if (error instanceof DesignError)
      return reply
        .code(error.status)
        .send({ error: error.code, message: error.message });
    request.log.error({ err: error }, "Design request failed");
    return reply.code(500).send({
      error: "DESIGN_FAILED",
      message: "Não foi possível concluir a operação de design.",
    });
  });
  app.get("/designs/capabilities", async () =>
    designCore({ action: "capabilities" }),
  );
  app.get("/designs", async () => {
    const rows = await query(
      "SELECT id,document->>'title' AS title,version,project_id,updated_at,jsonb_array_length(document->'artboards') AS artboard_count FROM design_documents ORDER BY updated_at DESC LIMIT 100",
    );
    return { items: rows.rows };
  });
  app.post("/designs", async (request, reply) => {
    const body = z
      .object({
        title: z.string().trim().max(200).default("Novo design"),
        project_id: z.string().uuid().optional(),
      })
      .strict()
      .safeParse(request.body ?? {});
    if (!body.success)
      return reply.code(400).send({
        error: "DESIGN_INPUT",
        message: "Informe um título e um projeto válidos.",
      });
    return reply
      .code(201)
      .send(
        await createDesign(
          request.principal!,
          body.data.title,
          body.data.project_id,
        ),
      );
  });
  app.post("/designs/import-presentation/:id", async (request, reply) => {
    const id = Id.safeParse((request.params as any).id);
    if (!id.success)
      return reply
        .code(400)
        .send({ error: "DESIGN_INPUT", message: "Apresentação inválida." });
    const source = await loadDocument(id.data, request.principal!.id);
    const migrated = migrateDeckV2(source.deck, { id: randomUUID() });
    return reply
      .code(201)
      .send(
        await createDesign(
          request.principal!,
          source.deck.title,
          undefined,
          migrated.document,
        ),
      );
  });
  app.post("/designs/import", async (request, reply) => {
    const body = z
      .object({ document: z.record(z.unknown()) })
      .strict()
      .safeParse(request.body);
    if (!body.success)
      return reply.code(400).send({
        error: "DESIGN_INPUT",
        message: "Escolha um projeto OutDeck válido.",
      });
    const validated = await designCore({
      action: "validate",
      document: body.data.document,
    });
    if (!validated.document)
      throw new DesignError(
        422,
        "DESIGN_INPUT",
        "O projeto não contém um documento válido.",
      );
    return reply
      .code(201)
      .send(
        await createDesign(
          request.principal!,
          validated.document.title,
          undefined,
          validated.document,
        ),
      );
  });
  app.get("/designs/:id", async (request, reply) => {
    const id = Id.safeParse((request.params as any).id);
    if (!id.success)
      return reply
        .code(400)
        .send({ error: "DESIGN_INPUT", message: "Documento inválido." });
    return readDesign(id.data);
  });
  app.post('/designs/:id/tools/plan',async(request,reply)=>{
    const id=Id.safeParse((request.params as any).id),body=z.object({base_version:z.number().int().min(0),tool:z.record(z.unknown())}).strict().safeParse(request.body);
    if(!id.success||!body.success)return reply.code(400).send({error:'DESIGN_TOOL_INPUT',message:'Ferramenta ou versão inválida.'});
    if(request.principal!.role==='viewer')throw new DesignError(403,'DESIGN_FORBIDDEN','Seu acesso permite somente leitura.');
    const state=await readDesign(id.data);if(state.document.version!==body.data.base_version)throw new DesignError(409,'DESIGN_VERSION_CONFLICT','O documento mudou. Aplique a ferramenta novamente na versão atual.');
    return{...await planNativeDesignTool(state.document,body.data.tool),base_version:state.document.version};
  });
  app.post("/designs/:id/ops", async (request, reply) => {
    const id = Id.safeParse((request.params as any).id),
      body = Body.safeParse(request.body);
    if (!id.success || !body.success)
      return reply.code(400).send({
        error: "DESIGN_INPUT",
        message: "Operação ou versão inválida.",
      });
    return mutateDesign(
      id.data,
      request.principal!,
      body.data as Parameters<typeof mutateDesign>[2],
    );
  });
  app.post("/designs/:id/chart", async (request, reply) => {
    const id = Id.safeParse((request.params as any).id);
    const body = z
      .object({
        operation_id: Id,
        base_version: z.number().int().min(0),
        artboard_id: z.string(),
        chart_type: z.enum(["bar", "line", "pie"]),
        dataset: z.record(z.unknown()),
        frame: z.object({
          x: z.number(),
          y: z.number(),
          w: z.number().positive(),
          h: z.number().positive(),
        }),
        title: z.string().max(200).default(""),
      })
      .strict()
      .safeParse(request.body);
    if (!id.success || !body.success)
      return reply.code(400).send({
        error: "DESIGN_INPUT",
        message: "Dados do gráfico inválidos.",
      });
    const state = await readDesign(id.data);
    const { operation_id, base_version, ...chart } = body.data;
    const result = await designCore({
      action: "chart",
      document: state.document,
      ...chart,
    });
    return mutateDesign(id.data, request.principal!, {
      operation_id,
      base_version,
      operations: result.operations,
      summary: "Inserir gráfico",
    });
  });
  for (const history of ["undo", "redo"] as const)
    app.post(`/designs/:id/${history}`, async (request, reply) => {
      const id = Id.safeParse((request.params as any).id);
      const body = z
        .object({
          operation_id: z.string().uuid(),
          base_version: z.number().int().min(0),
        })
        .strict()
        .safeParse(request.body);
      if (!id.success || !body.success)
        return reply.code(400).send({
          error: "DESIGN_INPUT",
          message: "Operação ou versão inválida.",
        });
      return mutateDesign(id.data, request.principal!, {
        ...body.data,
        history,
      });
    });
};
