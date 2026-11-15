import { createHash } from 'node:crypto';
import { DesignError } from './design-core.js';
import { requestedDesignCount } from './design-creation-count.js';
import type {DesignDocument} from '@outdeck/design-model';

/** Native node maps are keyed/sorted by ID, never a reading order. Inspect the
 * actual compiled runs in the same scene order used by the source preflight. */
export function nativeContentInSceneOrder(document:DesignDocument,boards:Array<{nodes:Array<{id:string;kind:string}>}>,boardIds:string[]):string[]{
 return boards.flatMap((board,index)=>board.nodes.filter(node=>node.kind==='text').flatMap(node=>{const native=document.nodes[`${boardIds[index]}:${node.id}`];return native?.kind==='text'?[native.text.runs.map(run=>run.text).join('')]:[];}));
}

export interface DesignContentUnit {
  id: string;
  /** Exact source substring; offsets are UTF-16 indices into source_text. */
  text: string;
  start: number;
  end: number;
}
export interface DesignContentPlan {
  version: 1;
  source_kind: 'labelled' | 'long_form';
  source_text: string;
  source_hash: string;
  instruction: string;
  policy: 'preserve' | 'summarize';
  word_count: number;
  units: DesignContentUnit[];
  page_count: {
    mode: 'explicit' | 'automatic';
    requested?: number;
    suggested: number;
    min: number;
    max: number;
    required_pages_estimate: number;
    words_per_page: number;
    exceeds_batch_limit: boolean;
  };
}
export interface DesignContentPlanOptions {
  explicitCount?: number;
  formats?: Array<{ width: number; height: number }>;
  maxArtboards?: number;
}
export interface DesignContentCoverage {
  policy: 'none' | 'preserve' | 'summarize';
  checked_units: number;
  covered_units: number;
  complete: boolean;
}

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const plain = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const wordCount = (value: string) => value.match(/[\p{L}\p{N}]+(?:['’_-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
const canonical = (value: string) => value.normalize('NFC').toLocaleLowerCase('pt-BR').replace(/\s+/gu, ' ').trim();
const commandStart = /^(?:[-*•]\s*)?(?:quero|preciso|crie|criar|gere|gerar|faca|monte|resuma|resumir|sintetize|sintetizar|use|utilize|inclua|coloque|adicione|nao|sem|prefiro|deixe|mantenha|evite|organize|transforme|apresente|formato|paleta|cores|tipografia|estilo|publico|objetivo|instruc)/;

function unwrap(value: string): string {
  let result = value.trim();
  const fenced = /^```(?:text|texto|markdown|md)?[ \t]*\r?\n([\s\S]*?)\r?\n?```[ \t]*$/i.exec(result);
  if (fenced) return fenced[1];
  for (const [start, end] of [['"""', '"""'], ["'''", "'''"], ['“', '”'], ['"', '"'], ['«', '»']]) {
    if (result.startsWith(start) && result.endsWith(end) && result.length > start.length + end.length) {
      result = result.slice(start.length, -end.length).trim();
      break;
    }
  }
  return result;
}

function sourceFromMessage(message: string): { text: string; instruction: string; kind: DesignContentPlan['source_kind'] } | undefined {
  // XML/fenced sections keep following art-direction instructions out of copy.
  const tagged = /<(texto|conteudo|conteúdo|roteiro|source_text)\b[^>]*>([\s\S]*?)<\/\1>/iu.exec(message);
  if (tagged) {
    const text = tagged[2].trim();
    if (text) return { text, instruction: message.slice(0, tagged.index) + message.slice(tagged.index + tagged[0].length), kind: 'labelled' };
  }
  const label = /(?:^|\n|\b(?:com|use|usando|utilize)\s+(?:o\s+)?)(?:[ \t]*)(?:texto(?:\s+(?:integral|completo|original|base|fonte))?|conte[uú]do(?:\s+(?:integral|completo|original|base|fonte))?|roteiro|material(?:\s+(?:original|base|fonte))?)[ \t]*(?::|\r?\n[ \t]*(?:---+|<<<))[ \t]*/iu.exec(message);
  if (label) {
    const start = label.index + label[0].length;
    const remainder = message.slice(start);
    const fence = /^\s*```(?:text|texto|markdown|md)?[ \t]*\r?\n([\s\S]*?)\r?\n?```/i.exec(remainder);
    if (fence) return { text: fence[1], instruction: message.slice(0, label.index) + remainder.slice(fence[0].length), kind: 'labelled' };
    const triple = /^\s*("""|''')([\s\S]*?)\1/.exec(remainder);
    if (triple) return { text: triple[2].trim(), instruction: message.slice(0, label.index) + remainder.slice(triple[0].length), kind: 'labelled' };
    const separator = /^\s*(?:---+[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*---+|<<<[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*>>>)(?=\s|$)/.exec(remainder);
    if (separator) return { text: (separator[1] ?? separator[2]).trim(), instruction: message.slice(0, label.index) + remainder.slice(separator[0].length), kind: 'labelled' };
    const instructionSection = /\r?\n[ \t]*(?:instru[cç][oõ]es|dire[cç][aã]o\s+(?:visual|de\s+arte)|orienta[cç][oõ]es|requisitos\s+(?:visuais|de\s+design))[ \t]*:/iu.exec(remainder);
    const end = instructionSection?.index ?? remainder.length;
    const text = unwrap(remainder.slice(0, end));
    if (text) return { text, instruction: message.slice(0, label.index) + remainder.slice(end), kind: 'labelled' };
  }

  // A topic/command is a brief, not copy. Infer source only from substantial
  // prose, optionally following a short creation instruction and a blank line.
  let candidate = message.trim(), instruction = '';
  const firstBreak = /\r?\n[ \t]*\r?\n/.exec(candidate);
  if (firstBreak && firstBreak.index < 500 && commandStart.test(plain(candidate.slice(0, firstBreak.index).trim()))) {
    instruction = candidate.slice(0, firstBreak.index);
    candidate = candidate.slice(firstBreak.index + firstBreak[0].length).trim();
  }
  if (candidate.length < 900 || wordCount(candidate) < 140) return;
  const paragraphs = candidate.split(/\r?\n[ \t]*\r?\n/).map(value => value.trim()).filter(Boolean);
  const sentences = candidate.match(/[.!?](?:\s|$)/g)?.length ?? 0;
  if (paragraphs.length < 2 && sentences < 4) return;
  const commands = paragraphs.filter(value => commandStart.test(plain(value))).length;
  if (commands / paragraphs.length >= .4) return;
  return { text: candidate, instruction, kind: 'long_form' };
}

function contentPolicy(instruction: string): DesignContentPlan['policy'] {
  const text = plain(instruction);
  if (/\b(?:nao\s+(?:resum|sintetiz)|sem\s+(?:resum|sintetiz|cortar|omitir)|(?:texto|conteudo)\s+(?:inteiro|integral|completo)|(?:todo|todo\s+o)\s+(?:texto|conteudo)|todas\s+as\s+informacoes)/.test(text)) return 'preserve';
  return /\b(?:resuma|resumir|sintetize|sintetizar|resumo|versao\s+resumida|principais\s+(?:pontos|ideias))\b/.test(text) ? 'summarize' : 'preserve';
}

/** Contiguous units reconstruct the exact source, including paragraph breaks. */
function contentUnits(source: string, sourceHash: string): DesignContentUnit[] {
  const units: DesignContentUnit[] = [];
  let start = 0;
  while (start < source.length) {
    const remaining = source.slice(start);
    let length = remaining.length;
    const paragraph = /\r?\n[ \t]*\r?\n(?:[ \t]*\r?\n)*/.exec(remaining);
    if (paragraph && paragraph.index + paragraph[0].length <= 900) length = paragraph.index + paragraph[0].length;
    else if (length > 900) {
      const window = remaining.slice(0, 901);
      const sentenceEnds = [...window.matchAll(/[.!?;](?:["'”»)]*)(?:\s+)/g)].map(match => (match.index ?? 0) + match[0].length).filter(end => end >= 400 && end <= 900);
      const whitespace = [...window.matchAll(/\s+/g)].filter(match => (match.index ?? 0) > 0 && (match.index ?? 0) + match[0].length <= 900).at(-1);
      length = sentenceEnds.at(-1) ?? (whitespace ? (whitespace.index ?? 0) + whitespace[0].length : 0);
      if (!length) {
        // Do not split an unbroken word, URL or surrogate pair merely to meet
        // the target length; the native text fitter can report this rare case.
        const nextSpace = /\s+/.exec(remaining);
        length = nextSpace ? nextSpace.index + nextSpace[0].length : remaining.length;
      }
    }
    const end = start + length, text = source.slice(start, end);
    if (!text.trim()) {
      if (units.length) { const previous = units[units.length - 1]; previous.end = end; previous.text += text; previous.id = 'content_' + hash(`${sourceHash}:${previous.start}:${end}:${previous.text}`).slice(0, 20); }
    } else units.push({ id: 'content_' + hash(`${sourceHash}:${start}:${end}:${text}`).slice(0, 20), text, start, end });
    start = end;
  }
  return units;
}

/** A source-backed estimate, not a fixed presentation recipe or output cap. */
export function planDesignContent(message: string, options: DesignContentPlanOptions = {}): DesignContentPlan | undefined {
  const source = sourceFromMessage(message);
  if (!source?.text.trim()) return;
  const policy = contentPolicy(source.instruction), sourceHash = hash(source.text), units = contentUnits(source.text, sourceHash), words = wordCount(source.text);
  const formats = options.formats?.filter(format => Number.isFinite(format.width) && format.width > 0 && Number.isFinite(format.height) && format.height > 0) ?? [];
  const capacity = (format: { width: number; height: number }) => {
    const size = Math.max(.65, Math.min(1.3, Math.sqrt(format.width * format.height / 1_440_000)));
    const ratio = format.width / format.height, aspect = ratio < .8 ? .85 : ratio < 1.2 ? .9 : 1;
    return 85 * size * aspect;
  };
  const wordsPerPage = Math.round(formats.length ? Math.min(...formats.map(capacity)) : 85);
  const targetWords = policy === 'summarize' ? Math.ceil(words * .35) : words;
  const structuralPages = Math.ceil(units.length / (policy === 'summarize' ? 6 : 3));
  const estimated = Math.max(1, Math.ceil(targetWords / wordsPerPage), structuralPages);
  const minimum = Math.max(1, Math.ceil(targetWords / (wordsPerPage * 1.45)), Math.ceil(units.length / (policy === 'summarize' ? 9 : 5)));
  const maximum = Math.max(estimated, Math.ceil(targetWords / (wordsPerPage * .65)), structuralPages);
  const explicit = options.explicitCount ?? requestedDesignCount(source.instruction);
  if (explicit !== undefined && (!Number.isInteger(explicit) || explicit < 1)) throw new DesignError(422, 'DESIGN_CONTENT_COUNT', 'A quantidade de páginas deve ser um número inteiro positivo.');
  const batchLimit = options.maxArtboards && Number.isInteger(options.maxArtboards) && options.maxArtboards > 0 ? options.maxArtboards : 12;
  const suggested = explicit ?? estimated;
  return { version: 1, source_kind: source.kind, source_text: source.text, source_hash: sourceHash, instruction: source.instruction, policy, word_count: words, units,
    page_count: { mode: explicit === undefined ? 'automatic' : 'explicit', ...(explicit === undefined ? {} : { requested: explicit }), suggested, min: explicit ?? minimum, max: explicit ?? maximum, required_pages_estimate: estimated, words_per_page: wordsPerPage, exceeds_batch_limit: suggested > batchLimit } };
}

export function resolveDesignContentReference(plan: DesignContentPlan | undefined, contentRef: string): string {
  const unit = plan?.units.find(item => item.id === contentRef);
  if (!unit) throw new DesignError(422, 'DESIGN_CONTENT_REFERENCE', `A unidade de conteúdo ${String(contentRef).slice(0, 80)} não pertence ao texto fornecido neste pedido.`);
  return unit.text;
}

function occurrence(haystack: string, needle: string): number {
  let at = haystack.indexOf(needle);
  const word = (value: string) => /[\p{L}\p{N}]/u.test(value);
  while (at !== -1) {
    const end = at + needle.length;
    if ((!word(needle[0]) || at === 0 || !word(haystack[at - 1])) && (!word(needle[needle.length - 1]) || end === haystack.length || !word(haystack[end]))) return at;
    at = haystack.indexOf(needle, at + 1);
  }
  return -1;
}

/** Check actual rendered/native text, in reading order; declared IDs are never
 * evidence of coverage. Only case and whitespace may vary in preserve mode. */
export function assertDesignContentCoverage(plan: DesignContentPlan | undefined, texts: string[]): DesignContentCoverage {
  if (!plan) return { policy: 'none', checked_units: 0, covered_units: 0, complete: true };
  let available = canonical(texts.filter(text => typeof text === 'string').join(' '));
  if (plan.policy === 'summarize' && available) return { policy: 'summarize', checked_units: 0, covered_units: 0, complete: true };
  const missing: DesignContentUnit[] = [];
  // Match larger passages first so a short heading cannot consume a word
  // inside a complete body passage before its own actual heading is visited.
  const pending = plan.units.map(unit => ({ unit, text: canonical(unit.text) })).sort((a, b) => b.text.length - a.text.length);
  for (const { unit, text } of pending) {
    const index = occurrence(available, text);
    if (index < 0) missing.push(unit);
    else available = available.slice(0, index) + '\u0000' + available.slice(index + text.length);
  }
  missing.sort((a, b) => a.start - b.start);
  if (missing.length) throw new DesignError(422, 'DESIGN_CONTENT_MISSING', `A proposta omitiu ou resumiu ${missing.length} unidade(s) do conteúdo fornecido sem autorização. Preserve o texto integral e distribua-o em mais quadros/páginas; não reduza o conteúdo para caber. Unidades pendentes: ${missing.slice(0, 5).map(unit => unit.id).join(', ')}.`);
  return { policy: plan.policy, checked_units: plan.units.length, covered_units: plan.units.length, complete: true };
}
