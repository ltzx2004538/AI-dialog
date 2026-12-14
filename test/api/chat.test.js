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
  // Writers asked for no chatter around the blocks.
  assert.match(system, /No small talk, praise, agreement fillers/);
  assert.match(system, /the block is the answer: leave the text above it\s+empty/);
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

test('asked for characters, the reply carries them in their own block; the prompt shows the JSON shape and taken names', async () => {
  const before = app.readData();
  const { status, body } = await app.api('POST', '/api/scenes/S001/chat', ask('帮我生成几个路人人物'));
  assert.equal(status, 200);
  assert.equal(body.reply, 'Mock story reply.');
  assert.deepEqual(body.lines, []);
  assert.deepEqual(body.characters, [
    { name: 'Extra 1', cnName: '路人1', personality: '性格1' },
    { name: 'Extra 2', cnName: '路人2', personality: '性格2' },
  ]);
  const { system } = app.llm.lastRequest();
  assert.match(system, /<characters>\n\[\{"name":"\.\.\.","cnName":"\.\.\.","personality":"\.\.\."\}\]\n<\/characters>/);
  // Guard is in the work but not in this scene: still taken.
  assert.match(system, /none may be: Alex, Sam, Guard, Narrator, Background\./);
  assert.deepEqual(app.readData(), before);
  assert.deepEqual(app.readLog('chat').at(-1).characters, body.characters);
  // A plain discussion has no characters.
  assert.deepEqual((await app.api('POST', '/api/scenes/S001/chat', ask('Why?'))).body.characters, []);
});

test('suggested characters are untrusted: taken, reserved, repeated, blank or too long names are dropped', async () => {
  const characters = [
    { name: 'alex', cnName: '重名', personality: '' },
    { name: 'GUARD', cnName: '作品里已有', personality: '' },
    { name: 'Narrator', cnName: '保留名', personality: '' },
    { name: ' ', cnName: '没名字', personality: '' },
    { name: 'x'.repeat(41), cnName: '太长', personality: '' },
    { name: 'Robber A', cnName: '劫匪A', personality: '凶狠', extra: 'dropped' },
    { name: 'robber a', cnName: '重复', personality: '' },
    { name: 'Robber B' },
    'not an object',
  ];
  app.llm.queueReply({ content: `Four robbers.\n<characters>${JSON.stringify(characters)}</characters>` });
  const { status, body } = await app.api('POST', '/api/scenes/S001/chat', ask('make robbers'));
  assert.equal(status, 200);
  assert.equal(body.reply, 'Four robbers.');
  assert.deepEqual(body.characters, [
    { name: 'Robber A', cnName: '劫匪A', personality: '凶狠' },
    { name: 'Robber B', cnName: '', personality: '' },
  ]);

  const twelve = Array.from({ length: 12 }, (_, i) => ({ name: `Extra ${i}`, cnName: '', personality: '' }));
  app.llm.queueReply({ content: `<characters>${JSON.stringify(twelve)}</characters>` });
  assert.equal((await app.api('POST', '/api/scenes/S001/chat', ask('many'))).body.characters.length, 10);
});

test('a malformed characters block is not an error; a reply that is only usable characters is fine', async () => {
  app.llm.queueReply({ content: 'Here.\n<characters>[{"name": 坏的}]</characters>' });
  const malformed = await app.api('POST', '/api/scenes/S001/chat', ask('characters?'));
  assert.equal(malformed.status, 200);
  assert.equal(malformed.body.reply, 'Here.');
  assert.deepEqual(malformed.body.characters, []);

  app.llm.queueReply({ content: '<characters>[{"name":"Robber C","cnName":"劫匪C","personality":"胆小"}]</characters>' });
  const only = await app.api('POST', '/api/scenes/S001/chat', ask('one robber'));
  assert.equal(only.status, 200);
  assert.equal(only.body.reply, '');
  assert.equal(only.body.characters.length, 1);

  app.llm.queueReply({ content: '<characters>[{"name":"Sam"}]</characters>' });
  assert.equal((await app.api('POST', '/api/scenes/S001/chat', ask('one more'))).status, 502);
});

test('a suggested character can be added to the scene as is, which also adds it to the work', async () => {
  const { body } = await app.api('POST', '/api/scenes/S001/chat', ask('create two extra characters'));
  const added = await app.api('POST', '/api/scenes/S001/characters', body.characters[0]);
  assert.equal(added.status, 201);
  const saved = app.readData();
  assert.ok(saved.scenes.find((s) => s.id === 'S001').cast.includes('Extra 1'));
  const character = saved.works.find((w) => w.id === 'W001').characters.find((c) => c.name === 'Extra 1');
  assert.deepEqual({ cnName: character.cnName, personality: character.personality }, { cnName: '路人1', personality: '性格1' });
  // Next time it is taken, so the model is told not to reuse it.
  await app.api('POST', '/api/scenes/S001/chat', ask('more characters'));
  assert.match(app.llm.lastRequest().system, /none may be: [^\n]*Extra 1/);
});

test('a suggested line with the ID of a line in this scene is a revision; other IDs are dropped, nothing is saved', async () => {
  const before = app.readData();
  const lines = [
    { id: 'L001', speaker: 'Sam', cn: '你又迟到了。', en: 'Late again.' },
    { id: 'l002', speaker: 'Alex', cn: '堵车。', en: 'Traffic.' },
    { id: 'L001', speaker: 'Sam', cn: '重复的', en: 'Same ID twice' },
    { id: 'L003', speaker: 'Narrator', cn: '别的场景', en: 'Other scene' },
    { id: 'L999', speaker: 'Narrator', cn: '编的', en: 'Made up' },
    { speaker: 'Sam', cn: '新的一句', en: 'A new line' },
  ];
  app.llm.queueReply({ content: `<lines>${JSON.stringify(lines)}</lines>` });
  const { status, body } = await app.api('POST', '/api/scenes/S001/chat', ask('把第一句改短一点'));
  assert.equal(status, 200);
  assert.deepEqual(body.lines, [
    { id: 'L001', speaker: 'Sam', cn: '你又迟到了。', en: 'Late again.' },
    { id: 'L002', speaker: 'Alex', cn: '堵车。', en: 'Traffic.' },
    { speaker: 'Sam', cn: '重复的', en: 'Same ID twice' },
    { speaker: 'Narrator', cn: '别的场景', en: 'Other scene' },
    { speaker: 'Narrator', cn: '编的', en: 'Made up' },
    { speaker: 'Sam', cn: '新的一句', en: 'A new line' },
  ]);
  assert.deepEqual(app.readData(), before);
  const { system, messages } = app.llm.lastRequest();
  assert.match(system, /"id": only when the line revises a line already in the scene script/);
  // The script the model reads shows the IDs it may use.
  assert.match(messages[1].content, /\[L001\] Sam:/);
});
