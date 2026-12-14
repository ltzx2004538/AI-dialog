// Ticked lines in the bin dialog, as a list of line IDs.

export function toggleSelected(selected, id) {
  return selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id];
}

// "Select all" ticks every line, or clears them when all are already ticked.
export function toggleAllSelected(selected, items) {
  if (allSelected(selected, items)) return [];
  return items.map((item) => item.id);
}

export function allSelected(selected, items) {
  return items.length > 0 && items.every((item) => selected.includes(item.id));
}
