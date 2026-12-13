// Works and scenes are stored as W001 / S001… but the URL uses the plain number: /work/1, /scene/1.
// Scene numbers are global (not per work), so a scene URL never changes.
export function workPath(workId) {
  return `/work/${Number(workId.slice(1))}`;
}

export function workIdFromParam(param) {
  return idFromParam('W', param);
}

export function scenePath(sceneId) {
  return `/scene/${Number(sceneId.slice(1))}`;
}

export function sceneIdFromParam(param) {
  return idFromParam('S', param);
}

function idFromParam(prefix, param) {
  const n = Number(param);
  return Number.isInteger(n) && n > 0 ? prefix + String(n).padStart(3, '0') : null;
}
