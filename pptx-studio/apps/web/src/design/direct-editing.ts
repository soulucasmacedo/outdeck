import type { DesignDocument, Node, TextRun } from "@outdeck/design-model";
import { compareLayers } from "./layer-order.ts";
import { visibleNode, worldBounds } from "./geometry.ts";
import type { Bounds } from "./geometry.ts";

/**
 * Replace the text of styled runs, keeping the style of every character that
 * survived the edit. The changed span (between the common prefix and suffix)
 * takes the style of the run where the edit starts, as text editors do.
 */
export function replaceRunText(runs: TextRun[], next: string): TextRun[] {
  if (!runs.length) throw new Error("O texto não tem estilo definido.");
  const before = runs.map((run) => run.text).join("");
  if (before === next) return runs;
  let prefix = 0;
  while (prefix < before.length && prefix < next.length && before[prefix] === next[prefix]) prefix++;
  let suffix = 0;
  while (suffix < before.length - prefix && suffix < next.length - prefix
    && before[before.length - 1 - suffix] === next[next.length - 1 - suffix]) suffix++;
  const inserted = next.slice(prefix, next.length - suffix);
  const removedEnd = before.length - suffix;
  // Replacing characters keeps the style of the first replaced one; a pure
  // insertion continues the character before it (the first run at the start).
  const anchor = removedEnd > prefix ? prefix + 1 : prefix;
  let target = 0;
  for (let i = 0, start = 0; i < runs.length; start += runs[i].text.length, i++) {
    const end = start + runs[i].text.length;
    if (anchor > start && anchor <= end) { target = i; break; }
  }
  const out: TextRun[] = [];
  const push = (run: TextRun, text: string) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && sameStyle(last, run)) last.text += text;
    else out.push({ ...run, text });
  };
  runs.forEach((run, index) => {
    const start = runs.slice(0, index).reduce((sum, item) => sum + item.text.length, 0);
    push(run, run.text.slice(0, Math.max(0, Math.min(run.text.length, prefix - start))));
    if (index === target) push(run, inserted);
    push(run, run.text.slice(Math.max(0, removedEnd - start)));
  });
  return out.length ? out : [{ ...runs[target], text: "" }];
}

function sameStyle(a: TextRun, b: TextRun) {
  return a.font_id === b.font_id && a.font_size === b.font_size
    && (a.letter_spacing ?? 0) === (b.letter_spacing ?? 0)
    && JSON.stringify(a.fill ?? null) === JSON.stringify(b.fill ?? null);
}

export function normalizedRect(a: { x: number; y: number }, b: { x: number; y: number }): Bounds {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

/**
 * Nodes picked by a selection box, Figma style: top-level objects of the
 * visible boards whose transformed bounds touch the box. Hidden or locked
 * objects and objects on locked boards are never picked.
 */
export function marqueeSelection(document: DesignDocument, box: Bounds, artboardId?: string): string[] {
  const boards = new Map(document.artboards.map((board) => [board.id, board]));
  const right = box.x + box.w, bottom = box.y + box.h;
  return Object.values(document.nodes)
    .filter((node) => !node.parent_id && (!artboardId || node.artboard_id === artboardId))
    .filter((node) => !boards.get(node.artboard_id)?.locked && !node.locked && visibleNode(document, node) && node.kind !== "legacy")
    .filter((node) => {
      const b = worldBounds(document, node.id);
      return b.x <= right && b.x + b.w >= box.x && b.y <= bottom && b.y + b.h >= box.y;
    })
    .sort((a: Node, b: Node) => compareLayers(b, a))
    .map((node) => node.id);
}

export type Command = { id: string; label: string; group: string; hint?: string; keywords?: string; disabled?: boolean; run: () => void };

const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Rank commands by how well the query matches: whole words first, then prefixes, then subsequences. */
export function filterCommands(commands: Command[], query: string): Command[] {
  const q = fold(query.trim());
  if (!q) return commands.filter((command) => !command.disabled);
  const scored: Array<[number, number, Command]> = [];
  commands.forEach((command, index) => {
    if (command.disabled) return;
    const label = fold(command.label), haystack = `${label} ${fold(command.group)} ${fold(command.keywords ?? "")}`;
    let score = -1;
    if (label.startsWith(q)) score = 0;
    else if (label.split(/\s+/).some((word) => word.startsWith(q))) score = 1;
    else if (haystack.includes(q)) score = 2;
    else {
      let at = 0;
      for (const char of q) { at = label.indexOf(char, at); if (at < 0) break; at++; }
      if (at > 0) score = 3;
    }
    if (score >= 0) scored.push([score, index, command]);
  });
  return scored.sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, , command]) => command);
}
