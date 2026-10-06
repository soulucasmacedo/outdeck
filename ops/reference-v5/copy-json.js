const decodeCopyJson = value => {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  if (typeof value !== 'string') throw new Error('A revisão não retornou um objeto JSON.');
  const clean = value.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let quoted = false, escaped = false, safe = '';
  for (const ch of clean) {
    if (quoted && escaped) { safe += ch; escaped = false; continue; }
    if (quoted && ch === '\\') { safe += ch; escaped = true; continue; }
    if (ch === '"') { quoted = !quoted; safe += ch; continue; }
    safe += quoted && ch.charCodeAt(0) < 32 ? JSON.stringify(ch).slice(1, -1) : ch;
  }
  try { return JSON.parse(safe); }
  catch {
    const start = safe.indexOf('{'), end = safe.lastIndexOf('}');
    if (start < 0 || end < start) throw new Error('Copy em JSON inválido.');
    return JSON.parse(safe.slice(start, end + 1));
  }
};
const copyResponseContent = raw => {
  const response = raw?.body ?? raw ?? {};
  if (response.choices?.[0]?.finish_reason === 'length') throw new Error('Copy interrompida pelo limite de tokens.');
  return response.choices?.[0]?.message?.content ?? response.result?.choices?.[0]?.message?.content ?? response.result?.response ?? response.response ?? response.output ?? response.text;
};
