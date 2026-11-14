import type { TextRun } from "@outdeck/design-model";

/** Preserve the formatting of unchanged text while replacing the edited range. */
export function replaceTextPreservingRuns(runs: TextRun[], value: string): TextRun[] {
  if (!runs.length) return [];
  const old = Array.from(runs.map(run => run.text).join(""));
  const next = Array.from(value);
  let start = 0;
  while (start < old.length && start < next.length && old[start] === next[start]) start++;
  let end = 0;
  while (end < old.length - start && end < next.length - start && old[old.length - 1 - end] === next[next.length - 1 - end]) end++;
  if (start === old.length && start === next.length) return runs;
  let offset = 0;
  let insertionStyle = runs[0];
  const before: TextRun[] = [], after: TextRun[] = [];
  for (const run of runs) {
    const chars = Array.from(run.text), runStart = offset, runEnd = offset + chars.length;
    if (runStart < start || (start === 0 && runStart === 0)) insertionStyle = run;
    const prefix = chars.slice(0, Math.max(0, Math.min(chars.length, start - runStart))).join("");
    const suffix = chars.slice(Math.max(0, Math.min(chars.length, old.length - end - runStart))).join("");
    if (prefix) before.push({ ...run, text: prefix });
    if (suffix) after.push({ ...run, text: suffix });
    offset = runEnd;
  }
  const inserted = next.slice(start, next.length - end).join("");
  const result = [...before, ...(inserted ? [{ ...insertionStyle, text: inserted }] : []), ...after];
  return result.length ? result : [{ ...insertionStyle, text: "" }];
}
