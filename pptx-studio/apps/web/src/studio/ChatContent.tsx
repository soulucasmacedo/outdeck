import type { ReactNode } from 'react';

/** Small Markdown subset rendered as React nodes; model output is never HTML. */
function inline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokens = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^\s)]+\)|\*[^*\n]+\*)/g;
  let end = 0;
  for (const match of text.matchAll(tokens)) {
    const index = match.index ?? 0;
    if (index > end) nodes.push(text.slice(end, index));
    const token = match[0];
    const key = `${index}:${token.length}`;
    if (token.startsWith('`')) nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    else if (token.startsWith('**')) nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    else if (token.startsWith('*')) nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    else {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      nodes.push(link && /^(https?:\/\/|mailto:)/i.test(link[2])
        ? <a key={key} href={link[2]} target="_blank" rel="noreferrer noopener">{link[1]}</a>
        : token);
    }
    end = index + token.length;
  }
  if (end < text.length) nodes.push(text.slice(end));
  return nodes;
}

export default function ChatContent({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    const key = i;
    if (!line.trim()) { i += 1; continue; }
    if (/^\s*```/.test(line)) {
      const code: string[] = []; i += 1;
      while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]);
      if (i < lines.length) i += 1;
      blocks.push(<pre key={key}><code>{code.join('\n')}</code></pre>); continue;
    }
    const heading = /^#{1,6}\s+(.+)$/.exec(line);
    if (heading) { blocks.push(<h4 key={key}>{inline(heading[1])}</h4>); i += 1; continue; }
    const list = /^\s*(?:([-*])|(\d+)[.)])\s+(.+)$/.exec(line);
    if (list) {
      const ordered = Boolean(list[2]);
      const items: ReactNode[] = [];
      while (i < lines.length) {
        const item = /^\s*(?:([-*])|(\d+)[.)])\s+(.+)$/.exec(lines[i]);
        if (!item || Boolean(item[2]) !== ordered) break;
        items.push(<li key={i}>{inline(item[3])}</li>); i += 1;
      }
      blocks.push(ordered ? <ol key={key} start={Number(list[2])}>{items}</ol> : <ul key={key}>{items}</ul>); continue;
    }
    if (/^>\s?/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) quote.push(lines[i++].replace(/^>\s?/, ''));
      blocks.push(<blockquote key={key}>{inline(quote.join('\n'))}</blockquote>); continue;
    }
    const paragraph = [line]; i += 1;
    while (i < lines.length && lines[i].trim() && !/^\s*(?:```|#{1,6}\s|[-*]\s|\d+[.)]\s|>)/.test(lines[i])) paragraph.push(lines[i++]);
    blocks.push(<p key={key}>{inline(paragraph.join('\n'))}</p>);
  }
  return <div className="studio-chat-content">{blocks}</div>;
}
