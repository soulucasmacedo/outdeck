/** Decodes only the public, top-level reply of a streamed JSON proposal. Never emits commands. */
export function createReplyDecoder(onDelta: (text: string) => void) {
  let depth = 0, inString = false, escaped = false, keyExpected = false, valueExpected = false;
  let role: 'key' | 'reply' | 'skip' = 'skip', key = '', rawKey = '', unicode: string | null = null;
  let content = '', pendingSurrogate = '', replySeen = false, queued = '';
  const append = (text: string) => {
    let output = pendingSurrogate+text;
    pendingSurrogate = '';
    const last = output.charCodeAt(output.length-1);
    if (last >= 0xd800 && last <= 0xdbff) { pendingSurrogate = output.slice(-1); output = output.slice(0,-1); }
    if (output) { content += output; queued += output; }
  };
  return {
    get content() { return content; },
    reset() { depth = 0; inString = escaped = keyExpected = valueExpected = replySeen = false; role = 'skip'; key = rawKey = content = pendingSurrogate = queued = ''; unicode = null; },
    push(text: string) {
      for (const ch of text) {
        if (inString) {
          if (unicode !== null) {
            if (!/[0-9a-f]/i.test(ch)) { role = 'skip'; unicode = null; continue; }
            unicode += ch;
            if (unicode.length === 4) { if (role === 'reply') append(String.fromCharCode(parseInt(unicode,16))); unicode = null; }
            if (role === 'key') rawKey += ch;
            continue;
          }
          if (escaped) {
            escaped = false;
            if (role === 'key') rawKey += ch;
            if (ch === 'u') { unicode = ''; continue; }
            if (role === 'reply') {
              const escapes: Record<string,string> = { '"':'"','\\':'\\','/':'/','n':'\n','r':'\r','t':'\t','b':'\b','f':'\f' };
              if (ch in escapes) append(escapes[ch]); else role = 'skip';
            }
            continue;
          }
          if (ch === '\\') { escaped = true; if (role === 'key') rawKey += ch; continue; }
          if (ch === '"') {
            inString = false;
            if (role === 'key') { try { key = JSON.parse('"'+rawKey+'"'); } catch { key = ''; } keyExpected = false; }
            else if (depth === 1) valueExpected = false;
            continue;
          }
          if (role === 'key') rawKey += ch;
          if (role === 'reply') append(ch);
          continue;
        }
        if (ch === '"') {
          inString = true; rawKey = ''; escaped = false; unicode = null;
          role = depth === 1 && keyExpected ? 'key' : depth === 1 && valueExpected && key === 'reply' && !replySeen ? 'reply' : 'skip';
          if (role === 'reply') replySeen = true;
        } else if (ch === '{' || ch === '[') { depth++; if (depth === 1 && ch === '{') keyExpected = true; }
        else if (ch === '}' || ch === ']') { depth = Math.max(0,depth-1); if(depth === 1) valueExpected = false; }
        else if (ch === ':' && depth === 1) valueExpected = true;
        else if (ch === ',' && depth === 1) { keyExpected = true; valueExpected = false; key = ''; }
      }
      if (queued) { const delta = queued; queued = ''; onDelta(delta); }
    },
  };
}
