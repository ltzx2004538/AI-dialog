// client/src/service/lines.js: composer language split and the reorder rule shared with the server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyLineOrder, replaceSceneLines, splitByLanguage, translationTarget } from '../../client/src/service/lines.js';

test('translationTarget: only a line with exactly one language can be translated', () => {
  assert.equal(translationTarget({ cn: '路上有点事。', en: '' }), 'en');
  assert.equal(translationTarget({ cn: '', en: 'Something came up.' }), 'cn');
  assert.equal(translationTarget({ cn: '  ', en: 'Something came up.' }), 'cn');
  assert.equal(translationTarget({ cn: '路上有点事。', en: 'Something came up.' }), null);
  assert.equal(translationTarget({ cn: '', en: '' }), null);
});

test('splitByLanguage: text with Chinese goes to cn, anything else to en', () => {
  assert.deepEqual(splitByLanguage('你好 Leon'), { cn: '你好 Leon', en: '' });
  assert.deepEqual(splitByLanguage('Hello there.'), { cn: '', en: 'Hello there.' });
  assert.deepEqual(splitByLanguage('123 ...'), { cn: '', en: '123 ...' });
});

test("applyLineOrder: reorders one scene's lines in their own slots; other scenes stay put", () => {
  const lines = [
    { id: 'L001', sceneId: 'S001' },
    { id: 'L002', sceneId: 'S002' },
    { id: 'L003', sceneId: 'S001' },
    { id: 'L004', sceneId: 'S001' },
  ];
  const result = applyLineOrder(lines, 'S001', ['L004', 'L001', 'L003']);
  assert.deepEqual(
    result.map((l) => l.id),
    ['L004', 'L002', 'L001', 'L003']
  );
  assert.equal(result[0], lines[3], 'keeps the same line objects');
  assert.deepEqual(
    lines.map((l) => l.id),
    ['L001', 'L002', 'L003', 'L004'],
    'does not mutate the input'
  );
});

test('replaceSceneLines puts a restored scene in place of its old lines; other scenes keep their order', () => {
  const all = [
    { id: 'L001', sceneId: 'S001' },
    { id: 'L003', sceneId: 'S002' },
    { id: 'L004', sceneId: 'S001' },
    { id: 'L005', sceneId: 'S002' },
  ];
  const restored = [{ id: 'L002', sceneId: 'S001' }, { id: 'L001', sceneId: 'S001' }, { id: 'L004', sceneId: 'S001' }];
  const next = replaceSceneLines(all, 'S001', restored);
  assert.deepEqual(next.filter((l) => l.sceneId === 'S001'), restored);
  assert.deepEqual(next.filter((l) => l.sceneId === 'S002').map((l) => l.id), ['L003', 'L005']);
  assert.deepEqual(next.map((l) => l.id), ['L002', 'L001', 'L004', 'L003', 'L005']);
  // A scene whose lines were all in the bin.
  const empty = replaceSceneLines([{ id: 'L003', sceneId: 'S002' }], 'S001', [{ id: 'L001', sceneId: 'S001' }]);
  assert.deepEqual(empty.map((l) => l.id), ['L003', 'L001']);
});
