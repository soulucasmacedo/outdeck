import { useEffect, useRef, useState } from "react";
import type { DesignDocument, Node, Operation } from "@outdeck/design-model";
import { api } from "../api";
import type { DesignDispatch } from "./types";

type TextNode = Extract<Node, { kind: "text" }>;
type Variant = { id: string; weight: number; style: string };
type Family = { id: string; family: string; category: string; variants: Variant[] };

export default function FontPicker({ document, node, dispatch }: { document: DesignDocument; node: TextNode; dispatch: DesignDispatch }) {
  const [families, setFamilies] = useState<Family[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(true);
  const latest = useRef({ document, node });
  latest.current = { document, node };
  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    void api<{ families: Family[] }>("/design/fonts?limit=50", { signal: controller.signal })
      .then(result => setFamilies(result.families))
      .catch(err => { if (!controller.signal.aborted) setError(err.message || "Catálogo de fontes indisponível."); });
    return () => { mounted.current = false; controller.abort(); };
  }, []);
  const font = document.fonts[node.text.runs[0]?.font_id];
  const currentFamily = families.find(family => family.family === font?.family);
  const currentVariant = currentFamily?.variants.find(variant => `font:${variant.id}` === font?.id)
    ?? currentFamily?.variants.find(variant => variant.weight === (font?.weight ?? 400) && variant.style === (font?.style ?? "normal"));
  const filtered = families.filter(family => family.family.toLocaleLowerCase().includes(query.toLocaleLowerCase().trim()));
  if (currentFamily && !filtered.includes(currentFamily)) filtered.unshift(currentFamily);

  async function choose(variant: Variant) {
    if (busy) return;
    const start = latest.current;
    setBusy(true); setError("");
    try {
      const registration = await api<{ font_id: string; operations: Operation[] }>(`/design/fonts/${encodeURIComponent(variant.id)}/registration`);
      const current = latest.current;
      if (!mounted.current || current.document.id !== start.document.id || current.document.version !== start.document.version || current.node.id !== start.node.id) {
        throw new Error("A seleção mudou. Escolha a fonte novamente.");
      }
      await dispatch([...registration.operations, { op: "node.update", id: current.node.id, patch: { text: { ...current.node.text, runs: current.node.text.runs.map(run => ({ ...run, font_id: registration.font_id })) } } }], "Alterar fonte");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível aplicar a fonte.");
    } finally { setBusy(false); }
  }
  return <div className="design-font-picker">
    <label className="design-field"><span>Buscar fonte</span><input type="search" value={query} placeholder="Ex.: Inter, Montserrat…" onChange={event => setQuery(event.target.value)} /></label>
    <label className="design-field"><span>Família</span><select aria-label="Família da fonte" disabled={busy || !families.length} value={currentFamily?.id ?? ""} onChange={event => {
      const family = families.find(item => item.id === event.target.value);
      const variant = family?.variants.find(item => item.weight === 400 && item.style === "normal") ?? family?.variants[0];
      if (variant) void choose(variant);
    }}>
      {!currentFamily && <option value="">{font?.family ?? "Escolha uma fonte"}</option>}
      {filtered.map(family => <option key={family.id} value={family.id}>{family.family}</option>)}
    </select></label>
    {currentFamily && <label className="design-field"><span>Estilo e peso</span><select aria-label="Estilo e peso da fonte" disabled={busy} value={currentVariant?.id ?? ""} onChange={event => {
      const variant = currentFamily.variants.find(item => item.id === event.target.value);
      if (variant) void choose(variant);
    }}>
      {!currentVariant && <option value="">{font?.weight ?? 400} {font?.style === "italic" ? "itálico" : "normal"}</option>}
      {currentFamily.variants.map(variant => <option key={variant.id} value={variant.id}>{variant.weight} · {variant.style === "italic" ? "Itálico" : "Normal"}</option>)}
    </select></label>}
    {busy && <small role="status">Aplicando fonte…</small>}
    {error && <small role="alert">{error}</small>}
  </div>;
}
