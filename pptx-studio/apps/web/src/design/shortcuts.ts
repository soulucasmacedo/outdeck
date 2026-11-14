export type Shortcut = { action: "undo" | "redo" | "duplicate" | "group" | "ungroup" | "delete" } | { action: "nudge"; dx: number; dy: number };
export function resolveShortcut(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "isComposing">): Shortcut | null {
  if (event.isComposing || event.altKey) return null;
  const mod = event.ctrlKey || event.metaKey, key = event.key.toLowerCase();
  if (mod && key === "z") return { action: event.shiftKey ? "redo" : "undo" };
  if (mod && key === "y") return { action: "redo" };
  if (mod && key === "d") return { action: "duplicate" };
  if (mod && key === "g") return { action: event.shiftKey ? "ungroup" : "group" };
  if (mod) return null;
  if (key === "delete" || key === "backspace") return { action: "delete" };
  const amount = event.shiftKey ? 10 : 1;
  if (key === "arrowleft") return { action: "nudge", dx: -amount, dy: 0 };
  if (key === "arrowright") return { action: "nudge", dx: amount, dy: 0 };
  if (key === "arrowup") return { action: "nudge", dx: 0, dy: -amount };
  if (key === "arrowdown") return { action: "nudge", dx: 0, dy: amount };
  return null;
}
