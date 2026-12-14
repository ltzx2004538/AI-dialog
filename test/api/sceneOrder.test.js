// Reordering a work's scene cards (drag and drop on the work page): PUT /api/works/:id/scene-order.
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { startApp } = require('../helpers/app.js');

let app;
before(async () => {
  app = await startApp();
  // Scenes of two works interleaved in the flat list: S001 (W001), S002 (W001), S003 (W002), S004 (W001).
  await app.api('POST', '/api/scenes', { workId: 'W002', name: 'Other work' });
  await app.api('POST', '/api/scenes', { workId: 'W001', name: 'Dock' });
});
after(() => app.stop());

const order = (workId) => app.readData().scenes.filter((s) => s.workId === workId).map((s) => s.id);

test("moves the work's scenes and returns them in the new order; other works' scenes keep their place", async () => {
  const { status, body } = await app.api('PUT', '/api/works/W001/scene-order', { ids: ['S004', 'S001', 'S002'] });
  assert.equal(status, 200);
  assert.deepEqual(body.map((s) => s.id), ['S004', 'S001', 'S002']);
  assert.deepEqual(order('W001'), ['S004', 'S001', 'S002']);
  assert.deepEqual(app.readData().scenes.map((s) => s.id), ['S004', 'S001', 'S003', 'S002']);
  // Nothing else about the scenes changes.
  assert.deepEqual(app.readData().scenes.find((s) => s.id === 'S001').cast, ['Alex', 'Sam']);
  assert.equal(app.readData().nextSceneNumber, 5);
});

test('the IDs must list every scene of the work exactly once', async () => {
  const bad = [{}, { ids: 'S001' }, { ids: ['S001', 'S002'] }, { ids: ['S001', 'S002', 'S002'] }, { ids: ['S001', 'S002', 'S003'] }];
  for (const body of bad) assert.equal((await app.api('PUT', '/api/works/W001/scene-order', body)).status, 400);
  assert.deepEqual(order('W001'), ['S004', 'S001', 'S002']);
});

test('unknown work is 404, other methods 405', async () => {
  assert.equal((await app.api('PUT', '/api/works/W999/scene-order', { ids: [] })).status, 404);
  assert.equal((await app.api('GET', '/api/works/W001/scene-order')).status, 405);
});
