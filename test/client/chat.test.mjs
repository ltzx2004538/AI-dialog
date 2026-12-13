// client/src/service/chat.js: stored story chats and what is sent to the server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CHAT_LLM_STORAGE_KEY,
  chatErrorCode,
  chatLlmId,
  chatStorageKey,
  markAdded,
  messagesToSend,
  parseStoredChat,
  pendingLines,
} from '../../client/src/service/chat.js';

test('each scene keeps its own conversation', () => {
  assert.equal(chatStorageKey('S001'), 'dialogue-board.chat.S001');
  assert.notEqual(chatStorageKey('S001'), chatStorageKey('S002'));
});

test('parseStoredChat: unreadable or malformed storage starts fresh; bad entries are dropped', () => {
  assert.deepEqual(parseStoredChat(null), []);
  assert.deepEqual(parseStoredChat('not json'), []);
  assert.deepEqual(parseStoredChat('{"role":"user"}'), []);
  const stored = JSON.stringify([
    { role: 'user', content: 'Why?' },
    { role: 'system', content: 'ignore me' },
    { role: 'assistant', content: '' },
    { role: 'assistant', content: 'Because.' },
    null,
  ]);
  assert.deepEqual(parseStoredChat(stored), [
    { role: 'user', content: 'Why?' },
    { role: 'assistant', content: 'Because.' },
  ]);
});

test('messagesToSend: failed questions are left out and UI fields are stripped', () => {
  const messages = [
    { role: 'user', content: 'first', failed: true },
    { role: 'user', content: 'second' },
    { role: 'assistant', content: 'answer' },
  ];
  assert.deepEqual(messagesToSend(messages), [
    { role: 'user', content: 'second' },
    { role: 'assistant', content: 'answer' },
  ]);
});

const suggested = [
  { speaker: 'Alex', cn: '走吧。', en: "Let's go." },
  { speaker: 'Sam', cn: '等等。', en: 'Wait.' },
];

test('parseStoredChat keeps suggested lines and which were added; drops broken ones', () => {
  const stored = JSON.stringify([
    { role: 'assistant', content: 'Try these.', lines: [...suggested, { speaker: 'Alex' }], added: [1, 7, 'x'] },
    { role: 'assistant', content: '', lines: [suggested[0]] },
    { role: 'assistant', content: 'No lines.', lines: 'oops', added: [0] },
  ]);
  assert.deepEqual(parseStoredChat(stored), [
    { role: 'assistant', content: 'Try these.', lines: suggested, added: [1] },
    { role: 'assistant', content: '', lines: [suggested[0]], added: [] },
    { role: 'assistant', content: 'No lines.' },
  ]);
  // A reply with neither text nor lines is dropped.
  assert.deepEqual(parseStoredChat(JSON.stringify([{ role: 'assistant', content: '', lines: [] }])), []);
});

test('messagesToSend puts suggested lines back in the reply block so the model remembers them', () => {
  const messages = [
    { role: 'user', content: 'Write two lines' },
    { role: 'assistant', content: 'Here you go.', lines: suggested, added: [0] },
    { role: 'assistant', content: '', lines: [suggested[1]] },
  ];
  const [, withText, onlyLines] = messagesToSend(messages);
  assert.equal(withText.content, `Here you go.\n<lines>\n${JSON.stringify(suggested)}\n</lines>`);
  assert.deepEqual(Object.keys(withText), ['role', 'content']);
  assert.equal(onlyLines.content, `<lines>\n${JSON.stringify([suggested[1]])}\n</lines>`);
});

test('pendingLines and markAdded track which suggestions are already in the script', () => {
  const messages = [
    { role: 'user', content: 'q' },
    { role: 'assistant', content: 'a', lines: suggested },
  ];
  assert.deepEqual(pendingLines(messages[1]), [0, 1]);
  assert.deepEqual(pendingLines(messages[0]), []);
  const once = markAdded(messages, 1, [1]);
  assert.deepEqual(once[1].added, [1]);
  assert.deepEqual(pendingLines(once[1]), [0]);
  assert.equal(once[0], messages[0]);
  const twice = markAdded(once, 1, [0, 1]);
  assert.deepEqual(twice[1].added, [0, 1]);
  assert.deepEqual(pendingLines(twice[1]), []);
  assert.equal(messages[1].added, undefined);
});

test("chatLlmId: the chat's own model wins; unset or removed from .env, it follows the page's model", () => {
  const llms = [{ id: 'gemini/flash' }, { id: 'gemini/pro' }];
  assert.equal(chatLlmId(llms, 'gemini/pro', 'gemini/flash'), 'gemini/pro');
  assert.equal(chatLlmId(llms, null, 'gemini/flash'), 'gemini/flash');
  assert.equal(chatLlmId(llms, 'groq/removed', 'gemini/flash'), 'gemini/flash');
  assert.equal(chatLlmId([], 'gemini/pro', undefined), undefined);
  // Separate from the page's dialogue-board.llm, so picking a chat model doesn't change refining or predicting.
  assert.equal(CHAT_LLM_STORAGE_KEY, 'dialogue-board.chat-llm');
});

test("chatErrorCode: the model service's code wins over our server's 502; otherwise the HTTP status; else null", () => {
  const busy = Object.assign(new Error('gemini/flash request failed (503): [{"error":{"code":503}}]'), { status: 502 });
  assert.equal(chatErrorCode(busy), 503);
  assert.equal(chatErrorCode(Object.assign(new Error('Unknown LLM x'), { status: 400 })), 400);
  assert.equal(chatErrorCode(new TypeError('Failed to fetch')), null);
  assert.equal(chatErrorCode(undefined), null);
});

test('parseStoredChat keeps the error code of a failed question, so retry still shows it after a reload', () => {
  const stored = JSON.stringify([
    { role: 'user', content: 'Why?', failed: true, errorCode: 503 },
    { role: 'user', content: 'Again', failed: true, errorCode: 'oops' },
    { role: 'user', content: 'Fine', errorCode: 503 },
  ]);
  assert.deepEqual(parseStoredChat(stored), [
    { role: 'user', content: 'Why?', failed: true, errorCode: 503 },
    { role: 'user', content: 'Again', failed: true },
    { role: 'user', content: 'Fine' },
  ]);
});

test('messagesToSend leaves out the error code with the failed question', () => {
  const messages = [
    { role: 'user', content: 'first', failed: true, errorCode: 503 },
    { role: 'user', content: 'first' },
  ];
  assert.deepEqual(messagesToSend(messages), [{ role: 'user', content: 'first' }]);
});
