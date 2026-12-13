// Copying a scene (POST /api/scenes/:id/copy): a new scene in the same work with the same source and cast, but no lines.
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { startApp, seedData } = require('../helpers/app.js');

let app;
before(async () => {
  const data = seedData();
  data.scenes[0].source = 'Sam: You are late.\nAlex: Something came up.';
  app = await startApp({ data });
});
after(() => app.stop());

test('copies the work, source and cast under a new ID, right after the original, without lines', async () => {
  const before = app.readData();
  const { status, body } = await app.api('POST', '/api/scenes/S001/copy', { name: ' Rooftop II ' });
  assert.equal(status, 201);
  assert.deepEqual(body, { id: 'S003', workId: 'W001', name: 'Rooftop II', source: before.scenes[0].source, cast: ['Alex', 'Sam'] });

  const after = app.readData();
  assert.deepEqual(after.scenes.map((s) => s.id), ['S001', 'S003', 'S002']);
  assert.equal(after.nextSceneNumber, before.nextSceneNumber + 1);
  assert.equal(after.lines.filter((l) => l.sceneId === 'S003').length, 0);
  assert.deepEqual(after.lines, before.lines);
});

test('the copy has its own cast list but shares the characters with the work', async () => {
  await app.api('PUT', '/api/scenes/S003', { name: 'Rooftop II', cast: ['Alex'] });
  await app.api('PUT', '/api/works/W001/characters/Alex', { name: 'Alex', personality: 'Changed.' });
  assert.deepEqual(app.readData().scenes[0].cast, ['Alex', 'Sam']);
  for (const scene of ['S001', 'S003']) {
    const alex = (await app.api('GET', `/api/scenes/${scene}/characters`)).body.find((c) => c.name === 'Alex');
    assert.equal(alex.personality, 'Changed.', scene);
  }
});

test('needs a name; unknown scene is 404; only POST', async () => {
  assert.equal((await app.api('POST', '/api/scenes/S001/copy', { name: '  ' })).status, 400);
  assert.equal((await app.api('POST', '/api/scenes/S999/copy', { name: 'X' })).status, 404);
  assert.equal((await app.api('GET', '/api/scenes/S001/copy')).status, 405);
});
