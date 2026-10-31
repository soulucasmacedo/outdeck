import { useSyncExternalStore } from 'react';
import { applyCommands, CommandError } from '@outdeck/deck-model';
import type { Command, Deck } from '@outdeck/deck-model';
import { api, apiBase, ApiError, getApiToken } from '../api';
import { appendAssistantDelta, ChatEventParser, completeAssistantMessage, resetAssistantDraft } from './chat-stream';
import type { AgentActivity, ChatItem } from './chat-stream';

export type { AgentActivity, ChatItem } from './chat-stream';

export type Selection = { slide: number; elementId: string | null } | null;
export type JobState = { id: string; kind: 'generate' | 'export'; status: string; progress: number; step: string; error?: string | null };

export interface StudioState {
  status: 'loading' | 'ready' | 'empty' | 'error';
  error: string;
  notice: string;
  deck: Deck | null;
  version: number;
  canUndo: boolean;
  canRedo: boolean;
  saving: boolean;
  saveFailure: string;
  recoverableDraft: boolean;
  selection: Selection;
  focusRequest: number;
  editTextRequest: number;
  chat: ChatItem[];
  sessionId: string | null;
  agentBusy: boolean;
  agentStatus: string;
  agentMode: 'auto' | 'discuss';
  agentActivities: AgentActivity[];
  job: JobState | null;
}

type DocumentResponse = { version: number; deck: Deck; canUndo: boolean; canRedo: boolean };
type ChatHistoryResponse = { sessionId: string | null; messages: Array<{ id: string; role: 'user' | 'assistant'; content: string; turnId: string | null; metadata?: { error?: boolean; errorCode?: string; planId?: string; activities?: AgentActivity[] } }> };
const historyMessages = (history: ChatHistoryResponse): ChatItem[] => history.messages.map((m) => ({
  id: m.id, role: m.role, content: m.content, turnId: m.turnId, planId: m.metadata?.planId, activities: m.metadata?.activities,
  error: Boolean(m.metadata?.error) && m.metadata?.errorCode !== 'AI_CANCELLED', errorCode: m.metadata?.errorCode, interrupted: m.metadata?.errorCode === 'AI_CANCELLED',
}));
const TERMINAL = new Set(['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT']);
const uid = () => Math.random().toString(36).slice(2, 10);

export function createStudioStore(presentationId: string) {
  let state: StudioState = {
    status: 'loading', error: '', notice: '', deck: null, version: 0, canUndo: false, canRedo: false, saving: false,
    selection: null, focusRequest: 0, editTextRequest: 0, chat: [], sessionId: null, agentBusy: false, agentStatus: '', agentMode: 'auto', agentActivities: [], job: null, saveFailure: '', recoverableDraft: false,
  };
  const listeners = new Set<() => void>();
  /** Last deck confirmed by the server; optimistic edits are rebased on it when a request fails. */
  let serverDeck: Deck | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  let pollTimer = 0;
  let disposed = false;
  let saveError = '';
  let editGeneration = 0;
  let chatController: AbortController | null = null;
  type PendingEdit = { commands: Command[]; summary: string; operationId: string };
  const pending = new Map<string, PendingEdit>();
  const draftKey = `outdeck-draft:${presentationId}`;
  const readDraft = (): PendingEdit[] => {
    try { const data = JSON.parse(sessionStorage.getItem(draftKey) ?? '[]'); return Array.isArray(data) ? data.filter((entry) => entry && Array.isArray(entry.commands) && typeof entry.operationId === 'string') : []; }
    catch { return []; }
  };
  const persistPending = () => {
    try { if (pending.size) sessionStorage.setItem(draftKey, JSON.stringify([...pending.values()])); else if (!state.recoverableDraft) sessionStorage.removeItem(draftKey); }
    catch { /* server persistence remains authoritative when browser storage is unavailable */ }
  };

  const set = (patch: Partial<StudioState>) => { state = { ...state, ...patch }; listeners.forEach((listener) => listener()); };
  const base = `/presentations/${presentationId}`;

  function adopt(doc: DocumentResponse, extra: Partial<StudioState> = {}) {
    serverDeck = doc.deck;
    let optimistic = doc.deck;
    try { for (const entry of pending.values()) optimistic = applyCommands(optimistic, entry.commands, 'user').deck; }
    catch {
      persistPending(); pending.clear(); editGeneration += 1;
      optimistic = doc.deck;
      saveError = 'O deck mudou. Recupere o rascunho para revisar suas alterações.';
      extra = { ...extra, recoverableDraft: true, saveFailure: saveError, error: saveError };
    }
    const selection = state.selection && state.selection.slide < doc.deck.slides.length ? state.selection : null;
    set({ deck: optimistic, version: doc.version, canUndo: doc.canUndo, canRedo: doc.canRedo, status: 'ready', selection, saving: pending.size > 0, ...extra });
  }

  async function load() {
    try {
      const [doc, history] = await Promise.all([
        api<DocumentResponse & { status: 'ready' | 'empty' }>(`${base}/document`).then((d) => (d.status === 'empty' ? null : d)),
        api<ChatHistoryResponse>(`${base}/chat`),
      ]);
      set({ sessionId: history.sessionId, chat: historyMessages(history) });
      if (doc) adopt(doc);
      else set({ status: 'empty' });
      if (readDraft().length) set({ recoverableDraft: true, notice: 'Há alterações locais que não foram confirmadas. Você pode recuperá-las.' });
      const detail = await api<{ presentation: { activeJobId?: string | null } }>(base);
      if (detail.presentation.activeJobId) watchJob(detail.presentation.activeJobId, doc ? 'export' : 'generate');
    } catch (err) {
      set({ status: 'error', error: err instanceof Error ? err.message : 'Não foi possível abrir o estúdio.' });
    }
  }

  /** Applies locally right away, then persists in order; failures fall back to the server state. */
  function dispatch(commands: Command[], summary: string, operationId: string = crypto.randomUUID()) {
    if (!state.deck) return;
    if (state.recoverableDraft) { set({ error: 'Recupere ou descarte o rascunho antes de editar.' }); return; }
    const generation = editGeneration;
    try {
      const local = applyCommands(state.deck, commands, 'user').deck;
      pending.set(operationId, { commands, summary, operationId });
      persistPending();
      set({ deck: local, error: '', saving: true });
    } catch (err) {
      set({ error: err instanceof CommandError ? err.message : 'Alteração inválida.' });
      return;
    }
    queue = queue.then(async () => {
      if (generation !== editGeneration) return;
      set({ saving: true });
      try {
        const doc = await api<DocumentResponse>(`${base}/document/ops`, {
          method: 'POST', body: JSON.stringify({ base_version: state.version, operation_id: operationId, summary, commands }),
        });
        serverDeck = doc.deck;
        pending.delete(operationId);
        saveError = '';
        persistPending();
        adopt(doc, { saveFailure: '' });
      } catch (err) {
        editGeneration += 1;
        saveError = err instanceof Error ? err.message : 'Não foi possível salvar a alteração.';
        persistPending(); pending.clear();
        const data = err instanceof ApiError ? err.data : {};
        if (err instanceof ApiError && err.status === 409 && data.deck) {
          adopt({ deck: data.deck as Deck, version: Number(data.version), canUndo: state.canUndo, canRedo: state.canRedo }, { recoverableDraft: true, saveFailure: saveError, notice: 'O deck mudou. Suas alterações locais foram preservadas em um rascunho.' });
        } else {
          if (serverDeck) set({ deck: serverDeck });
          set({ error: saveError, saveFailure: saveError, recoverableDraft: true });
        }
      } finally {
        set({ saving: pending.size > 0 });
      }
    });
  }

  function history(kind: 'undo' | 'redo') {
    queue = queue.then(async () => {
      set({ saving: true });
      try { adopt(await api<DocumentResponse>(`${base}/document/${kind}`, { method: 'POST' })); }
      catch (err) { set({ error: err instanceof Error ? err.message : 'Não foi possível desfazer.' }); }
      finally { set({ saving: false }); }
    });
  }

  function watchJob(jobId: string, kind: JobState['kind']) {
    window.clearTimeout(pollTimer);
    const tick = async () => {
      if (disposed) return;
      try {
        const detail = await api<{ job: { status: string; progressPercentage: number; currentStep: string; errorMessage?: string | null } }>(`/jobs/${jobId}`);
        const job: JobState = { id: jobId, kind, status: detail.job.status, progress: detail.job.progressPercentage, step: detail.job.currentStep, error: detail.job.errorMessage };
        set({ job });
        if (TERMINAL.has(job.status)) {
          if (job.status === 'COMPLETED' && kind === 'generate') { set({ notice: 'Deck criado. Agora você pode refinar slide por slide.' }); await load(); }
          if (job.status === 'COMPLETED' && kind === 'export') set({ notice: 'Exportação pronta: PPTX, PDF e prévias estão na página da apresentação.' });
          return;
        }
      } catch { /* transient: keep polling */ }
      pollTimer = window.setTimeout(tick, 3000);
    };
    void tick();
  }

  async function exportDeck() {
    try {
      await queue;
      if (state.recoverableDraft) throw new Error('Recupere ou descarte o rascunho antes de exportar.');
      if (saveError) throw new Error(`Salve as alterações antes de exportar. ${saveError}`);
      const { jobId } = await api<{ jobId: string }>(`${base}/document/export`, { method: 'POST', body: JSON.stringify({ base_version: state.version }) });
      set({ job: { id: jobId, kind: 'export', status: 'RENDERING_PPTX', progress: 40, step: 'Exportando' } });
      watchJob(jobId, 'export');
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Não foi possível exportar.' });
    }
  }

  async function sendChat(message: string, planId?: string) {
    const text = message.trim();
    if (!text || state.agentBusy) return;
    const controller = new AbortController();
    chatController = controller;
    const requestMode = planId ? 'auto' : state.agentMode;
    const knownMessageIds = new Set(state.chat.map((item) => item.id));
    let assistantId: string | undefined;
    let completed = false;
    let reportedError = false;
    const finishActivities = (failed = false) => state.agentActivities.map((item) => item.status === 'running' ? { ...item, status: failed ? 'error' as const : 'complete' as const } : item);
    const interruptDraft = () => set({ chat: state.chat.map((item) => item.streaming ? { ...item, streaming: false, interrupted: true, activities: finishActivities(true) } : item) });
    const reportError = (content: string, messageId?: string) => {
      if (reportedError) return;
      reportedError = true;
      if (messageId && state.chat.some((item) => item.id === messageId && (item.error || item.errorCode))) return;
      interruptDraft();
      set({ chat: [...state.chat, { id: uid(), role: 'assistant', content, error: true, activities: assistantId ? undefined : finishActivities(true) }] });
    };
    set({ chat: [...state.chat, { id: uid(), role: 'user', content: text }], agentBusy: true, agentStatus: 'Enviando…', agentActivities: [], error: '' });
    try {
      await queue; // let pending manual edits land first so the agent sees them
      controller.signal.throwIfAborted();
      if (state.recoverableDraft || saveError) throw new Error(`Recupere ou salve as alterações antes de continuar.${saveError ? ` ${saveError}` : ''}`);
      const slide = state.selection && state.deck ? state.deck.slides[state.selection.slide] : undefined;
      const response = await fetch(`${apiBase}${base}/chat`, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', Authorization: `Bearer ${getApiToken()}` },
        body: JSON.stringify({
          message: text,
          mode: requestMode,
          ...(planId ? { plan_id: planId } : {}),
          ...(state.sessionId ? { session_id: state.sessionId } : {}),
          ...(slide ? { focus_slide_id: slide.id } : {}),
          ...(state.selection?.elementId ? { selected_element_id: state.selection.elementId } : {}),
        }),
      });
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message || `O agente não respondeu (${response.status}).`);
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const parser = new ChatEventParser();
      const consume = (events: Array<{ event: string; data: string }>) => {
        for (const { event, data } of events) {
          const payload = JSON.parse(data);
          if (event === 'session') set({ sessionId: payload.sessionId });
          else if (event === 'status') set({ agentStatus: payload.text });
          else if (event === 'activity') {
            const activity = payload as AgentActivity;
            if (!activity.id || !activity.label || !['running', 'complete', 'error'].includes(activity.status)) continue;
            const found = state.agentActivities.some((item) => item.id === activity.id);
            set({ agentActivities: found ? state.agentActivities.map((item) => item.id === activity.id ? activity : item) : [...state.agentActivities, activity] });
          } else if (event === 'assistant_delta') {
            assistantId = payload.messageId || assistantId || uid();
            if (typeof payload.delta === 'string') set({ chat: appendAssistantDelta(state.chat, assistantId!, payload.delta) });
          } else if (event === 'assistant_reset') {
            assistantId = payload.messageId || assistantId;
            if (assistantId) set({ chat: resetAssistantDraft(state.chat, assistantId) });
          } else if (event === 'document') adopt(payload);
          else if (event === 'job') watchJob(payload.jobId, 'generate');
          else if (event === 'message') {
            const id = payload.id || payload.messageId || assistantId || uid();
            // The final, persisted message replaces its streamed draft in the same row.
            const chat = assistantId && assistantId !== id ? state.chat.map((item) => item.id === assistantId ? { ...item, id } : item) : state.chat;
            set({ chat: completeAssistantMessage(chat, { id, role: 'assistant', content: String(payload.content ?? ''), turnId: payload.turnId, planId: payload.planId,
              error: Boolean(payload.error) && payload.errorCode !== 'AI_CANCELLED', errorCode: payload.errorCode, interrupted: payload.errorCode === 'AI_CANCELLED', activities: finishActivities(Boolean(payload.error)) }) });
            assistantId = undefined;
          } else if (event === 'error') reportError(payload.message || 'Não foi possível concluir a resposta.', payload.messageId);
          else if (event === 'done') completed = true;
        }
      };
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) { consume(parser.push(decoder.decode(), true)); break; }
          consume(parser.push(decoder.decode(value, { stream: true })));
        }
      } finally {
        reader.releaseLock();
      }
      if (!completed && !reportedError) throw new Error('A conexão foi interrompida antes de concluir a resposta. O texto recebido foi preservado.');
    } catch (err) {
      if (controller.signal.aborted) {
        interruptDraft();
        if (!disposed) {
          set({ notice: 'Resposta interrompida. Alterações já confirmadas foram mantidas.' });
          // A command committed just before disconnect remains authoritative.
          try { const doc = await api<DocumentResponse & { status: 'ready' | 'empty' }>(`${base}/document`, { signal: AbortSignal.timeout(2000) }); if (doc.status === 'ready') adopt(doc); } catch { /* next reload reconciles a transient connection failure */ }
          // The server persists a cancellation receipt after aborting its provider call.
          // Briefly allow that receipt to arrive so a paused plan can be resumed here.
          for (let attempt = 0; attempt < 3 && !disposed; attempt += 1) {
            try {
              const history = await api<ChatHistoryResponse>(`${base}/chat`, { signal: AbortSignal.timeout(2000) });
              const last = history.messages[history.messages.length - 1];
              if (last?.role === 'assistant' && last.metadata?.errorCode === 'AI_CANCELLED' && !knownMessageIds.has(last.id)) {
                set({ sessionId: history.sessionId, chat: historyMessages(history) }); break;
              }
            } catch { break; }
            if (attempt < 2) await new Promise((resolve) => window.setTimeout(resolve, 120));
          }
        }
      } else reportError(err instanceof TypeError
        ? 'A conexão foi interrompida antes de concluir a resposta. O texto recebido foi preservado.'
        : err instanceof SyntaxError ? 'Não foi possível interpretar a resposta do agente. O texto recebido foi preservado.'
          : err instanceof Error ? err.message : 'Falha na conversa.');
    } finally {
      if (chatController === controller) chatController = null;
      set({ agentBusy: false, agentStatus: '', agentActivities: [] });
    }
  }

  return {
    getState: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
    load,
    dispatch,
    recoverDraft: () => {
      const draft = readDraft();
      if (!state.deck || !draft.length) return;
      try { let preview = state.deck; for (const entry of draft) preview = applyCommands(preview, entry.commands, 'user').deck; }
      catch (err) { set({ error: `O rascunho precisa de revisão: ${err instanceof Error ? err.message : 'alteração inválida'}` }); return; }
      saveError = ''; set({ recoverableDraft: false, saveFailure: '', error: '', notice: '' });
      for (const entry of draft) dispatch(entry.commands, entry.summary, entry.operationId);
    },
    discardDraft: () => { if (pending.size) return; sessionStorage.removeItem(draftKey); saveError = ''; set({ recoverableDraft: false, saveFailure: '', error: '', notice: '' }); },
    undo: () => history('undo'),
    redo: () => history('redo'),
    exportDeck,
    sendChat,
    stopChat: () => { if (chatController) { set({ agentStatus: 'Interrompendo…' }); chatController.abort(); } },
    setAgentMode: (agentMode: StudioState['agentMode']) => { if (!state.agentBusy) set({ agentMode }); },
    select: (selection: Selection, focus = false) => set({ selection, ...(focus ? { focusRequest: state.focusRequest + 1 } : {}) }),
    requestTextEdit: () => set({ editTextRequest: state.editTextRequest + 1 }),
    clearMessages: () => set({ error: '', notice: '' }),
    dispose: () => { disposed = true; chatController?.abort(); window.clearTimeout(pollTimer); },
  };
}

export type StudioStore = ReturnType<typeof createStudioStore>;

export function useStudio<T>(store: StudioStore, selector: (state: StudioState) => T): T {
  return useSyncExternalStore(store.subscribe, () => selector(store.getState()));
}
