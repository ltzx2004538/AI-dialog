// Drag-and-drop reordering shared by the line list and the scene cards. Positions are insertion indexes:
// 0 is before the first item, items.length after the last.

// Dropping an item right before or right after itself leaves the order as it is.
export function isMove(from, to) {
  return to !== from && to !== from + 1;
}

// ids with the item at from moved to the insertion index to.
export function moveId(ids, from, to) {
  const next = [...ids];
  const [id] = next.splice(from, 1);
  next.splice(to > from ? to - 1 : to, 0, id);
  return next;
}

// Cards laid out in a grid, in reading order: the pointer is before the first card that starts below it, or that
// it is beside on the card's left half. rects: the cards' { top, bottom, left, width }.
export function gridInsertionIndex(rects, x, y) {
  const index = rects.findIndex((r) => y < r.top || (y <= r.bottom && x < r.left + r.width / 2));
  if (index === -1) return rects.length;
  return index;
}

// The group's items swap the slots they already take in the flat list (inGroup(item) says which); others stay put.
// Same rule as the server's line-order and scene-order.
export function applyGroupOrder(items, inGroup, ids) {
  const byId = new Map(items.map((item) => [item.id, item]));
  let next = 0;
  return items.map((item) => (inGroup(item) ? byId.get(ids[next++]) : item));
}
