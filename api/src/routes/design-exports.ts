import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod/v3";
import { readDesign } from "../services/design-documents.js";
import {
  designBinary,
  DesignError,
  runDesignProcess,
} from "../services/design-core.js";
import { loadDesignResources } from "../services/design-resources.js";

const ExportBody = z
  .object({
    format: z.enum([
      "png",
      "jpeg",
      "jpg",
      "webp",
      "svg",
      "pdf",
      "pptx",
      "outdeck",
    ]),
    source_version: z.number().int().min(0).optional(),
    artboard_ids: z.array(z.string().min(1).max(120)).max(500).optional(),
    scale: z.number().finite().min(0.1).max(8).optional(),
    quality: z.number().int().min(1).max(100).optional(),
    background: z
      .string()
      .regex(/^(transparent|#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?)$/)
      .optional(),
    width: z.number().int().positive().max(8192).optional(),
    height: z.number().int().positive().max(8192).optional(),
    slide_size: z
      .object({
        width: z.number().finite().min(96).max(5376),
        height: z.number().finite().min(96).max(5376),
      })
      .strict()
      .optional(),
  })
  .strict();
const formats: Record<string, { extension: string; mime: string }> = {
  png: { extension: "png", mime: "image/png" },
  jpeg: { extension: "jpeg", mime: "image/jpeg" },
  jpg: { extension: "jpeg", mime: "image/jpeg" },
  webp: { extension: "webp", mime: "image/webp" },
  svg: { extension: "svg", mime: "image/svg+xml" },
  pdf: { extension: "pdf", mime: "application/pdf" },
  pptx: {
    extension: "pptx",
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  },
  outdeck: { extension: "outdeck", mime: "application/vnd.outdeck+json" },
};
interface ExportDependencies {
  read: typeof readDesign;
  resources: typeof loadDesignResources;
  run: typeof runDesignProcess;
  binary: typeof designBinary;
}

// Keep the attachment header within ordinary reverse-proxy limits even for hundreds of pages.
// The native CLI keeps the full report; the HTTP header carries the verified receipt and a bounded preview.
function publicReceipt(receipt: any): string {
  const ids = Array.isArray(receipt.artboard_ids) ? receipt.artboard_ids : [];
  const warnings = Array.isArray(receipt.warnings) ? receipt.warnings : [];
  const preview = warnings.slice(0, 4).map((warning: any) => ({
    code: String(warning.code ?? "").slice(0, 80),
    artboard_id: String(warning.artboard_id ?? "").slice(0, 120),
    ...(warning.node_id
      ? { node_id: String(warning.node_id).slice(0, 120) }
      : {}),
    message: String(warning.message ?? "").slice(0, 240),
  }));
  return Buffer.from(
    JSON.stringify({
      content_type: receipt.content_type,
      extension: receipt.extension,
      bytes: receipt.bytes,
      sha256: receipt.sha256,
      source_document_id: receipt.source_document_id,
      source_version: receipt.source_version,
      fidelity: String(receipt.fidelity).slice(0, 40),
      artboard_ids: ids
        .slice(0, 8)
        .map((id: unknown) => String(id).slice(0, 120)),
      artboard_count: ids.length,
      warnings: preview,
      warning_count: warnings.length,
      report_truncated:
        ids.length > 8 ||
        warnings.length > 4 ||
        warnings.some((w: any) => String(w.message ?? "").length > 240),
    }),
  ).toString("base64url");
}

/** Dependency injection keeps HTTP/error/integrity tests offline without substituting the Rust exporter in production. */
export function createDesignExportRoutes(
  overrides: Partial<ExportDependencies> = {},
): FastifyPluginAsync {
  const dependencies = {
    read: readDesign,
    resources: loadDesignResources,
    run: runDesignProcess,
    binary: designBinary,
    ...overrides,
  };
  let active = 0;
  const users = new Set<string>();
  return async (app) => {
    app.post("/designs/:id/export", async (request, reply) => {
      if (process.env.DESIGN_STUDIO_ENABLED !== "1")
        return reply
          .code(503)
          .send({
            error: "DESIGN_STUDIO_DISABLED",
            message: "O novo estúdio ainda não foi habilitado neste ambiente.",
          });
      if (!request.principal)
        return reply
          .code(401)
          .send({
            error: "UNAUTHORIZED",
            message: "Entre na sua conta para exportar.",
          });
      const id = z
          .string()
          .uuid()
          .safeParse((request.params as { id?: string }).id),
        parsed = ExportBody.safeParse(request.body);
      if (!id.success || !parsed.success)
        return reply
          .code(400)
          .send({
            error: "DESIGN_EXPORT_INPUT",
            message: "Escolha um formato e opções de exportação válidos.",
          });
      if (active >= 2 || users.has(request.principal.id))
        return reply
          .code(429)
          .header("Retry-After", "5")
          .send({
            error: "DESIGN_EXPORT_BUSY",
            message:
              "Uma exportação já está em andamento. Tente novamente em instantes.",
          });
      active++;
      users.add(request.principal.id);
      let directory: string | undefined;
      const cleanup = async () => {
        if (!directory) return;
        const completed = directory;
        directory = undefined;
        await fs
          .rm(completed, {
            recursive: true,
            force: true,
            maxRetries: 3,
            retryDelay: 100,
          })
          .catch((error) =>
            request.log.error(
              { err: error },
              "Export temporary cleanup failed",
            ),
          );
      };
      const abort = new AbortController();
      const cancelled = () => abort.abort();
      request.raw.once("aborted", cancelled);
      reply.raw.once("close", cancelled);
      try {
        const state = await dependencies.read(id.data);
        const { source_version, ...options } = parsed.data;
        if (
          source_version !== undefined &&
          source_version !== state.document.version
        )
          throw new DesignError(
            409,
            "DESIGN_VERSION_CONFLICT",
            "O documento mudou. Recarregue antes de exportar esta versão.",
          );
        // .outdeck preserves registry references and does not need resource bytes.
        const resourceDocument = options.artboard_ids?.length
          ? {
              ...state.document,
              nodes: Object.fromEntries(
                Object.entries(state.document.nodes).filter(([, node]) =>
                  options.artboard_ids!.includes(node.artboard_id),
                ),
              ),
            }
          : state.document;
        const assets =
          options.format === "outdeck"
            ? {}
            : await dependencies.resources(resourceDocument);
        directory = await fs.mkdtemp(join(tmpdir(), "outdeck-export-"));
        const output = join(directory, "artifact");
        const result = await dependencies.run(
          dependencies.binary("export"),
          { document: state.document, ...options, assets },
          ["--output", output],
          abort.signal,
          90_000,
        );
        const receipt = result.receipt;
        if (
          !receipt ||
          result.path !== output ||
          receipt.source_document_id !== state.document.id ||
          receipt.source_version !== state.document.version
        )
          throw new DesignError(
            502,
            "DESIGN_EXPORT_RECEIPT",
            "O exportador não confirmou a versão solicitada.",
          );
        const expected = formats[options.format];
        if (
          receipt.content_type !== expected.mime ||
          receipt.extension !== expected.extension
        )
          throw new DesignError(
            502,
            "DESIGN_EXPORT_RECEIPT",
            "O exportador retornou um formato inesperado.",
          );
        const stat = await fs.lstat(output);
        if (
          !stat.isFile() ||
          stat.isSymbolicLink() ||
          stat.size <= 0 ||
          stat.size > 128 * 1024 * 1024
        )
          throw new DesignError(
            413,
            "DESIGN_EXPORT_SIZE",
            "A exportação está vazia ou excede 128 MB. Reduza a escala ou a seleção.",
          );
        const data = await fs.readFile(output);
        const digest = createHash("sha256").update(data).digest("hex");
        if (data.length !== receipt.bytes || digest !== receipt.sha256)
          throw new DesignError(
            502,
            "DESIGN_EXPORT_RECEIPT",
            "Não foi possível verificar a integridade da exportação.",
          );
        await cleanup();
        return reply
          .header("Content-Type", expected.mime)
          .header("Content-Length", data.length)
          .header(
            "Content-Disposition",
            `attachment; filename="outdeck-${id.data}-v${state.document.version}.${expected.extension}"`,
          )
          .header("Cache-Control", "private, no-store")
          .header("X-Outdeck-Source-Version", state.document.version)
          .header("X-Outdeck-Export-Receipt", publicReceipt(receipt))
          .send(data);
      } catch (error) {
        await cleanup();
        if (error instanceof DesignError)
          return reply
            .code(error.status)
            .send({ error: error.code, message: error.message });
        request.log.error({ err: error }, "Design export failed");
        return reply
          .code(500)
          .send({
            error: "DESIGN_EXPORT_FAILED",
            message: "Não foi possível concluir a exportação.",
          });
      } finally {
        request.raw.removeListener("aborted", cancelled);
        reply.raw.removeListener("close", cancelled);
        await cleanup();
        active--;
        users.delete(request.principal.id);
      }
    });
  };
}
export const designExportRoutes = createDesignExportRoutes();
