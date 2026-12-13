// Characters live on the work; a scene's cast is a list of their names. These keep the page state in step with
// what the server did, without loading everything again.

// The work's characters in the scene's cast order.
export function castCharacters(work, scene) {
  if (!work || !scene) return [];
  return scene.cast.map((name) => work.characters.find((c) => c.name === name)).filter(Boolean);
}

// The work's characters not in the scene yet, in the work's order.
export function otherCharacters(work, scene) {
  if (!work || !scene) return [];
  return work.characters.filter((c) => !scene.cast.includes(c.name));
}

export function setWorkCharacters(works, workId, characters) {
  return works.map((w) => (w.id === workId ? { ...w, characters } : w));
}

// After adding to a scene: a new name was created in the work too, so append whoever the work does not have yet.
export function addMissingCharacters(works, workId, characters) {
  return works.map((w) => {
    if (w.id !== workId) return w;
    const missing = characters.filter((c) => !w.characters.some((known) => known.name === c.name));
    return { ...w, characters: [...w.characters, ...missing] };
  });
}

export function setSceneCast(scenes, sceneId, characters) {
  const cast = characters.map((c) => c.name);
  return scenes.map((s) => (s.id === sceneId ? { ...s, cast } : s));
}

// A work character was renamed: every scene of the work and the lines in them follow.
export function renameInScenes(scenes, workId, from, to) {
  return scenes.map((s) => (s.workId === workId ? { ...s, cast: s.cast.map((n) => (n === from ? to : n)) } : s));
}

export function renameSpeaker(lines, sceneIds, from, to) {
  return lines.map((l) => (sceneIds.includes(l.sceneId) && l.speaker === from ? { ...l, speaker: to } : l));
}

// A work character was deleted: out of every scene of the work, and their lines there are gone.
export function removeFromScenes(scenes, workId, name) {
  return scenes.map((s) => (s.workId === workId ? { ...s, cast: s.cast.filter((n) => n !== name) } : s));
}

export function removeSpeaker(lines, sceneIds, name) {
  return lines.filter((l) => !(sceneIds.includes(l.sceneId) && l.speaker === name));
}

// { [speaker]: number of lines } across the given scenes.
export function speakerLineCounts(lines, sceneIds) {
  const counts = {};
  for (const l of lines) if (sceneIds.includes(l.sceneId)) counts[l.speaker] = (counts[l.speaker] || 0) + 1;
  return counts;
}

// { [workId]: { scenes, lines } } for the works list.
export function workCounts(scenes, lines) {
  const counts = {};
  const workOf = {};
  for (const s of scenes) {
    workOf[s.id] = s.workId;
    counts[s.workId] = counts[s.workId] || { scenes: 0, lines: 0 };
    counts[s.workId].scenes += 1;
  }
  for (const l of lines) if (workOf[l.sceneId]) counts[workOf[l.sceneId]].lines += 1;
  return counts;
}

// Ticking a character adds them at the end of the cast; unticking removes them.
export function toggleCastName(cast, name) {
  return cast.includes(name) ? cast.filter((n) => n !== name) : [...cast, name];
}
