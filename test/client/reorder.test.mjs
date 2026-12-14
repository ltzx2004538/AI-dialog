// client/src/service/reorder.js: the drag-and-drop rules shared by the line list and the scene cards.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyGroupOrder, gridInsertionIndex, isMove, moveId } from '../../client/src/service/reorder.js';

test('isMove: dropping right before or after itself is no move', () => {
  assert.equal(isMove(1, 1), false);
  assert.equal(isMove(1, 2), false);
  assert.equal(isMove(1, 0), true);
  assert.equal(isMove(1, 3), true);
});

test('moveId moves one ID to an insertion index', () => {
  const ids = ['S001', 'S002', 'S003'];
  assert.deepEqual(moveId(ids, 0, 3), ['S002', 'S003', 'S001']);
  assert.deepEqual(moveId(ids, 2, 0), ['S003', 'S001', 'S002']);
  assert.deepEqual(moveId(ids, 0, 2), ['S002', 'S001', 'S003']);
  assert.deepEqual(ids, ['S001', 'S002', 'S003']);
});

test('gridInsertionIndex reads cards in rows, left half of a card means before it', () => {
  // Two rows of two 100x50 cards with 10px gaps.
  const card = (left, top) => ({ left, top, width: 100, bottom: top + 50 });
  const rects = [card(0, 0), card(110, 0), card(0, 60), card(110, 60)];
  assert.equal(gridInsertionIndex(rects, 20, 25), 0);
  assert.equal(gridInsertionIndex(rects, 80, 25), 1);
  assert.equal(gridInsertionIndex(rects, 190, 25), 2);
  assert.equal(gridInsertionIndex(rects, 130, 80), 3);
  assert.equal(gridInsertionIndex(rects, 190, 80), 4);
  // In the gap between rows: before the next row.
  assert.equal(gridInsertionIndex(rects, 190, 55), 2);
  assert.equal(gridInsertionIndex(rects, 0, 500), 4);
  assert.equal(gridInsertionIndex([], 0, 0), 0);
});

test("applyGroupOrder: the group's items swap their slots; others stay put", () => {
  const scenes = [
    { id: 'S001', workId: 'W001' },
    { id: 'S003', workId: 'W002' },
    { id: 'S002', workId: 'W001' },
  ];
  const next = applyGroupOrder(scenes, (s) => s.workId === 'W001', ['S002', 'S001']);
  assert.deepEqual(next.map((s) => s.id), ['S002', 'S003', 'S001']);
});
