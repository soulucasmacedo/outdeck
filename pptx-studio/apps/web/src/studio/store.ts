import { useSyncExternalStore } from 'react';
import { applyCommands, CommandError } from '@outdeck/deck-model';
import type { Command, Deck } from '@outdeck/deck-model';
import { api, apiBase, ApiError, getApiToken } from '../api';

export type Selection = { slide: number; elementId: string | null } | null;
export type ChatItem = { id: string; role: 'user' | 'assistant'; content: string; turnId?: string | null; error?: boolean; planId?: string };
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
  job: JobState | null;
}

type DocumentResponse = { version: number; deck: Deck; canUndo: boolean; canRedo: boolean };
const TERMINAL = new Set(['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT']);
const uid = () => Math.random().toString(36).slice(2, 10);

export function createStudioStore(presentationId: string) {
  let state: StudioState = {
    status: 'loading', error: '', notice: '', deck: null, version: 0, canUndo: false, canRedo: false, saving: false,
    selection: null, focusRequest: 0, editTextRequest: 0, chat: [], sessionId: null, agentBusy: false, agentStatus: '', job: null, saveFailure: '', recoverableDraft: false,
  };
  const listeners = new Set<() => void>();
  /** Last deck confirmed by the server; optimistic edits are rebased on it when a request fails. */
  let serverDeck: Deck | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  let pollTimer = 0;
  let disposed = false;
  let saveError = '';
  let editGeneration = 0;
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
        api<{ sessionId: string | null; messages: Array<{ id: string; role: 'user' | 'assistant'; content: string; turnId: string | null; metadata?: { error?: boolean; planId?: string } }> }>(`${base}/chat`),
      ]);
      set({ sessionId: history.sessionId, chat: history.messages.map((m) => ({ id: m.id, role: m.role, content: m.content, turnId: m.turnId, planId: m.metadata?.planId, error: Boolean(m.metadata?.error) })) });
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
    set({ chat: [...state.chat, { id: uid(), role: 'user', content: text }], agentBusy: true, agentStatus: 'Enviando…', error: '' });
    await queue; // let pending manual edits land first so the agent sees them
    if (saveError) { set({ agentBusy: false, agentStatus: '', error: `Salve as alterações antes de continuar. ${saveError}` }); return; }
    const slide = state.selection && state.deck ? state.deck.slides[state.selection.slide] : undefined;
    try {
      const response = await fetch(`${apiBase}${base}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', Authorization: `Bearer ${getApiToken()}` },
        body: JSON.stringify({
          message: text,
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
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let boundary;
        while ((boundary = buffer.indexOf('\n\n')) >= 0) {
          const chunk = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const event = /^event: (.+)$/m.exec(chunk)?.[1];
          const data = /^data: (.+)$/m.exec(chunk)?.[1];
          if (!event || !data) continue;
          const payload = JSON.parse(data);
          if (event === 'session') set({ sessionId: payload.sessionId });
          else if (event === 'status') set({ agentStatus: payload.text });
          else if (event === 'document') adopt(payload);
          else if (event === 'job') watchJob(payload.jobId, 'generate');
          else if (event === 'message') set({ chat: [...state.chat.map((item) => ({ ...item, planId: undefined })), { id: uid(), role: 'assistant', content: payload.content, turnId: payload.turnId, planId: payload.planId }] });
          else if (event === 'error') set({ chat: [...state.chat, { id: uid(), role: 'assistant', content: payload.message, error: true }] });
        }
      }
    } catch (err) {
      set({ chat: [...state.chat, { id: uid(), role: 'assistant', content: err instanceof Error ? err.message : 'Falha na conversa.', error: true }] });
    } finally {
      set({ agentBusy: false, agentStatus: '' });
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
    select: (selection: Selection, focus = false) => set({ selection, ...(focus ? { focusRequest: state.focusRequest + 1 } : {}) }),
    requestTextEdit: () => set({ editTextRequest: state.editTextRequest + 1 }),
    clearMessages: () => set({ error: '', notice: '' }),
    dispose: () => { disposed = true; window.clearTimeout(pollTimer); },
  };
}

export type StudioStore = ReturnType<typeof createStudioStore>;

export function useStudio<T>(store: StudioStore, selector: (state: StudioState) => T): T {
  return useSyncExternalStore(store.subscribe, () => selector(store.getState()));
}
