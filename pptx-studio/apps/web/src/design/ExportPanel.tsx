import { useState } from "react";
import { Download, X } from "lucide-react";
import type { DesignDocument } from "@outdeck/design-model";
import { apiBase, getApiToken } from "../api";
import "./export.css";

export default function ExportPanel({
  document,
  activeArtboard,
}: {
  document: DesignDocument;
  activeArtboard?: string;
}) {
  const [open, setOpen] = useState(false),
    [format, setFormat] = useState("pdf"),
    [onlyActive, setOnlyActive] = useState(false),
    [scale, setScale] = useState(1),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [report, setReport] = useState("");
  async function download() {
    setBusy(true);
    setError("");
    setReport("");
    try {
      const single = ["png", "jpeg", "webp", "svg"].includes(format);
      const response = await fetch(`${apiBase}/designs/${document.id}/export`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${getApiToken()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          format,
          source_version: document.version,
          artboard_ids:
            format !== "outdeck" && (single || onlyActive)
              ? [activeArtboard ?? document.artboards[0]?.id]
              : undefined,
          scale,
        }),
        signal: AbortSignal.timeout(180000),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message || "Não foi possível exportar.");
      }
      const receiptHeader = response.headers.get("X-Outdeck-Export-Receipt");
      let receipt: {
        warnings?: Array<string | { message?: string }>;
        warning_count?: number;
        fidelity?: unknown;
      } = {};
      if (receiptHeader) {
        const base64 = receiptHeader.replace(/-/g, "+").replace(/_/g, "/");
        const binary = atob(base64);
        receipt = JSON.parse(
          new TextDecoder().decode(
            Uint8Array.from(binary, (c) => c.charCodeAt(0)),
          ),
        );
      }
      const blob = await response.blob(),
        url = URL.createObjectURL(blob),
        link = window.document.createElement("a");
      link.href = url;
      link.download = `${document.title.replace(/[^\p{L}\p{N} _-]/gu, "").slice(0, 100) || "outdeck"}.${format}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      const warnings = receipt.warning_count ?? receipt.warnings?.length ?? 0;
      setReport(
        `Exportado da versão ${document.version}.${
          warnings
            ? ` ${warnings} aviso(s): ${(receipt.warnings ?? [])
                .map((w) =>
                  typeof w === "string"
                    ? w
                    : w.message || "Confira a compatibilidade do formato.",
                )
                .join(" ")
                .slice(0, 1400)}`
            : ""
        }`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha na exportação.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="design-export">
      <button onClick={() => setOpen((v) => !v)}>
        <Download size={16} />
        Exportar
      </button>
      {open && (
        <section className="design-export-panel" aria-label="Exportar design">
          <button
            className="design-export-close"
            aria-label="Fechar exportação"
            onClick={() => setOpen(false)}
          >
            <X size={15} />
          </button>
          <h3>Sua ideia, pronta para sair.</h3>
          <label className="design-field">
            <span>Formato</span>
            <select
              aria-label="Formato"
              value={format}
              onChange={(e) => {
                setFormat(e.target.value);
                setReport("");
              }}
            >
              {["pdf", "pptx", "png", "jpeg", "webp", "svg", "outdeck"].map(
                (v) => (
                  <option key={v} value={v}>
                    {v === "outdeck"
                      ? "Projeto editável (.outdeck)"
                      : v.toUpperCase()}
                  </option>
                ),
              )}
            </select>
          </label>
          {["png", "jpeg", "webp", "svg"].includes(format) ? (
            <p>Exporta a prancheta ativa.</p>
          ) : (
            format !== "outdeck" && (
              <label>
                <input
                  type="checkbox"
                  checked={onlyActive}
                  onChange={(e) => setOnlyActive(e.target.checked)}
                />
                Somente a prancheta ativa
              </label>
            )
          )}
          {["png", "jpeg", "webp"].includes(format) && (
            <label className="design-field">
              <span>Escala</span>
              <select
                aria-label="Escala"
                value={scale}
                onChange={(e) => setScale(Number(e.target.value))}
              >
                {[1, 2, 3, 4].map((v) => (
                  <option key={v} value={v}>
                    {v}×
                  </option>
                ))}
              </select>
            </label>
          )}
          {format === "pptx" && (
            <p>
              Textos e formas compatíveis continuam editáveis. Efeitos e
              composições complexas são preservados como imagem. Pranchetas de
              formatos diferentes são ajustadas à proporção da apresentação.
            </p>
          )}
          {format === "outdeck" && (
            <p>
              Preserva o documento editável. As imagens continuam vinculadas à
              biblioteca deste workspace.
            </p>
          )}
          <button
            disabled={
              busy || (!document.artboards.length && format !== "outdeck")
            }
            onClick={() => void download()}
          >
            {busy ? "Preparando arquivo…" : `Baixar ${format.toUpperCase()}`}
          </button>
          {error && <p role="alert">{error}</p>}
          {report && <p role="status">{report}</p>}
        </section>
      )}
    </div>
  );
}
