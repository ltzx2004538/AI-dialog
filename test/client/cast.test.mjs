// client/src/service/cast.js: characters live on the work, scenes list names; page state follows what the server did.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addMissingCharacters,
  castCharacters,
  otherCharacters,
  removeFromScenes,
  removeSpeaker,
  renameInScenes,
  renameSpeaker,
  setSceneCast,
  setWorkCharacters,
  speakerLineCounts,
  toggleCastName,
  workCounts,
} from '../../client/src/service/cast.js';

const alex = { name: 'Alex', cnName: '亚历克斯' };
const sam = { name: 'Sam', cnName: '' };
const kim = { name: 'Kim', cnName: '' };
const work = { id: 'W001', name: 'Night', characters: [alex, sam, kim] };
const scenes = [
  { id: 'S001', workId: 'W001', cast: ['Sam', 'Alex'] },
  { id: 'S002', workId: 'W001', cast: ['Alex'] },
  { id: 'S003', workId: 'W002', cast: ['Alex'] },
];
const lines = [
  { id: 'L001', sceneId: 'S001', speaker: 'Alex' },
  { id: 'L002', sceneId: 'S002', speaker: 'Alex' },
  { id: 'L003', sceneId: 'S003', speaker: 'Alex' },
  { id: 'L004', sceneId: 'S001', speaker: 'Sam' },
];

test('castCharacters keeps the cast order; otherCharacters are the rest in work order', () => {
  assert.deepEqual(castCharacters(work, scenes[0]), [sam, alex]);
  assert.deepEqual(otherCharacters(work, scenes[0]), [kim]);
  assert.deepEqual(castCharacters(undefined, scenes[0]), []);
  assert.deepEqual(otherCharacters(work, undefined), []);
});

test('setWorkCharacters / addMissingCharacters change only that work', () => {
  const works = [work, { id: 'W002', characters: [] }];
  assert.deepEqual(setWorkCharacters(works, 'W002', [kim])[1].characters, [kim]);
  const riley = { name: 'Riley' };
  const next = addMissingCharacters(works, 'W001', [alex, riley]);
  assert.deepEqual(next[0].characters.map((c) => c.name), ['Alex', 'Sam', 'Kim', 'Riley']);
  assert.equal(next[1], works[1]);
});

test('setSceneCast stores the names of the returned characters', () => {
  assert.deepEqual(setSceneCast(scenes, 'S002', [alex, kim])[1].cast, ['Alex', 'Kim']);
});

test('rename follows into every scene of the work and their lines, not other works', () => {
  const renamed = renameInScenes(scenes, 'W001', 'Alex', 'Alexis');
  assert.deepEqual(renamed.map((s) => s.cast), [['Sam', 'Alexis'], ['Alexis'], ['Alex']]);
  const speakers = renameSpeaker(lines, ['S001', 'S002'], 'Alex', 'Alexis').map((l) => l.speaker);
  assert.deepEqual(speakers, ['Alexis', 'Alexis', 'Alex', 'Sam']);
});

test('delete takes the character out of the work\'s scenes and drops their lines there', () => {
  assert.deepEqual(removeFromScenes(scenes, 'W001', 'Alex').map((s) => s.cast), [['Sam'], [], ['Alex']]);
  assert.deepEqual(removeSpeaker(lines, ['S001', 'S002'], 'Alex').map((l) => l.id), ['L003', 'L004']);
});

test('speakerLineCounts and workCounts', () => {
  assert.deepEqual(speakerLineCounts(lines, ['S001', 'S002']), { Alex: 2, Sam: 1 });
  assert.deepEqual(workCounts(scenes, lines), { W001: { scenes: 2, lines: 3 }, W002: { scenes: 1, lines: 1 } });
});

test('toggleCastName adds at the end or removes', () => {
  assert.deepEqual(toggleCastName(['Sam'], 'Alex'), ['Sam', 'Alex']);
  assert.deepEqual(toggleCastName(['Sam', 'Alex'], 'Sam'), ['Alex']);
});
