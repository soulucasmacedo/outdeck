import { useEffect, useRef, useState } from "react";
import type { DesignDocument, Node } from "@outdeck/design-model";
import { downloadBlob } from "../api";
import { colorHex } from "./types";

type TextNode = Extract<Node, { kind: "text" }>;
type Matrix = [number, number, number, number, number, number];

export default function InlineTextEditor({ document, node, matrix, scale, onCommit, onCancel }: {
  document: DesignDocument; node: TextNode; matrix: Matrix; scale: number;
  onCommit: (value: string) => Promise<void>; onCancel: () => void;
}) {
  const [value, setValue] = useState(() => node.text.runs.map(run => run.text).join(""));
  const [family, setFamily] = useState("sans-serif");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const cancelled = useRef(false);
  const savingRef = useRef(false);
  const run = node.text.runs[0], font = document.fonts[run?.font_id], asset = font && document.assets[font.asset_id];
  useEffect(() => { input.current?.focus(); input.current?.setSelectionRange(value.length, value.length); }, []);
  useEffect(() => {
    if (!asset) return;
    const controller = new AbortController();
    let face: FontFace | undefined;
    const alias = `outdeck-edit-${crypto.randomUUID()}`;
    const load = asset.uri.startsWith("catalog/")
      ? fetch(`/fonts/${encodeURIComponent(asset.uri.slice(8))}`, { signal: controller.signal }).then(response => { if (!response.ok) throw new Error("Fonte indisponível"); return response.blob(); })
      : asset.uri.startsWith("/api/v1/design/fonts/") ? downloadBlob(asset.uri, controller.signal) : Promise.reject(new Error("Fonte indisponível"));
    void load.then(blob => blob.arrayBuffer()).then(async bytes => {
      face = new FontFace(alias, bytes);
      await face.load();
      if (!controller.signal.aborted) { documentFontSet().add(face); setFamily(`"${alias}", sans-serif`); }
    }).catch(() => undefined);
    return () => { controller.abort(); if (face) documentFontSet().delete(face); };
  }, [asset?.id, asset?.uri]);
  async function finish() {
    if (cancelled.current || savingRef.current) return;
    savingRef.current = true; setSaving(true); setError("");
    try { await onCommit(value); }
    catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível salvar o texto.");
      requestAnimationFrame(() => input.current?.focus());
    } finally { savingRef.current = false; setSaving(false); }
  }
  return <>
    <textarea ref={input} className="design-inline-text" aria-label="Editar texto no canvas" value={value} readOnly={saving}
      onChange={event => setValue(event.target.value)} onBlur={() => void finish()}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") { event.preventDefault(); cancelled.current = true; onCancel(); }
        else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); event.currentTarget.blur(); }
      }}
      style={{ width: node.frame.w, height: node.frame.h, transformOrigin: "0 0", transform: `matrix(${matrix.join(",")})`,
        fontFamily: family, fontSize: run?.font_size ?? 32, fontWeight: font?.weight ?? 400, fontStyle: font?.style ?? "normal",
        lineHeight: node.text.line_height ?? 1.2, letterSpacing: run?.letter_spacing ?? 0,
        textAlign: node.text.align ?? "left", color: colorHex(run?.fill?.type === "solid" ? run.fill.color : undefined),
        whiteSpace: node.text.wrap === false ? "pre" : "pre-wrap", minWidth: 24 / scale, minHeight: 24 / scale }} />
    {error && <div className="design-text-error" role="alert">{error}</div>}
  </>;
}

function documentFontSet(): FontFaceSet { return globalThis.document.fonts; }
