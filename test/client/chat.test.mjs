// client/src/service/chat.js: stored story chats and what is sent to the server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CHAT_LLM_STORAGE_KEY,
  chatErrorCode,
  chatLlmId,
  chatStorageKey,
  markAdded,
  markCharactersAdded,
  messagesToSend,
  parseStoredChat,
  pendingCharacters,
  pendingLines,
  replaceTarget,
  replacedLine,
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

const suggestedCharacters = [
  { name: 'Robber A', cnName: '劫匪A', personality: '凶狠' },
  { name: 'Robber B', cnName: '劫匪B', personality: '胆小' },
];

test('parseStoredChat keeps suggested characters and which were added; drops broken ones', () => {
  const stored = JSON.stringify([
    {
      role: 'assistant',
      content: '',
      characters: [...suggestedCharacters, { name: '' }, { name: 'X' }],
      addedCharacters: [0, 5, 'y'],
    },
    { role: 'assistant', content: 'Nobody.', characters: 'oops', addedCharacters: [0] },
  ]);
  assert.deepEqual(parseStoredChat(stored), [
    { role: 'assistant', content: '', characters: suggestedCharacters, addedCharacters: [0] },
    { role: 'assistant', content: 'Nobody.' },
  ]);
  assert.deepEqual(parseStoredChat(JSON.stringify([{ role: 'assistant', content: '', characters: [] }])), []);
});

test('messagesToSend puts suggested characters back in their block, after any lines', () => {
  const [withBoth, onlyCharacters] = messagesToSend([
    { role: 'assistant', content: 'Here.', lines: [suggested[0]], characters: suggestedCharacters, addedCharacters: [1] },
    { role: 'assistant', content: '', characters: [suggestedCharacters[0]] },
  ]);
  assert.equal(
    withBoth.content,
    `Here.\n<lines>\n${JSON.stringify([suggested[0]])}\n</lines>\n<characters>\n${JSON.stringify(suggestedCharacters)}\n</characters>`
  );
  assert.equal(onlyCharacters.content, `<characters>\n${JSON.stringify([suggestedCharacters[0]])}\n</characters>`);
});

test('pendingCharacters and markCharactersAdded track which suggestions are already in the cast', () => {
  const messages = [{ role: 'assistant', content: 'a', characters: suggestedCharacters, lines: suggested }];
  assert.deepEqual(pendingCharacters(messages[0]), [0, 1]);
  const once = markCharactersAdded(messages, 0, [1]);
  assert.deepEqual(once[0].addedCharacters, [1]);
  assert.deepEqual(pendingCharacters(once[0]), [0]);
  // Lines are tracked separately.
  assert.deepEqual(pendingLines(once[0]), [0, 1]);
  assert.deepEqual(pendingCharacters(markCharactersAdded(once, 0, [0, 1])[0]), []);
  assert.equal(messages[0].addedCharacters, undefined);
});

test('revisions keep their id: stored, and sent back to the model in the block', () => {
  const revision = { id: 'L002', speaker: 'Alex', cn: '堵车。', en: 'Traffic.' };
  const stored = JSON.stringify([{ role: 'assistant', content: '', lines: [revision, { ...suggested[0], id: 7 }], added: [] }]);
  assert.deepEqual(parseStoredChat(stored), [{ role: 'assistant', content: '', lines: [revision], added: [] }]);
  const [sent] = messagesToSend([{ role: 'assistant', content: '', lines: [revision, suggested[0]] }]);
  assert.equal(sent.content, `<lines>\n${JSON.stringify([revision, suggested[0]])}\n</lines>`);
});

test('replaceTarget finds the script line a suggestion revises; none for new lines or deleted ones', () => {
  const sceneLines = [{ id: 'L001', sceneId: 'S001', speaker: 'Sam', cn: '你迟到了。', en: 'You are late.' }];
  assert.equal(replaceTarget({ id: 'L001', speaker: 'Sam', cn: 'x', en: 'y' }, sceneLines), sceneLines[0]);
  assert.equal(replaceTarget(suggested[0], sceneLines), null);
  assert.equal(replaceTarget({ id: 'L009', speaker: 'Sam', cn: 'x', en: '' }, sceneLines), null);
});

test('replacedLine keeps the old text for a language the model left empty', () => {
  const target = { id: 'L001', speaker: 'Sam', cn: '你迟到了。', en: 'You are late.' };
  assert.deepEqual(replacedLine({ id: 'L001', speaker: 'Sam', cn: '', en: 'Late again.' }, target), {
    speaker: 'Sam',
    cn: '你迟到了。',
    en: 'Late again.',
  });
  assert.deepEqual(replacedLine({ id: 'L001', speaker: 'Narrator', cn: '新', en: 'New' }, target), {
    speaker: 'Narrator',
    cn: '新',
    en: 'New',
  });
});
