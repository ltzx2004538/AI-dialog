// Scenes: list, create in a work (with an optional source script and cast), rename / edit source and cast,
// delete with their lines.
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { startApp } = require('../helpers/app.js');

let app;
before(async () => {
  app = await startApp();
});
after(() => app.stop());

test('GET /api/scenes lists scenes with their work, source and cast names', async () => {
  const { status, body } = await app.api('GET', '/api/scenes');
  assert.equal(status, 200);
  assert.deepEqual(body[0], { id: 'S001', workId: 'W001', name: 'Rooftop', source: '', cast: ['Alex', 'Sam'] });
  assert.equal(body[1].id, 'S002');
});

test('POST /api/scenes requires a name and an existing work', async () => {
  const noName = await app.api('POST', '/api/scenes', { workId: 'W001', name: '   ' });
  assert.equal(noName.status, 400);
  assert.match(noName.body.error, /name/);
  const noWork = await app.api('POST', '/api/scenes', { name: 'Train' });
  assert.equal(noWork.status, 400);
  assert.match(noWork.body.error, /work/);
  assert.equal((await app.api('POST', '/api/scenes', { workId: 'W999', name: 'Train' })).status, 400);
});

test('POST /api/scenes creates a scene with the next ID, a source and a cast picked from the work', async () => {
  const { status, body } = await app.api('POST', '/api/scenes', {
    workId: 'W001',
    name: ' Train ',
    source: 'Alex: Go.\nSam: Now?',
    cast: ['Sam', 'Alex', 'Sam'],
  });
  assert.equal(status, 201);
  assert.deepEqual(body, { id: 'S003', workId: 'W001', name: 'Train', source: 'Alex: Go.\nSam: Now?', cast: ['Sam', 'Alex'] });
  assert.equal(app.readData().nextSceneNumber, 4);
});

test('POST /api/scenes without source or cast starts with neither', async () => {
  const { body } = await app.api('POST', '/api/scenes', { workId: 'W001', name: 'Bridge' });
  assert.equal(body.id, 'S004');
  assert.equal(body.source, '');
  assert.deepEqual(body.cast, []);
});

test('the cast can only name characters of the scene\'s own work', async () => {
  const stranger = await app.api('POST', '/api/scenes', { workId: 'W001', name: 'X', cast: ['Nobody'] });
  assert.equal(stranger.status, 400);
  assert.match(stranger.body.error, /Nobody/);
  assert.equal((await app.api('POST', '/api/scenes', { workId: 'W002', name: 'X', cast: ['Alex'] })).status, 400);
  assert.equal((await app.api('POST', '/api/scenes', { workId: 'W001', name: 'X', cast: 'Alex' })).status, 400);
  assert.equal((await app.api('PUT', '/api/scenes/S003', { name: 'Train', cast: ['Nobody'] })).status, 400);
});

test('PUT /api/scenes/:id renames and keeps the source and cast when they are left out', async () => {
  await app.api('PUT', '/api/scenes/S003', { name: 'Train', source: 'original script' });
  const { status, body } = await app.api('PUT', '/api/scenes/S003', { name: 'Night train' });
  assert.equal(status, 200);
  assert.equal(body.name, 'Night train');
  assert.equal(body.source, 'original script');
  assert.deepEqual(body.cast, ['Sam', 'Alex']);
});

test('PUT /api/scenes/:id changes the cast and can clear the source', async () => {
  const { body } = await app.api('PUT', '/api/scenes/S003', { name: 'Night train', source: '', cast: ['Guard'] });
  assert.equal(body.source, '');
  assert.deepEqual(body.cast, ['Guard']);
});

test('PUT /api/scenes/:id cannot drop someone who has lines in the scene', async () => {
  const res = await app.api('PUT', '/api/scenes/S001', { name: 'Rooftop', cast: ['Alex'] });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /Sam/);
  assert.deepEqual(app.readData().scenes[0].cast, ['Alex', 'Sam']);
  // Adding someone and reordering is fine.
  const ok = await app.api('PUT', '/api/scenes/S001', { name: 'Rooftop', cast: ['Sam', 'Alex', 'Guard'] });
  assert.deepEqual(ok.body.cast, ['Sam', 'Alex', 'Guard']);
});

test('PUT /api/scenes/:id rejects an empty name and unknown scenes', async () => {
  assert.equal((await app.api('PUT', '/api/scenes/S001', { name: '' })).status, 400);
  assert.equal((await app.api('PUT', '/api/scenes/S999', { name: 'x' })).status, 404);
});

test('DELETE /api/scenes/:id also deletes its lines; other scenes and the work cast stay', async () => {
  const { status } = await app.api('DELETE', '/api/scenes/S002');
  assert.equal(status, 200);
  const data = app.readData();
  assert.ok(!data.scenes.some((s) => s.id === 'S002'));
  assert.ok(!data.lines.some((l) => l.sceneId === 'S002'));
  assert.ok(data.lines.some((l) => l.sceneId === 'S001'));
  assert.ok(data.works[0].characters.some((c) => c.name === 'Guard'));
});

test('scene IDs are never reused after a delete', async () => {
  await app.api('DELETE', '/api/scenes/S004');
  const { body } = await app.api('POST', '/api/scenes', { workId: 'W001', name: 'Again' });
  assert.equal(body.id, 'S005');
});

test('unsupported methods and unknown API paths', async () => {
  assert.equal((await app.api('PATCH', '/api/scenes/S001', { name: 'x' })).status, 405);
  assert.equal((await app.api('GET', '/api/nothing-here')).status, 404);
});
