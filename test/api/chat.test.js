// Story chat (POST /api/scenes/:id/chat): the browser sends the whole conversation; the reply is plain text, nothing saved.
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { startApp, seedData } = require('../helpers/app.js');

let app;
before(async () => {
  const data = seedData();
  data.scenes[0].source = 'Original script: Sam waits on the roof.';
  app = await startApp({ data });
});
after(() => app.stop());

const ask = (content, history = []) => ({ messages: [...history, { role: 'user', content }] });

test('answers with the scene as context; nothing is saved', async () => {
  const before = app.readData();
  const { status, body } = await app.api('POST', '/api/scenes/S001/chat', ask('Why is Alex late?'));
  assert.equal(status, 200);
  assert.equal(body.reply, 'Mock story reply.');
  assert.deepEqual(body.lines, []);
  assert.ok(body.references.some((r) => r.pasted && r.ok));
  assert.deepEqual(app.readData(), before);

  const { system, messages } = app.llm.lastRequest();
  assert.match(system, /^Story discussion/);
  const context = messages[1].content;
  assert.match(context, /Scene: Rooftop/);
  assert.match(context, /\[L001\] Sam: 你迟到了。/);
  assert.match(context, /Background \(context only\): 雨下得更大了。/);
  assert.match(context, /Alex \(Chinese name: 亚历克斯\): 冷静、话少/);
  assert.match(context, /Sam waits on the roof/);
  // Other scenes' lines stay out.
  assert.doesNotMatch(context, /Stop right there/);
  assert.deepEqual(messages.at(-1), { role: 'user', content: 'Why is Alex late?' });
});

test('earlier turns are sent in order, and only the latest 20 messages are kept (starting with a question)', async () => {
  const history = [
    { role: 'user', content: 'first question' },
    { role: 'assistant', content: 'first answer' },
  ];
  await app.api('POST', '/api/scenes/S001/chat', ask('follow-up', history));
  assert.deepEqual(
    app.llm.lastRequest().messages.slice(-3).map((m) => m.content),
    ['first question', 'first answer', 'follow-up']
  );

  const long = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `turn ${i}` }));
  await app.api('POST', '/api/scenes/S001/chat', ask('latest', long));
  const sent = app.llm.lastRequest().messages.slice(3);
  assert.ok(sent.length <= 20);
  assert.equal(sent[0].role, 'user');
  assert.equal(sent.at(-1).content, 'latest');
  assert.doesNotMatch(sent.map((m) => m.content).join(' '), /turn 0\b/);
});

test('validates the conversation and the scene', async () => {
  assert.equal((await app.api('POST', '/api/scenes/S001/chat', {})).status, 400);
  assert.equal((await app.api('POST', '/api/scenes/S001/chat', { messages: [] })).status, 400);
  assert.equal((await app.api('POST', '/api/scenes/S001/chat', ask('   '))).status, 400);
  assert.equal((await app.api('POST', '/api/scenes/S001/chat', { messages: [{ role: 'system', content: 'x' }] })).status, 400);
  const lastIsAssistant = await app.api('POST', '/api/scenes/S001/chat', {
    messages: [{ role: 'user', content: 'q' }, { role: 'assistant', content: 'a' }],
  });
  assert.equal(lastIsAssistant.status, 400);
  assert.equal((await app.api('POST', '/api/scenes/S999/chat', ask('hi'))).status, 404);
  assert.equal((await app.api('GET', '/api/scenes/S001/chat')).status, 405);
});

test('an empty model reply is a 502; request errors pass through; both are logged', async () => {
  app.llm.queueReply({ content: '   ' });
  const empty = await app.api('POST', '/api/scenes/S001/chat', ask('hello'));
  assert.equal(empty.status, 502);

  app.llm.queueReply({ status: 429, message: 'quota' });
  const quota = await app.api('POST', '/api/scenes/S001/chat', ask('hello again'));
  assert.equal(quota.status, 502);
  assert.match(quota.body.error, /429/);

  const log = app.readLog('chat');
  assert.equal(log.at(-1).question, 'hello again');
  assert.match(log.at(-1).error, /429/);
  assert.match(log.at(-2).error, /empty reply/);
});

test('successful chats are logged with the question and the reply', async () => {
  await app.api('POST', '/api/scenes/S002/chat', ask('What does the guard want?'));
  const entry = app.readLog('chat').at(-1);
  assert.equal(entry.sceneId, 'S002');
  assert.equal(entry.question, 'What does the guard want?');
  assert.equal(entry.reply, 'Mock story reply.');
  assert.equal(entry.turns, 1);
});

test('suggested lines come back separately from the text; the prompt lists the allowed speakers; nothing is saved', async () => {
  const before = app.readData();
  const { status, body } = await app.api('POST', '/api/scenes/S001/chat', ask('Write the next two lines'));
  assert.equal(status, 200);
  assert.equal(body.reply, 'Mock story reply.');
  assert.deepEqual(body.lines, [
    { speaker: 'Alex', cn: '建议1', en: 'Suggested line 1' },
    { speaker: 'Sam', cn: '建议2', en: 'Suggested line 2' },
  ]);
  assert.match(app.llm.lastRequest().system, /"speaker" must be one of: Alex, Sam, Narrator, Background\./);
  assert.deepEqual(app.readData(), before);
  assert.deepEqual(app.readLog('chat').at(-1).lines, body.lines);
});

test('suggested lines are untrusted: unknown speakers and empty lines are dropped, at most 10 are kept', async () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ speaker: 'Narrator', cn: `旁白${i}`, en: '' }));
  const lines = [{ speaker: 'Stranger', cn: '我是谁', en: 'Who am I' }, { speaker: 'Alex', cn: ' ', en: '' }, ...many];
  app.llm.queueReply({ content: `Some thoughts.\n<lines>${JSON.stringify(lines)}</lines>` });
  const { body } = await app.api('POST', '/api/scenes/S001/chat', ask('ideas?'));
  assert.equal(body.reply, 'Some thoughts.');
  assert.equal(body.lines.length, 10);
  assert.ok(body.lines.every((l) => l.speaker === 'Narrator'));
  assert.deepEqual(body.lines[0], { speaker: 'Narrator', cn: '旁白0', en: '' });
});

test('a malformed lines block is not an error: the text is still returned, with no suggestions', async () => {
  app.llm.queueReply({ content: 'Try this.\n<lines>[{"speaker": "Alex", "cn": 坏的}]</lines>' });
  const { status, body } = await app.api('POST', '/api/scenes/S001/chat', ask('ideas?'));
  assert.equal(status, 200);
  assert.deepEqual(body, { ...body, reply: 'Try this.', lines: [] });
});

test('a reply that is only a lines block is fine; a reply with neither text nor usable lines is a 502', async () => {
  app.llm.queueReply({ content: '<lines>[{"speaker":"Sam","cn":"走吧","en":"Let\'s go."}]</lines>' });
  const onlyLines = await app.api('POST', '/api/scenes/S001/chat', ask('just the line'));
  assert.equal(onlyLines.status, 200);
  assert.equal(onlyLines.body.reply, '');
  assert.equal(onlyLines.body.lines.length, 1);

  app.llm.queueReply({ content: '<lines>[{"speaker":"Stranger","cn":"x","en":"x"}]</lines>' });
  assert.equal((await app.api('POST', '/api/scenes/S001/chat', ask('just the line'))).status, 502);
});

test('a model that takes longer than LLM_CHAT_TIMEOUT_MS (2 minutes by default) gives a 502 and is logged', async () => {
  const slow = await startApp({ env: { LLM_CHAT_TIMEOUT_MS: '200', LLM_TIMEOUT_MS: '5000' } });
  try {
    slow.llm.queueReply({ content: 'too late', delayMs: 1000 });
    const { status, body } = await slow.api('POST', '/api/scenes/S001/chat', ask('hello'));
    assert.equal(status, 502);
    assert.match(body.error, /Cannot reach mock\/model-a/);
    assert.ok(slow.readLog('chat').at(-1).error);
  } finally {
    await slow.stop();
  }
});
