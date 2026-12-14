// The bin: deleted lines wait in data.trash until they are restored or deleted for good. They keep their IDs
// (IDs are never reused anyway), so a restored line is the same line it was.
// Each item is the line plus { deletedAt, after }: after is the ID of the scene line it followed (null when it was
// first), so restoring can put it back where it was.

// Moves a line from data.lines to the bin.
function trashLine(data, index) {
  const line = data.lines[index];
  const sceneLines = data.lines.filter((l) => l.sceneId === line.sceneId);
  const previous = sceneLines[sceneLines.indexOf(line) - 1];
  data.lines.splice(index, 1);
  data.trash.push({ ...line, deletedAt: new Date().toISOString(), after: previous ? previous.id : null });
}

// Where a restored line goes in data.lines. Its neighbour may be in the bin too, so the chain of "after" is followed
// until a line still in the scene (or the scene's start) is found; if the chain is broken, the scene's end.
function restoreIndex(data, item) {
  const seen = new Set();
  let after = item.after;
  while (after) {
    const index = data.lines.findIndex((l) => l.id === after);
    if (index !== -1) return index + 1;
    const trashed = data.trash.find((t) => t.id === after);
    if (!trashed || seen.has(after)) break;
    seen.add(after);
    after = trashed.after;
  }
  const sceneIndexes = data.lines.map((l, i) => (l.sceneId === item.sceneId ? i : -1)).filter((i) => i !== -1);
  if (after === null && sceneIndexes.length) return sceneIndexes[0];
  if (sceneIndexes.length) return sceneIndexes[sceneIndexes.length - 1] + 1;
  return data.lines.length;
}

// Puts the item back into data.lines and returns the line (without the bin's fields).
function restoreLine(data, item) {
  const { deletedAt, after, ...line } = item;
  const index = restoreIndex(data, item);
  // Not removeFromTrash: items that followed this line should keep pointing at it, now that it is back.
  data.trash = data.trash.filter((t) => t !== item);
  data.lines.splice(index, 0, line);
  return line;
}

// Deletes bin items for good. Items that followed a removed one now follow what it followed, so their way back
// to the right place survives.
function removeFromTrash(data, predicate) {
  const removed = data.trash.filter(predicate);
  data.trash = data.trash.filter((t) => !removed.includes(t));
  for (const gone of removed) {
    for (const t of data.trash) if (t.after === gone.id) t.after = gone.after;
  }
}

// A scene's bin, most recently deleted first.
function sceneTrash(data, sceneId) {
  return data.trash.filter((t) => t.sceneId === sceneId).reverse();
}

module.exports = { removeFromTrash, restoreLine, sceneTrash, trashLine };
