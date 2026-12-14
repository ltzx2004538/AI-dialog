// Older dialogue.json formats are upgraded on load and written back, so existing data never stops working.
const assert = require('node:assert/strict');
const fs = require('fs');
const { test } = require('node:test');
const { startApp } = require('../helpers/app.js');

test('no data file: starts empty', async () => {
  const app = await startApp({ data: null });
  try {
    assert.deepEqual((await app.api('GET', '/api/works')).body, []);
    assert.deepEqual((await app.api('GET', '/api/scenes')).body, []);
    assert.deepEqual((await app.api('GET', '/api/lines')).body, []);
    assert.equal((await app.api('POST', '/api/works', { name: 'First' })).body.id, 'W001');
  } finally {
    await app.stop();
  }
});

test('a file from before scenes existed: loose lines go into one scene of one work; text/translation become cn/en', async () => {
  const old = {
    nextNumber: 3,
    lines: [
      { id: 'L001', speaker: 'Alex', text: '你好', translation: 'Hello' },
      { id: 'L002', speaker: 'Sam', text: 'Hi there', translation: '你好啊' },
    ],
  };
  const app = await startApp({ data: old });
  try {
    const [work] = (await app.api('GET', '/api/works')).body;
    // No cast in the old file: only the people already speaking, no built-in names.
    assert.deepEqual(work.characters.map((c) => c.name), ['Alex', 'Sam']);
    const scenes = (await app.api('GET', '/api/scenes')).body;
    assert.deepEqual(scenes, [{ id: 'S001', workId: 'W001', name: 'Scene 1', source: '', cast: ['Alex', 'Sam'] }]);
    const lines = (await app.api('GET', '/api/lines')).body;
    assert.deepEqual(lines[0], { id: 'L001', speaker: 'Alex', sceneId: 'S001', cn: '你好', en: 'Hello' });
    assert.deepEqual(lines[1], { id: 'L002', speaker: 'Sam', sceneId: 'S001', cn: '你好啊', en: 'Hi there' });
    // Written back in the new format, and the line counter carried over.
    const data = app.readData();
    assert.equal(data.nextLineNumber, 3);
    assert.equal(data.nextWorkNumber, 2);
    assert.ok(!('text' in data.lines[0]));
  } finally {
    await app.stop();
  }
});

test('character notes are split: links go to source, the rest to personality', async () => {
  const data = {
    nextSceneNumber: 2,
    nextLineNumber: 1,
    scenes: [{ id: 'S001', name: 'Old', characters: [{ name: 'Alex', notes: 'Calm and dry. https://example.com/quotes' }] }],
    lines: [],
  };
  const app = await startApp({ data });
  try {
    const [alex] = (await app.api('GET', '/api/works')).body[0].characters;
    assert.deepEqual(alex, { name: 'Alex', cnName: '', personality: 'Calm and dry.', source: 'https://example.com/quotes', useSource: true });
    assert.equal((await app.api('GET', '/api/scenes')).body[0].source, '');
  } finally {
    await app.stop();
  }
});

test('per-scene casts merge into one work cast; the old file is kept as a backup', async () => {
  const character = (name, fields = {}) => ({ name, cnName: '', personality: '', source: '', useSource: true, ...fields });
  const old = {
    nextSceneNumber: 3,
    nextLineNumber: 3,
    scenes: [
      { id: 'S001', name: 'One', source: 'script', characters: [character('Alex', { personality: 'Calm' }), character('Sam')] },
      { id: 'S002', name: 'Two', source: '', characters: [character('alex', { cnName: '亚历克斯', personality: 'Other' }), character('Kim')] },
    ],
    lines: [
      { id: 'L001', sceneId: 'S001', speaker: 'Alex', cn: '', en: 'Hi.' },
      { id: 'L002', sceneId: 'S002', speaker: 'alex', cn: '', en: 'Hey.' },
    ],
  };
  const app = await startApp({ data: old });
  try {
    await app.api('GET', '/api/works'); // the file is upgraded on the first request
    const data = app.readData();
    assert.deepEqual(data.works, [
      {
        id: 'W001',
        name: 'Work 1',
        characters: [
          // The first scene's values win; empty fields are filled from later scenes.
          character('Alex', { cnName: '亚历克斯', personality: 'Calm' }),
          character('Sam'),
          character('Kim'),
        ],
      },
    ]);
    assert.deepEqual(data.scenes.map((s) => [s.workId, s.cast]), [['W001', ['Alex', 'Sam']], ['W001', ['Alex', 'Kim']]]);
    assert.equal(data.lines[1].speaker, 'Alex');
    assert.deepEqual(Object.keys(data), ['nextWorkNumber', 'nextSceneNumber', 'nextLineNumber', 'works', 'scenes', 'lines', 'trash']);
    assert.deepEqual(JSON.parse(fs.readFileSync(app.files.data + '.before-works.bak', 'utf8')), old);
  } finally {
    await app.stop();
  }
});
