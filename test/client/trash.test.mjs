// client/src/service/trash.js: which lines are ticked in the bin dialog.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allSelected, toggleAllSelected, toggleSelected } from '../../client/src/service/trash.js';

const items = [{ id: 'L003' }, { id: 'L001' }];

test('toggleSelected ticks and unticks one line', () => {
  assert.deepEqual(toggleSelected([], 'L001'), ['L001']);
  assert.deepEqual(toggleSelected(['L001', 'L003'], 'L001'), ['L003']);
});

test('select all ticks every line, and clears them when all are ticked', () => {
  assert.deepEqual(toggleAllSelected([], items), ['L003', 'L001']);
  assert.deepEqual(toggleAllSelected(['L001'], items), ['L003', 'L001']);
  assert.deepEqual(toggleAllSelected(['L001', 'L003'], items), []);
});

test('allSelected: only when every line is ticked; an empty bin is never "all selected"', () => {
  assert.equal(allSelected(['L001'], items), false);
  assert.equal(allSelected(['L003', 'L001'], items), true);
  assert.equal(allSelected([], []), false);
});
