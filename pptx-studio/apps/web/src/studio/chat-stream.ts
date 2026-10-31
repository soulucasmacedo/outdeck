export type AgentActivity = {
  id: string;
  label: string;
  status: 'running' | 'complete' | 'error';
  detail?: string;
};

export type ChatItem = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  turnId?: string | null;
  error?: boolean;
  errorCode?: string;
  planId?: string;
  streaming?: boolean;
  interrupted?: boolean;
  activities?: AgentActivity[];
};

/** SSE framing is independent of network chunks, including CRLF split over reads. */
export class ChatEventParser {
  private buffer = '';
  private event = 'message';
  private data: string[] = [];

  push(text: string, end = false): Array<{ event: string; data: string }> {
    this.buffer += text;
    const events: Array<{ event: string; data: string }> = [];
    const consume = (raw: string) => {
      const line = raw.replace(/\r$/, '');
      if (!line) {
        if (this.data.length) events.push({ event: this.event, data: this.data.join('\n') });
        this.event = 'message'; this.data = [];
        return;
      }
      if (line.startsWith(':')) return;
      const separator = line.indexOf(':');
      const field = separator < 0 ? line : line.slice(0, separator);
      const value = separator < 0 ? '' : line.slice(separator + 1).replace(/^ /, '');
      if (field === 'event') this.event = value || 'message';
      else if (field === 'data') this.data.push(value);
    };
    let boundary: number;
    while ((boundary = this.buffer.indexOf('\n')) >= 0) {
      consume(this.buffer.slice(0, boundary)); this.buffer = this.buffer.slice(boundary + 1);
    }
    if (end) {
      if (this.buffer) consume(this.buffer);
      this.buffer = '';
      consume('');
    }
    return events;
  }
}

export function appendAssistantDelta(chat: ChatItem[], id: string, delta: string): ChatItem[] {
  const previous = chat.find((item) => item.id === id);
  const next: ChatItem = { ...(previous ?? { id, role: 'assistant' }), content: (previous?.content ?? '') + delta, streaming: true, interrupted: false };
  return previous ? chat.map((item) => item.id === id ? next : item) : [...chat, next];
}

export function resetAssistantDraft(chat: ChatItem[], id: string): ChatItem[] {
  // Keep a stable row while a repaired proposal replaces an unconfirmed draft.
  return chat.map((item) => item.id === id ? { ...item, content: '', streaming: true, interrupted: false } : item);
}

export function completeAssistantMessage(chat: ChatItem[], message: ChatItem): ChatItem[] {
  const next = { ...message, streaming: false, interrupted: message.interrupted ?? false };
  const found = chat.some((item) => item.id === message.id);
  const withoutOldPlans = chat.map((item) => item.planId ? { ...item, planId: undefined } : item);
  return found ? withoutOldPlans.map((item) => item.id === message.id ? next : item) : [...withoutOldPlans, next];
}
