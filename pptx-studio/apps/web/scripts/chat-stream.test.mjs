import assert from 'node:assert/strict';
import test from 'node:test';
import { appendAssistantDelta, ChatEventParser, completeAssistantMessage, resetAssistantDraft } from '../src/studio/chat-stream.ts';

test('fragmented UTF-8/CRLF SSE preserves streaming text and multi-line data', () => {
  const source = ': heartbeat\r\n\r\nevent: assistant_delta\r\ndata: {"messageId":"reply-1","delta":"Direção: ação e inovação"}\r\n\r\nevent: message\r\ndata: {"id":"reply-1",\r\ndata: "content":"Resposta concluída"}\r\n\r\nevent: done\ndata: {}';
  const bytes = new TextEncoder().encode(source);
  for (const chunkSize of [1, 2, 3, 7, 31, bytes.length]) {
    const decoder = new TextDecoder();
    const parser = new ChatEventParser();
    const frames = [];
    for (let offset = 0; offset < bytes.length; offset += chunkSize) frames.push(...parser.push(decoder.decode(bytes.slice(offset, offset + chunkSize), { stream: true })));
    frames.push(...parser.push(decoder.decode(), true));
    assert.deepEqual(frames.map((frame) => [frame.event, JSON.parse(frame.data)]), [
      ['assistant_delta', { messageId: 'reply-1', delta: 'Direção: ação e inovação' }],
      ['message', { id: 'reply-1', content: 'Resposta concluída' }],
      ['done', {}],
    ]);
  }
});

test('a persisted receipt replaces the streamed proposal without a duplicate assistant row', () => {
  const user = { id: 'user-1', role: 'user', content: 'Melhore este título' };
  let chat = appendAssistantDelta([user], 'reply-1', 'Vou propor ');
  chat = appendAssistantDelta(chat, 'reply-1', 'um título mais direto.');
  assert.equal(chat[1].streaming, true);
  chat = completeAssistantMessage(chat, { id: 'reply-1', role: 'assistant', content: 'Título atualizado.', turnId: 'confirmed-turn' });
  assert.equal(chat.length, 2);
  assert.deepEqual(chat[0], user);
  assert.equal(chat[1].content, 'Título atualizado.');
  assert.equal(chat[1].streaming, false);
  assert.equal(chat[1].turnId, 'confirmed-turn');
});

test('a repaired proposal clears the unconfirmed draft while retaining the conversation', () => {
  const history = [{ id: 'previous', role: 'assistant', content: 'Quer comparar as alternativas?' }, { id: 'user-1', role: 'user', content: 'Sim' }];
  let chat = appendAssistantDelta(history, 'reply-1', 'Primeira proposta inválida');
  chat = resetAssistantDraft(chat, 'reply-1');
  chat = appendAssistantDelta(chat, 'reply-1', 'Proposta corrigida');
  assert.deepEqual(chat.slice(0, 2), history);
  assert.equal(chat.length, 3);
  assert.equal(chat[2].content, 'Proposta corrigida');
});

test('a final message without deltas still keeps the previous unfinished plan receipt distinct', () => {
  const previous = { id: 'previous', role: 'assistant', content: 'Concluí parte do pedido.', planId: 'old-plan' };
  const chat = completeAssistantMessage([previous], { id: 'current', role: 'assistant', content: 'O plano está pausado.', planId: 'current-plan' });
  assert.equal(chat.length, 2);
  assert.equal(chat[0].content, previous.content);
  assert.equal(chat[0].planId, undefined);
  assert.equal(chat[1].planId, 'current-plan');
});
