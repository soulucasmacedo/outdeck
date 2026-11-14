import { useEffect, useState } from "react";
import { Layers2, Search } from "lucide-react";
import { textures, textureUrl } from "./textures";
import type { Texture } from "./textures";

export default function TexturePanel({
  disabled,
  inserting,
  onInsert,
}: {
  disabled: boolean;
  inserting: boolean;
  onInsert: (texture: Texture, scale: number, opacity: number) => void;
}) {
  const [selectedId, setSelectedId] = useState(textures[0].id);
  const [query, setQuery] = useState("");
  const [scale, setScale] = useState(100);
  const [opacity, setOpacity] = useState(45);
  const [custom, setCustom] = useState<Texture | null>(null);
  const [fileError, setFileError] = useState("");
  useEffect(() => () => {
    if (custom?.sourceUrl) URL.revokeObjectURL(custom.sourceUrl);
  }, [custom]);
  const available = custom ? [custom, ...textures] : textures;
  const selected = available.find((texture) => texture.id === selectedId) ?? textures[0];
  const filtered = available.filter((texture) =>
    `${texture.name} ${texture.category} ${texture.id}`.toLocaleLowerCase("pt-BR").includes(query.toLocaleLowerCase("pt-BR").trim()),
  );
  return (
    <section className="design-texture-panel" aria-label="Biblioteca de texturas">
      <div className="design-texture-intro">
        <span>SUPERFÍCIES</span>
        <h2>Texturas</h2>
        <p>Adicione profundidade com uma camada repetível sobre a prancheta.</p>
      </div>
      <label className="design-texture-search">
        <Search size={15} aria-hidden="true" />
        <span className="design-visually-hidden">Buscar texturas</span>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar textura" />
      </label>
      <label className="design-texture-upload">
        Usar arquivo de textura
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={disabled || inserting}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            if (file.size === 0 || file.size > 12 * 1024 * 1024) {
              setFileError("Escolha uma imagem de até 12 MB.");
              return;
            }
            const item: Texture = {
              id: `local-${crypto.randomUUID()}`,
              name: file.name.replace(/\.[^.]+$/, "").slice(0, 50) || "Textura local",
              category: "Arquivo local",
              description: "Padrão escolhido do seu computador.",
              sourceUrl: URL.createObjectURL(file),
              originalName: file.name.slice(0, 200),
            };
            setFileError("");
            setQuery("");
            setCustom(item);
            setSelectedId(item.id);
          }}
        />
      </label>
      {fileError && <p role="alert" className="design-texture-empty">{fileError}</p>}
      <div className="design-texture-grid">
        {filtered.map((texture) => (
          <button
            key={texture.id}
            type="button"
            className={`design-texture-card${texture.id === selectedId ? " selected" : ""}`}
            aria-pressed={texture.id === selectedId}
            onClick={() => setSelectedId(texture.id)}
          >
            <span className="design-texture-swatch" style={{ backgroundImage: `url("${textureUrl(texture)}")` }} />
            <strong>{texture.name}</strong>
            <small>{texture.category}</small>
          </button>
        ))}
      </div>
      {!filtered.length && <p className="design-texture-empty">Nenhuma textura encontrada.</p>}
      <div className="design-texture-settings">
        <div className="design-texture-selected"><strong>{selected.name}</strong><span>{selected.description}</span></div>
        <label>
          <span>Escala <b>{scale}%</b></span>
          <input type="range" min="25" max="200" step="25" value={scale} onChange={(event) => setScale(Number(event.target.value))} />
        </label>
        <label>
          <span>Opacidade <b>{opacity}%</b></span>
          <input type="range" min="5" max="100" step="5" value={opacity} onChange={(event) => setOpacity(Number(event.target.value))} />
        </label>
        <button className="design-texture-insert" type="button" disabled={disabled || inserting} onClick={() => onInsert(selected, scale / 100, opacity / 100)}>
          <Layers2 size={15} /> {inserting ? "Preparando textura…" : "Adicionar à prancheta"}
        </button>
        <p>A textura é salva como imagem; para mudar a escala, adicione uma nova camada.</p>
      </div>
      <p className="design-texture-credit">Texturas incluídas: Atle Mo, via <a href="https://www.transparenttextures.com/" target="_blank" rel="noreferrer">Transparent Textures</a> e <a href="https://www.toptal.com/designers/subtlepatterns/" target="_blank" rel="noreferrer">Subtle Patterns</a>. <a href={`${import.meta.env.BASE_URL}design-textures/ATTRIBUTION.txt`} target="_blank" rel="noreferrer">Créditos e licença</a>. Em arquivos locais, preserve os créditos originais.</p>
    </section>
  );
}
