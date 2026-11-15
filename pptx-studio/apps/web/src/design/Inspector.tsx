import { useEffect, useRef, useState } from "react";
import type {
  Artboard,
  DesignDocument,
  NodeStyle,
  PathCommand,
} from "@outdeck/design-model";
import type { DesignDispatch } from "./types";
import { colorHex, rgb } from "./types";
import FontPicker from "./FontPicker";
import {FormatTools,ConstraintTools,LayoutTools,ComponentTools,TextSizingTools,TextStyleTools,LayoutChildTools,type RunDesignTool} from './NativeToolsPanel';

function Field({
  label,
  value,
  commit,
  type = "number",
}: {
  label: string;
  value: string | number;
  commit: (value: string) => void;
  type?: string;
}) {
  const display = String(
    typeof value === "number" ? Math.round(value * 100) / 100 : value,
  );
  const [draft, setDraft] = useState(display);
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setDraft(display); }, [display]);
  return (
    <label className="design-field">
      <span>{label}</span>
      <input
        type={type}
        step="any"
        value={draft}
        onFocus={() => { focused.current = true; }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          focused.current = false;
          if (type === "number" && (!draft.trim() || !Number.isFinite(Number(draft)))) { setDraft(display); return; }
          if (draft !== display) commit(draft);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
    </label>
  );
}
function Color({
  label,
  value,
  commit,
}: {
  label: string;
  value: string;
  commit: (value: string) => void;
}) {
  return <Field label={label} type="color" value={value} commit={commit} />;
}
export default function Inspector({
  document,
  selected,
  activeArtboard,
  dispatch,
  onEditText,
  onEditImage,
  onTool,
  busy,
}: {
  document: DesignDocument;
  selected: string[];
  activeArtboard?: string;
  dispatch: DesignDispatch;
  onEditText: (id: string) => void;
  onEditImage: (id: string) => void;
  onTool: RunDesignTool;
  busy: boolean;
}) {
  const [tab, setTab] = useState<"design" | "position">("design");
  const node = selected.length === 1 ? document.nodes[selected[0]] : undefined;
  const artboard = document.artboards.find(
    (a) => a.id === (node?.artboard_id ?? activeArtboard),
  );
  const update = (patch: Record<string, unknown>, summary: string) => {
    if (node)
      void dispatch([{ op: "node.update", id: node.id, patch }], summary).catch(() => undefined);
  };
  const style = (patch: NodeStyle, summary: string) =>
    update({ style: { ...node?.style, ...patch } }, summary);
  const board = (patch: Partial<Artboard>) => {
    if (artboard)
      void dispatch(
        [{ op: "artboard.replace", artboard: { ...artboard, ...patch } }],
        "Ajustar prancheta",
      ).catch(() => undefined);
  };
  const numericFrame = (key: "x" | "y" | "w" | "h", value: string) => {
    const number = Number(value.replace(",", "."));
    if (!Number.isFinite(number)) return;
    if (node)
      update({ frame: { ...node.frame, [key]: number } }, "Ajustar geometria");
    else if (artboard) board({ frame: { ...artboard.frame, [key]: number } });
  };
  const frame = selected.length > 1 ? undefined : node?.frame ?? artboard?.frame;
  const solid = node?.style?.fills?.find((paint) => paint.type === "solid");
  const maskObjects =
    node?.kind === "group"
      ? Object.values(document.nodes)
          .filter(
            (child) =>
              child.parent_id === node.id &&
              child.artboard_id === node.artboard_id &&
              child.kind !== "legacy",
          )
          .sort((a, b) => (b.z_index ?? 0) - (a.z_index ?? 0))
      : [];
  const updatePath = (index: number, key: string, value: string) => {
    if (node?.kind !== "path" || !Number.isFinite(Number(value))) return;
    const commands = node.path.commands.map((command, i) =>
      i === index
        ? ({ ...command, [key]: Number(value) } as PathCommand)
        : command,
    );
    update({ path: { ...node.path, commands } }, "Editar ponto do caminho");
  };
  return (
    <aside className="design-inspector" aria-label="Propriedades do design">
      <fieldset className="design-property-fieldset" disabled={busy}>
      <div className="design-panel-heading">
        <span>PROPRIEDADES</span>
        <strong>
          {selected.length > 1
            ? `${selected.length} objetos`
            : node?.name ||
              node?.kind ||
              artboard?.name ||
              "Selecione um objeto"}
        </strong>
      </div>
      <div className="design-property-tabs" role="tablist" aria-label="Categorias de propriedades">
        <button role="tab" aria-selected={tab === "design"} onClick={() => setTab("design")}>Design</button>
        <button role="tab" aria-selected={tab === "position"} onClick={() => setTab("position")}>Posição</button>
      </div>
      {selected.length > 1 && (
        <p>
          Use as ferramentas de alinhamento e agrupamento para organizar a
          seleção.
        </p>
      )}
      <div hidden={tab !== "position"}>
      {frame && (
        <>
          <h3>Geometria</h3>
          <div className="design-fields-grid">
            {(["x", "y", "w", "h"] as const).map((key) => (
              <Field
                key={key}
                label={{ x: "Posição horizontal (px)", y: "Posição vertical (px)", w: "Largura (px)", h: "Altura (px)" }[key]}
                value={frame[key]}
                commit={(value) => numericFrame(key, value)}
              />
            ))}
          </div>
        </>
      )}
      </div>
      <div hidden={tab !== "design"}>
      {!node && selected.length === 0 && artboard && (
        <>
          <FormatTools key={artboard.id} board={artboard} run={onTool}/>
          <ComponentTools document={document} board={artboard} run={onTool}/>
          <Field
            type="text"
            label="Nome da prancheta"
            value={artboard.name}
            commit={(name) => board({ name })}
          />
          <Color
            label="Fundo"
            value={colorHex(
              artboard.background?.type === "solid"
                ? artboard.background.color
                : undefined,
            )}
            commit={(hex) =>
              board({ background: { type: "solid", color: rgb(hex) } })
            }
          />
          <button
            className="design-secondary"
            onClick={() => board({ background: null })}
          >
            Fundo transparente
          </button>
        </>
      )}
      </div>
      {node && (
        <>
          <div hidden={tab !== "position"}>
          <Field
            label="Nome"
            type="text"
            value={node.name ?? ""}
            commit={(name) => update({ name }, "Renomear objeto")}
          />
          <Field
            label="Rotação"
            value={node.rotation ?? 0}
            commit={(v) => update({ rotation: Number(v) }, "Rotacionar objeto")}
          />
          <Field
            label="Ordem da camada"
            value={node.z_index ?? 0}
            commit={(v) => update({ z_index: Number(v) }, "Reordenar camada")}
          />
          <p className="design-property-hint">Posição e tamanho são medidos em pixels; a rotação, em graus.</p>
          <ConstraintTools node={node} run={onTool}/>
          </div>
          <div hidden={tab !== "design"}>
          {node.kind==='image'&&<button className="design-edit-text" onClick={()=>onEditImage(node.id)}>Editar imagem · luz e cor</button>}
          <LayoutTools key={`layout-${node.id}`} node={node} run={onTool}/>
          <LayoutChildTools document={document} node={node} run={onTool}/>
          <ComponentTools key={`components-${node.id}`} document={document} node={node} board={artboard} run={onTool}/>
          {node.kind === "text" && (
            <>
              <h3>Tipografia</h3>
              <button className="design-edit-text" onClick={() => onEditText(node.id)}>Editar texto no canvas</button>
              <p className="design-property-hint">Dê dois cliques no texto para escrever. Enter cria uma nova linha.</p>
              <FontPicker document={document} node={node} dispatch={dispatch} />
              <TextSizingTools node={node} run={onTool}/>
              <TextStyleTools key={`text-style-${node.id}`} document={document} node={node} run={onTool}/>
              <Field
                label="Tamanho do texto (px)"
                value={node.text.runs[0]?.font_size ?? 32}
                commit={(v) =>
                  update(
                    {
                      text: {
                        ...node.text,
                        runs: node.text.runs.map((run) => ({
                          ...run,
                          font_size: Number(v),
                        })),
                      },
                    },
                    "Tamanho do texto",
                  )
                }
              />
              <Field
                label="Altura da linha (multiplicador)"
                value={node.text.line_height ?? 1.2}
                commit={(v) =>
                  update(
                    { text: { ...node.text, line_height: Number(v) } },
                    "Entrelinha",
                  )
                }
              />
              <Field
                label="Espaçamento entre letras (px)"
                value={node.text.runs[0]?.letter_spacing ?? 0}
                commit={(v) =>
                  update(
                    {
                      text: {
                        ...node.text,
                        runs: node.text.runs.map((run) => ({
                          ...run,
                          letter_spacing: Number(v),
                        })),
                      },
                    },
                    "Espaçamento",
                  )
                }
              />
              <Color
                label="Cor do texto"
                value={colorHex(
                  node.text.runs[0]?.fill?.type === "solid"
                    ? node.text.runs[0].fill.color
                    : undefined,
                )}
                commit={(hex) =>
                  update(
                    {
                      text: {
                        ...node.text,
                        runs: node.text.runs.map((run) => ({
                          ...run,
                          fill: { type: "solid", color: rgb(hex) },
                        })),
                      },
                    },
                    "Cor do texto",
                  )
                }
              />
            </>
          )}
          {node.kind === "text" && (
            <>
              <h3>Composição do texto</h3>
              <label className="design-field">
                <span>Alinhamento</span>
                <select
                  value={node.text.align ?? "left"}
                  onChange={(e) =>
                    update(
                      { text: { ...node.text, align: e.target.value } },
                      "Alinhar texto",
                    )
                  }
                >
                  <option value="left">Esquerda</option>
                  <option value="center">Centro</option>
                  <option value="right">Direita</option>
                </select>
              </label>
              <label className="design-field">
                <span>Alinhamento vertical</span>
                <select
                  value={node.text.vertical_align ?? "top"}
                  onChange={(e) =>
                    update(
                      {
                        text: { ...node.text, vertical_align: e.target.value },
                      },
                      "Alinhar texto vertical",
                    )
                  }
                >
                  <option value="top">Topo</option>
                  <option value="middle">Centro</option>
                  <option value="bottom">Base</option>
                </select>
              </label>
              <label className="design-field">
                <span>Quebra automática</span>
                <input
                  type="checkbox"
                  checked={node.text.wrap ?? true}
                  onChange={(e) =>
                    update(
                      { text: { ...node.text, wrap: e.target.checked } },
                      "Quebrar linhas",
                    )
                  }
                />
              </label>
              <label className="design-field">
                <span>Conteúdo excedente</span>
                <select
                  value={node.text.overflow ?? "visible"}
                  onChange={(e) =>
                    update(
                      { text: { ...node.text, overflow: e.target.value } },
                      "Recorte do texto",
                    )
                  }
                >
                  <option value="visible">Visível</option>
                  <option value="clip">Recortar na caixa</option>
                </select>
              </label>
            </>
          )}
          <h3>Aparência</h3>
          <Field
            label="Opacidade (%)"
            value={Math.round((node.style?.opacity ?? 1) * 100)}
            commit={(v) =>
              style({ opacity: Number(v) / 100 }, "Ajustar opacidade")
            }
          />
          <label className="design-field">
            <span>Mesclagem</span>
            <select
              value={node.style?.blend_mode ?? "normal"}
              onChange={(e) =>
                style(
                  { blend_mode: e.target.value as NodeStyle["blend_mode"] },
                  "Mesclar camada",
                )
              }
            >
              {[
                ["normal", "Normal"],
                ["multiply", "Multiplicação (escurecer)"],
                ["screen", "Tela (clarear)"],
                ["overlay", "Sobreposição"],
                ["darken", "Escurecer"],
                ["lighten", "Clarear"],
                ["difference", "Diferença"],
                ["exclusion", "Exclusão"],
              ].map(([mode, label]) => (
                <option key={mode} value={mode}>{label}</option>
              ))}
            </select>
          </label>
          {node.kind !== "image" && node.kind !== "text" && (
            <>
              <Color
                label="Preenchimento"
                value={colorHex(solid?.color)}
                commit={(hex) =>
                  style(
                    { fills: [{ type: "solid", color: rgb(hex) }] },
                    "Preencher objeto",
                  )
                }
              />
              <button
                className="design-secondary"
                onClick={() =>
                  style(
                    {
                      fills: [
                        {
                          type: "linear_gradient",
                          from: [0, 0],
                          to: [node.frame.w, node.frame.h],
                          stops: [
                            { offset: 0, color: rgb("#A7B885") },
                            { offset: 1, color: rgb("#52623D") },
                          ],
                        },
                      ],
                    },
                    "Aplicar gradiente",
                  )
                }
              >
                Gradiente
              </button>
            </>
          )}
          {["rect", "image", "group", "text"].includes(node.kind) && (
            <>
              <h3>Cantos independentes</h3>
              <div className="design-fields-grid">
                {(["tl", "tr", "br", "bl"] as const).map((corner) => (
                  <Field
                    key={corner}
                    label={
                      {
                        tl: "Superior E",
                        tr: "Superior D",
                        br: "Inferior D",
                        bl: "Inferior E",
                      }[corner]
                    }
                    value={node.style?.corner_radii?.[corner] ?? 0}
                    commit={(value) =>
                      style(
                        {
                          corner_radii: {
                            tl: 0,
                            tr: 0,
                            br: 0,
                            bl: 0,
                            ...node.style?.corner_radii,
                            [corner]: Number(value),
                          },
                        },
                        "Arredondar cantos",
                      )
                    }
                  />
                ))}
              </div>
            </>
          )}
          {node.style?.fills?.map(
            (paint, index) =>
              paint.type === "linear_gradient" && (
                <div className="design-effect" key={index}>
                  <strong>Gradiente</strong>
                  {paint.stops.map((stop, stopIndex) => (
                    <div key={stopIndex}>
                      <Color
                        label={`Cor ${stopIndex + 1}`}
                        value={colorHex(stop.color)}
                        commit={(hex) =>
                          style(
                            {
                              fills: node.style!.fills!.map((p, i) =>
                                i === index
                                  ? {
                                      ...paint,
                                      stops: paint.stops.map((s, j) =>
                                        j === stopIndex
                                          ? {
                                              ...s,
                                              color: rgb(hex, s.color[3]),
                                            }
                                          : s,
                                      ),
                                    }
                                  : p,
                              ),
                            },
                            "Editar gradiente",
                          )
                        }
                      />
                      <Field
                        label={`Posição ${stopIndex + 1} (0–1)`}
                        value={stop.offset}
                        commit={(v) =>
                          style(
                            {
                              fills: node.style!.fills!.map((p, i) =>
                                i === index
                                  ? {
                                      ...paint,
                                      stops: paint.stops
                                        .map((s, j) =>
                                          j === stopIndex
                                            ? { ...s, offset: Number(v) }
                                            : s,
                                        )
                                        .sort((a, b) => a.offset - b.offset),
                                    }
                                  : p,
                              ),
                            },
                            "Posicionar cor do gradiente",
                          )
                        }
                      />
                    </div>
                  ))}
                </div>
              ),
          )}
          <h3>Borda</h3>
          <Field
            label="Espessura da borda (px)"
            value={node.style?.stroke?.width ?? 0}
            commit={(v) =>
              style(
                {
                  stroke:
                    Number(v) === 0
                      ? null
                      : {
                          paint: node.style?.stroke?.paint ?? {
                            type: "solid",
                            color: rgb("#263128"),
                          },
                          width: Number(v),
                          align: node.style?.stroke?.align ?? "center",
                        },
                },
                "Ajustar borda",
              )
            }
          />
          {node.style?.stroke && (
            <Color
              label="Cor da borda"
              value={colorHex(
                node.style.stroke.paint.type === "solid"
                  ? node.style.stroke.paint.color
                  : undefined,
              )}
              commit={(hex) =>
                style(
                  {
                    stroke: {
                      ...node.style!.stroke!,
                      paint: { type: "solid", color: rgb(hex) },
                    },
                  },
                  "Cor da borda",
                )
              }
            />
          )}
          {node.kind === "image" && (
            <>
              <h3>Enquadramento</h3>
              <label className="design-field">
                <span>Ajuste</span>
                <select
                  value={node.image.fit ?? "cover"}
                  onChange={(e) =>
                    update(
                      { image: { ...node.image, fit: e.target.value } },
                      "Ajustar imagem",
                    )
                  }
                >
                  <option value="cover">Preencher</option>
                  <option value="contain">Conter</option>
                  <option value="stretch">Esticar</option>
                </select>
              </label>
              <label className="design-field">
                <span>Tratamento</span>
                <select
                  value={node.image.treatment ?? "original"}
                  onChange={(e) =>
                    update(
                      { image: { ...node.image, treatment: e.target.value } },
                      "Tratar imagem",
                    )
                  }
                >
                  <option value="original">Original</option>
                  <option value="grayscale">Escala de cinza</option>
                </select>
              </label>
              <div className="design-fields-grid">
                {(["x", "y", "w", "h"] as const).map((key) => (
                  <Field
                    key={key}
                    label={`Recorte ${key} (fração)`}
                    value={
                      node.image.crop?.[key] ?? { x: 0, y: 0, w: 1, h: 1 }[key]
                    }
                    commit={(v) =>
                      update(
                        {
                          image: {
                            ...node.image,
                            crop: {
                              x: 0,
                              y: 0,
                              w: 1,
                              h: 1,
                              ...node.image.crop,
                              [key]: Number(v),
                            },
                          },
                        },
                        "Recortar imagem",
                      )
                    }
                  />
                ))}
              </div>
              <button
                className="design-secondary"
                onClick={() =>
                  update(
                    { image: { ...node.image, crop: null } },
                    "Restaurar recorte",
                  )
                }
              >
                Restaurar recorte
              </button>
            </>
          )}
          {node.kind === "group" && (
            <>
              <label className="design-field">
                <span>Recortar conteúdo</span>
                <input
                  type="checkbox"
                  checked={node.clip_content ?? false}
                  onChange={(e) =>
                    update({ clip_content: e.target.checked }, "Recortar grupo")
                  }
                />
              </label>
              <h3>Máscara</h3>
              <label className="design-field">
                <span>Objeto de máscara</span>
                <select
                  value={node.mask?.node_id ?? ""}
                  disabled={maskObjects.length === 0}
                  onChange={(e) =>
                    update(
                      {
                        mask: e.target.value
                          ? {
                              node_id: e.target.value,
                              mode: node.mask?.mode ?? "alpha",
                              invert: node.mask?.invert ?? false,
                            }
                          : null,
                      },
                      e.target.value ? "Definir máscara" : "Remover máscara",
                    )
                  }
                >
                  <option value="">Sem máscara</option>
                  {maskObjects.map((child) => (
                    <option key={child.id} value={child.id}>
                      {child.name || child.kind}
                    </option>
                  ))}
                </select>
              </label>
              {maskObjects.length === 0 && (
                <p>Adicione um objeto ao grupo para usá-lo como máscara.</p>
              )}
              {node.mask && (
                <>
                  <label className="design-field">
                    <span>Modo da máscara</span>
                    <select
                      value={node.mask.mode ?? "alpha"}
                      onChange={(e) =>
                        update(
                          { mask: { ...node.mask, mode: e.target.value } },
                          "Alterar modo da máscara",
                        )
                      }
                    >
                      <option value="alpha">Alfa · transparência</option>
                      <option value="luminance">Luminância · tons de cinza</option>
                    </select>
                  </label>
                  <label className="design-field">
                    <span>Inverter máscara</span>
                    <input
                      type="checkbox"
                      checked={node.mask.invert ?? false}
                      onChange={(e) =>
                        update(
                          { mask: { ...node.mask, invert: e.target.checked } },
                          "Inverter máscara",
                        )
                      }
                    />
                  </label>
                  <button
                    className="design-secondary"
                    onClick={() => update({ mask: null }, "Remover máscara")}
                  >
                    Remover máscara
                  </button>
                </>
              )}
            </>
          )}
          {node.style?.stroke && (
            <>
              <h3>Traçado</h3>
              <label className="design-field">
                <span>Posição da borda</span>
                <select
                  value={node.style.stroke.align ?? "center"}
                  onChange={(e) =>
                    style(
                      {
                        stroke: {
                          ...node.style!.stroke!,
                          align: e.target.value as
                            | "inside"
                            | "center"
                            | "outside",
                        },
                      },
                      "Posicionar borda",
                    )
                  }
                >
                  <option value="inside">Interna</option>
                  <option value="center">Central</option>
                  <option value="outside">Externa</option>
                </select>
              </label>
              <Field
                label="Tracejado (ex.: 12 6)"
                type="text"
                value={(node.style.stroke.dash ?? []).join(" ")}
                commit={(v) =>
                  style(
                    {
                      stroke: {
                        ...node.style!.stroke!,
                        dash: v.trim() ? v.trim().split(/\s+/).map(Number) : [],
                      },
                    },
                    "Tracejar borda",
                  )
                }
              />
              <label className="design-field">
                <span>Extremidade</span>
                <select
                  value={node.style.stroke.cap ?? "butt"}
                  onChange={(e) =>
                    style(
                      {
                        stroke: {
                          ...node.style!.stroke!,
                          cap: e.target.value as "butt" | "round" | "square",
                        },
                      },
                      "Extremidade do traçado",
                    )
                  }
                >
                  <option value="butt">Reta</option>
                  <option value="round">Redonda</option>
                  <option value="square">Quadrada</option>
                </select>
              </label>
            </>
          )}
          <details className="design-property-section" key={`effects-${node.id}`}>
          <summary>Efeitos <small>{node.style?.effects?.length ? `${node.style.effects.length} aplicado(s)` : "Adicionar"}</small></summary>
          <p className="design-property-hint">Adicione sombra, desfoque ou controle a mistura com o fundo.</p>
          <div className="design-effects-actions">
            <button
              onClick={() =>
                style(
                  {
                    effects: [
                      ...(node.style?.effects ?? []),
                      { type: "blur", radius: 8 },
                    ],
                  },
                  "Adicionar desfoque",
                )
              }
            >
              Desfoque
            </button>
            <button
              onClick={() =>
                style(
                  {
                    effects: [
                      ...(node.style?.effects ?? []),
                      {
                        type: "shadow",
                        color: [0, 0, 0, 0.25],
                        blur: 16,
                        offset_x: 0,
                        offset_y: 8,
                      },
                    ],
                  },
                  "Adicionar sombra",
                )
              }
            >
              Sombra
            </button>
            <button
              onClick={() =>
                style(
                  {
                    effects: [
                      ...(node.style?.effects ?? []),
                      {
                        type: "blend_if",
                        channel: "luminance",
                        source: [0, 0, 1, 1],
                        backdrop: [0, 0, 1, 1],
                      },
                    ],
                  },
                  "Adicionar Blend If",
                )
              }
            >
              Mesclar por luminosidade
            </button>
          </div>
          {(node.style?.effects ?? []).map((effect, index) => (
            <div className="design-effect" key={index}>
              <strong>{{ blur: "Desfoque", shadow: "Sombra", blend_if: "Mesclar por luminosidade" }[effect.type]}</strong>
              <button
                aria-label={`Remover efeito ${index + 1}`}
                onClick={() =>
                  style(
                    {
                      effects: node.style!.effects!.filter(
                        (_, i) => i !== index,
                      ),
                    },
                    "Remover efeito",
                  )
                }
              >
                ×
              </button>
              {effect.type === "blur" && (
                <Field
                  label="Raio"
                  value={effect.radius}
                  commit={(v) =>
                    style(
                      {
                        effects: node.style!.effects!.map((item, i) =>
                          i === index ? { ...effect, radius: Number(v) } : item,
                        ),
                      },
                      "Ajustar desfoque",
                    )
                  }
                />
              )}
              {effect.type === "shadow" &&
                (["blur", "offset_x", "offset_y"] as const).map((key) => (
                  <Field
                    key={key}
                    label={{ blur: "Desfoque da sombra (px)", offset_x: "Deslocamento horizontal (px)", offset_y: "Deslocamento vertical (px)" }[key]}
                    value={effect[key]}
                    commit={(v) =>
                      style(
                        {
                          effects: node.style!.effects!.map((item, i) =>
                            i === index
                              ? { ...effect, [key]: Number(v) }
                              : item,
                          ),
                        },
                        "Ajustar sombra",
                      )
                    }
                  />
                ))}
              {effect.type === "blend_if" && (
                <>
                  <label className="design-field">
                    <span>Canal</span>
                    <select
                      value={effect.channel}
                      onChange={(e) =>
                        style(
                          {
                            effects: node.style!.effects!.map((item, i) =>
                              i === index
                                ? {
                                    ...effect,
                                    channel: e.target
                                      .value as typeof effect.channel,
                                  }
                                : item,
                            ),
                          },
                          "Canal Blend If",
                        )
                      }
                    >
                      {["luminance", "r", "g", "b"].map((channel) => (
                        <option key={channel}>{channel}</option>
                      ))}
                    </select>
                  </label>
                  {(["source", "backdrop"] as const).map((side) => (
                    <div key={side}>
                      <small>
                        {side === "source" ? "Esta camada" : "Fundo"}
                      </small>
                      <div className="design-fields-grid">
                        {effect[side].map((value, position) => (
                          <Field
                            key={position}
                            label={
                              ["Escuro", "Transição E", "Transição D", "Claro"][
                                position
                              ]
                            }
                            value={value}
                            commit={(v) => {
                              const limits = [...effect[side]] as [
                                number,
                                number,
                                number,
                                number,
                              ];
                              limits[position] = Number(v);
                              style(
                                {
                                  effects: node.style!.effects!.map(
                                    (item, i) =>
                                      i === index
                                        ? { ...effect, [side]: limits }
                                        : item,
                                  ),
                                },
                                "Faixa Blend If",
                              );
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
          ))}
          </details>
          {node.kind === "path" && (
            <>
              <h3>Pontos do caminho</h3>
              {node.path.commands.map((command, index) => (
                <div className="design-path-point" key={index}>
                  <strong>
                    {index + 1} · {command.op}
                  </strong>
                  <div className="design-fields-grid">
                    {Object.entries(command)
                      .filter(([key]) => key !== "op")
                      .map(([key, value]) => (
                        <Field
                          key={key}
                          label={key}
                          value={value as number}
                          commit={(v) => updatePath(index, key, v)}
                        />
                      ))}
                  </div>
                </div>
              ))}
            </>
          )}
          {node.kind === "legacy" && <p role="status">{node.legacy.warning}</p>}
          </div>
        </>
      )}
      {!artboard && (
        <p>Crie uma prancheta e insira elementos pelo painel de ferramentas.</p>
      )}
      </fieldset>
    </aside>
  );
}
