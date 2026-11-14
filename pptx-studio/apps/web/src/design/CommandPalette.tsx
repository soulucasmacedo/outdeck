import { useEffect, useMemo, useRef, useState } from "react";
import { filterCommands } from "./direct-editing";
import type { Command } from "./direct-editing";

/** Ctrl/⌘ K: run any editor action by name, with the keyboard only. */
export default function CommandPalette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [query, setQuery] = useState(""), [index, setIndex] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const results = useMemo(() => filterCommands(commands, query), [commands, query]);
  useEffect(() => setIndex(0), [query]);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [index]);
  const run = (command?: Command) => { if (!command) return; onClose(); window.setTimeout(command.run, 0); };
  return <div className="design-palette-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="design-palette" role="dialog" aria-modal="true" aria-label="Paleta de comandos">
      <input autoFocus value={query} placeholder="Buscar ação… (ex.: duplicar, alinhar, exportar)" aria-label="Buscar ação"
        role="combobox" aria-expanded="true" aria-controls="design-palette-list" aria-activedescendant={results[index] ? `design-cmd-${results[index].id}` : undefined}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") { event.preventDefault(); onClose(); }
          else if (event.key === "ArrowDown") { event.preventDefault(); setIndex((value) => Math.min(results.length - 1, value + 1)); }
          else if (event.key === "ArrowUp") { event.preventDefault(); setIndex((value) => Math.max(0, value - 1)); }
          else if (event.key === "Enter") { event.preventDefault(); run(results[index]); }
        }} />
      {results.length ? <ul id="design-palette-list" role="listbox" ref={list}>
        {results.map((command, i) => <li key={command.id}>
          <button id={`design-cmd-${command.id}`} role="option" aria-selected={i === index} tabIndex={-1}
            onMouseMove={() => setIndex(i)} onClick={() => run(command)}>
            <span>{command.label}</span><small>{command.group}</small>{command.hint && <kbd>{command.hint}</kbd>}
          </button>
        </li>)}
      </ul> : <p className="design-palette-empty">Nenhuma ação disponível para “{query}”.</p>}
    </div>
  </div>;
}
