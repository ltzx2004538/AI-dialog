// Works: list, create, rename, delete with their scenes and lines.
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { startApp } = require('../helpers/app.js');

let app;
before(async () => {
  app = await startApp();
});
after(() => app.stop());

test('GET /api/works lists works with their characters', async () => {
  const { status, body } = await app.api('GET', '/api/works');
  assert.equal(status, 200);
  assert.deepEqual(body.map((w) => w.id), ['W001', 'W002']);
  assert.deepEqual(body[0].characters.map((c) => c.name), ['Alex', 'Sam', 'Guard']);
});

test('POST /api/works creates a work with the next ID and no characters', async () => {
  const { status, body } = await app.api('POST', '/api/works', { name: ' Desert ' });
  assert.equal(status, 201);
  assert.deepEqual(body, { id: 'W003', name: 'Desert', characters: [] });
  assert.equal(app.readData().nextWorkNumber, 4);
  assert.equal((await app.api('POST', '/api/works', { name: ' ' })).status, 400);
});

test('PUT /api/works/:id renames and keeps the characters', async () => {
  const { status, body } = await app.api('PUT', '/api/works/W001', { name: 'Night City II' });
  assert.equal(status, 200);
  assert.equal(body.name, 'Night City II');
  assert.equal(body.characters.length, 3);
  assert.equal((await app.api('PUT', '/api/works/W001', { name: '' })).status, 400);
  assert.equal((await app.api('PUT', '/api/works/W999', { name: 'x' })).status, 404);
});

test('DELETE /api/works/:id deletes its scenes and their lines; other works keep theirs', async () => {
  const other = await app.api('POST', '/api/scenes', { workId: 'W002', name: 'Elsewhere' });
  await app.api('POST', '/api/lines', { sceneId: other.body.id, speaker: 'Narrator', en: 'Meanwhile.' });

  const { status } = await app.api('DELETE', '/api/works/W001');
  assert.equal(status, 200);
  const data = app.readData();
  assert.deepEqual(data.works.map((w) => w.id), ['W002', 'W003']);
  assert.deepEqual(data.scenes.map((s) => s.id), [other.body.id]);
  assert.deepEqual(data.lines.map((l) => l.sceneId), [other.body.id]);
});

test('work IDs are never reused; unsupported methods', async () => {
  await app.api('DELETE', '/api/works/W003');
  assert.equal((await app.api('POST', '/api/works', { name: 'Again' })).body.id, 'W004');
  assert.equal((await app.api('PATCH', '/api/works/W002', { name: 'x' })).status, 405);
});
