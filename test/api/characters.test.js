// Characters belong to a work: add / edit / rename (renames speakers and casts in every scene) / delete (removes them
// from every scene with their lines). A scene's cast picks from them: add an existing or new character, remove one.
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { startApp } = require('../helpers/app.js');

let app;
before(async () => {
  app = await startApp();
});
after(() => app.stop());

test('GET lists the work cast with all character fields', async () => {
  const { status, body } = await app.api('GET', '/api/works/W001/characters');
  assert.equal(status, 200);
  assert.deepEqual(body[0], { name: 'Alex', cnName: '亚历克斯', personality: '冷静、话少', source: '', useSource: true });
});

test('POST adds a character to the work only, trims fields and turns useSource on by default', async () => {
  const { status, body } = await app.api('POST', '/api/works/W001/characters', {
    name: ' Riley ',
    cnName: ' 莱利 ',
    personality: '急躁',
    source: 'https://example.com/riley',
  });
  assert.equal(status, 201);
  assert.deepEqual(body.at(-1), { name: 'Riley', cnName: '莱利', personality: '急躁', source: 'https://example.com/riley', useSource: true });
  assert.ok(!app.readData().scenes.some((s) => s.cast.includes('Riley')));
});

test('names are unique per work (case-insensitive) and cannot be a reserved speaker', async () => {
  assert.equal((await app.api('POST', '/api/works/W001/characters', { name: 'alex' })).status, 400);
  assert.equal((await app.api('POST', '/api/works/W001/characters', { name: 'narrator' })).status, 400);
  assert.equal((await app.api('POST', '/api/works/W001/characters', { name: 'Background' })).status, 400);
  assert.equal((await app.api('POST', '/api/works/W001/characters', { name: ' ' })).status, 400);
  // The same name is fine in another work: casts are separate.
  assert.equal((await app.api('POST', '/api/works/W002/characters', { name: 'Alex' })).status, 201);
});

test('PUT saves personality and useSource: false (a generated profile replaces the source)', async () => {
  const { status, body } = await app.api('PUT', '/api/works/W001/characters/Riley', {
    name: 'Riley',
    cnName: '莱利',
    personality: '性格：急躁',
    source: 'https://example.com/riley',
    useSource: false,
  });
  assert.equal(status, 200);
  assert.equal(body.find((c) => c.name === 'Riley').useSource, false);
});

test('one edit shows in every scene that has the character', async () => {
  await app.api('PUT', '/api/scenes/S002', { name: 'Harbor', cast: ['Guard', 'Alex'] });
  await app.api('PUT', '/api/works/W001/characters/Alex', { name: 'Alex', cnName: '亚历克斯', personality: '更冷静' });
  for (const scene of ['S001', 'S002']) {
    const { body } = await app.api('GET', `/api/scenes/${scene}/characters`);
    assert.equal(body.find((c) => c.name === 'Alex').personality, '更冷静', scene);
  }
});

test('renaming updates the speaker of the work\'s lines and every scene cast', async () => {
  const { status } = await app.api('PUT', '/api/works/W001/characters/Alex', { name: 'Alexis', cnName: '亚历克西斯' });
  assert.equal(status, 200);
  const data = app.readData();
  assert.equal(data.lines.find((l) => l.id === 'L002').speaker, 'Alexis');
  assert.deepEqual(data.scenes.map((s) => s.cast), [['Alexis', 'Sam'], ['Guard', 'Alexis']]);
  // Another work's Alex is a different character.
  assert.ok(data.works[1].characters.some((c) => c.name === 'Alex'));
});

test('renaming to a name already in the work is rejected; keeping the same name is fine', async () => {
  assert.equal((await app.api('PUT', '/api/works/W001/characters/Alexis', { name: 'SAM' })).status, 400);
  assert.equal((await app.api('PUT', '/api/works/W001/characters/Alexis', { name: 'Alexis', personality: 'x' })).status, 200);
});

test('scene POST adds an existing work character by name (any case) without changing them', async () => {
  const { status, body } = await app.api('POST', '/api/scenes/S002/characters', { name: 'riley', personality: 'ignored' });
  assert.equal(status, 201);
  assert.deepEqual(body.map((c) => c.name), ['Guard', 'Alexis', 'Riley']);
  assert.equal(body[2].personality, '性格：急躁');
  assert.equal((await app.api('POST', '/api/scenes/S002/characters', { name: 'Riley' })).status, 400);
});

test('scene POST with a new name creates the character in the work too', async () => {
  const { status, body } = await app.api('POST', '/api/scenes/S001/characters', { name: 'Kim', cnName: '金' });
  assert.equal(status, 201);
  assert.equal(body.at(-1).cnName, '金');
  assert.ok(app.readData().works[0].characters.some((c) => c.name === 'Kim'));
  assert.equal((await app.api('POST', '/api/scenes/S001/characters', { name: 'Narrator' })).status, 400);
});

test('scene DELETE takes the character out of this scene only, with their lines here', async () => {
  await app.api('POST', '/api/lines', { sceneId: 'S002', speaker: 'Sam', en: 'Hi.' }); // speaker outside the cast is allowed
  const { status, body } = await app.api('DELETE', '/api/scenes/S001/characters/Sam');
  assert.equal(status, 200);
  assert.ok(!body.some((c) => c.name === 'Sam'));
  const data = app.readData();
  assert.ok(!data.lines.some((l) => l.sceneId === 'S001' && l.speaker === 'Sam'));
  assert.ok(data.lines.some((l) => l.sceneId === 'S002' && l.speaker === 'Sam'));
  assert.ok(data.works[0].characters.some((c) => c.name === 'Sam'));
  assert.equal((await app.api('PUT', '/api/scenes/S001/characters/Alexis', { name: 'X' })).status, 405);
});

test('work DELETE removes the character from every scene with all their lines in the work', async () => {
  const { status, body } = await app.api('DELETE', '/api/works/W001/characters/Alexis');
  assert.equal(status, 200);
  assert.ok(!body.some((c) => c.name === 'Alexis'));
  const data = app.readData();
  assert.ok(!data.lines.some((l) => l.speaker === 'Alexis'));
  assert.ok(!data.scenes.some((s) => s.cast.includes('Alexis')));
});

test('unknown work, scene or character', async () => {
  assert.equal((await app.api('GET', '/api/works/W999/characters')).status, 404);
  assert.equal((await app.api('GET', '/api/scenes/S999/characters')).status, 404);
  assert.equal((await app.api('PUT', '/api/works/W001/characters/Nobody', { name: 'X' })).status, 404);
  assert.equal((await app.api('DELETE', '/api/works/W001/characters/Nobody')).status, 404);
  assert.equal((await app.api('DELETE', '/api/scenes/S001/characters/Guard')).status, 404);
});
