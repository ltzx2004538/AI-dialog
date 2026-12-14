// The bin: DELETE /api/lines/:id moves a line to data.trash; GET / DELETE /api/scenes/:id/trash and
// POST /api/scenes/:id/trash/:lineId/restore list, empty and restore it.
const assert = require('node:assert/strict');
const { afterEach, beforeEach, test } = require('node:test');
const { startApp } = require('../helpers/app.js');

let app;
beforeEach(async () => {
  app = await startApp();
});
afterEach(() => app.stop());

const order = (sceneId) => app.readData().lines.filter((l) => l.sceneId === sceneId).map((l) => l.id);
const binIds = async (sceneId) => (await app.api('GET', `/api/scenes/${sceneId}/trash`)).body.map((t) => t.id);
const restore = (sceneId, lineId) => app.api('POST', `/api/scenes/${sceneId}/trash/${lineId}/restore`);

test('deleting a line moves it to its scene\'s bin, newest first; other scenes\' bins stay apart', async () => {
  assert.equal((await app.api('DELETE', '/api/lines/L002')).status, 200);
  await app.api('DELETE', '/api/lines/L001');
  await app.api('DELETE', '/api/lines/L003');

  const data = app.readData();
  assert.deepEqual(data.lines.map((l) => l.id), ['L004']);
  const { status, body } = await app.api('GET', '/api/scenes/S001/trash');
  assert.equal(status, 200);
  assert.deepEqual(body.map((t) => t.id), ['L001', 'L002']);
  assert.equal(body[0].speaker, 'Sam');
  assert.equal(body[0].cn, '你迟到了。');
  assert.ok(Date.parse(body[0].deletedAt));
  assert.deepEqual(await binIds('S002'), ['L003']);
  // Gone from the scene everywhere else.
  assert.equal((await app.api('PUT', '/api/lines/L001', { speaker: 'Sam', cn: 'x' })).status, 404);
});

test('a restored line goes back where it was, with its ID, even if its neighbour was deleted too', async () => {
  // S001 is L001, L002, L004.
  await app.api('DELETE', '/api/lines/L002');
  await app.api('DELETE', '/api/lines/L001');
  const { status, body } = await restore('S001', 'L002');
  assert.equal(status, 200);
  assert.deepEqual(body.line, { id: 'L002', sceneId: 'S001', speaker: 'Alex', cn: '路上有点事。', en: 'Something came up on the way.' });
  // L001 is still in the bin, so L002 goes to the scene's start, where L001 was.
  assert.deepEqual(order('S001'), ['L002', 'L004']);
  assert.deepEqual(body.lines.map((l) => l.id), ['L002', 'L004']);
  await restore('S001', 'L001');
  assert.deepEqual(order('S001'), ['L001', 'L002', 'L004']);
  assert.deepEqual(await binIds('S001'), []);
  assert.deepEqual(order('S002'), ['L003']);
  assert.equal(app.readData().nextLineNumber, 5);
});

test('a line whose neighbour was deleted for good goes after what that neighbour followed', async () => {
  await app.api('DELETE', '/api/lines/L002');
  await app.api('DELETE', '/api/lines/L004');
  await app.api('DELETE', '/api/scenes/S001/trash', { ids: ['L002'] });
  await restore('S001', 'L004');
  assert.deepEqual(order('S001'), ['L001', 'L004']);
});

test('a reordered scene: the line comes back after the line it followed', async () => {
  await app.api('PUT', '/api/scenes/S001/line-order', { ids: ['L004', 'L001', 'L002'] });
  await app.api('DELETE', '/api/lines/L001');
  await app.api('POST', '/api/lines', { sceneId: 'S001', speaker: 'Sam', cn: '新的一句' });
  await restore('S001', 'L001');
  assert.deepEqual(order('S001'), ['L004', 'L001', 'L002', 'L005']);
});

test('deleting from the bin is for good; only listed lines of this scene\'s bin are accepted', async () => {
  await app.api('DELETE', '/api/lines/L001');
  await app.api('DELETE', '/api/lines/L002');
  await app.api('DELETE', '/api/lines/L003');

  const bad = [
    {},
    { ids: [] },
    { ids: 'L001' },
    { ids: ['L001', 'L003'] },
    { ids: ['L004'] },
  ];
  for (const body of bad) assert.equal((await app.api('DELETE', '/api/scenes/S001/trash', body)).status, 400);
  assert.deepEqual(await binIds('S001'), ['L002', 'L001']);

  const { status, body } = await app.api('DELETE', '/api/scenes/S001/trash', { ids: ['L001', 'L002'] });
  assert.equal(status, 200);
  assert.deepEqual(body, []);
  assert.deepEqual(app.readData().trash.map((t) => t.id), ['L003']);
  assert.equal((await restore('S001', 'L001')).status, 404);
  // IDs are never reused.
  assert.equal((await app.api('POST', '/api/lines', { sceneId: 'S001', speaker: 'Sam', cn: '再来' })).body.id, 'L005');
});

test('validates scenes, lines and methods', async () => {
  await app.api('DELETE', '/api/lines/L003');
  assert.equal((await app.api('GET', '/api/scenes/S999/trash')).status, 404);
  assert.equal((await restore('S999', 'L003')).status, 404);
  // In the bin, but of another scene.
  assert.equal((await restore('S001', 'L003')).status, 404);
  assert.equal((await restore('S002', 'L001')).status, 404);
  assert.equal((await app.api('PUT', '/api/scenes/S002/trash')).status, 405);
  assert.equal((await app.api('GET', '/api/scenes/S002/trash/L003/restore')).status, 405);
});

test('a speaker who left the cast comes back with the restored line', async () => {
  await app.api('DELETE', '/api/lines/L002');
  // Alex has no lines left in S001, so the cast can drop them.
  assert.equal((await app.api('PUT', '/api/scenes/S001', { name: 'Rooftop', cast: ['Sam'] })).status, 200);
  const { body } = await restore('S001', 'L002');
  assert.deepEqual(body.cast, ['Sam', 'Alex']);
  assert.deepEqual(app.readData().scenes.find((s) => s.id === 'S001').cast, ['Sam', 'Alex']);
});

test('the bin follows characters and scenes: renames, removals and deletions', async () => {
  await app.api('DELETE', '/api/lines/L001');
  await app.api('DELETE', '/api/lines/L002');
  await app.api('DELETE', '/api/lines/L003');

  await app.api('PUT', '/api/works/W001/characters/Sam', { name: 'Samuel' });
  assert.equal(app.readData().trash.find((t) => t.id === 'L001').speaker, 'Samuel');

  // Out of the scene: their lines here are deleted, including those in the bin.
  await app.api('DELETE', '/api/scenes/S001/characters/Alex');
  assert.deepEqual(await binIds('S001'), ['L001']);

  await app.api('DELETE', '/api/works/W001/characters/Samuel');
  assert.deepEqual(await binIds('S001'), []);

  await app.api('DELETE', '/api/scenes/S002');
  assert.deepEqual(app.readData().trash, []);
});

test('deleting a work empties the bins of its scenes', async () => {
  await app.api('DELETE', '/api/lines/L001');
  await app.api('DELETE', '/api/works/W001');
  assert.deepEqual(app.readData().trash, []);
});

test('an older file without a bin gets an empty one', async () => {
  const { trash, ...old } = app.readData();
  const fresh = await startApp({ data: old });
  try {
    assert.deepEqual((await fresh.api('GET', '/api/scenes/S001/trash')).body, []);
    assert.deepEqual(fresh.readData().trash, []);
  } finally {
    await fresh.stop();
  }
});
