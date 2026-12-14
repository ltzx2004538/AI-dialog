// timeoutMs: give up waiting after this long; the error then has timeout: true so the page can say so in its language.
async function request(method, url, body, timeoutMs) {
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
    });
  } catch (err) {
    if (err.name === 'TimeoutError') throw Object.assign(new Error(err.message), { timeout: true });
    throw err;
  }
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status });
  return data;
}

export const fetchWorks = () => request('GET', '/api/works');
export const createWork = (name) => request('POST', '/api/works', { name });
export const updateWork = (id, name) => request('PUT', `/api/works/${encodeURIComponent(id)}`, { name });
// Also deletes the work's scenes and their lines.
export const deleteWork = (id) => request('DELETE', `/api/works/${encodeURIComponent(id)}`);

export const fetchScenes = () => request('GET', '/api/scenes');
// scene: { workId, name, source, cast }; cast lists names of the work's characters.
export const createScene = (scene) => request('POST', '/api/scenes', scene);
// Left-out source or cast keeps the saved one.
export const updateScene = (id, scene) => request('PUT', `/api/scenes/${encodeURIComponent(id)}`, scene);
export const deleteScene = (id) => request('DELETE', `/api/scenes/${encodeURIComponent(id)}`);
// A new scene in the same work with the same source and cast but no lines; resolves to it.
export const copyScene = (id, name) => request('POST', `/api/scenes/${encodeURIComponent(id)}/copy`, { name });

const nameSuffix = (name) => (name ? `/${encodeURIComponent(name)}` : '');

// Characters ({ name, cnName, personality, source, useSource }) belong to a work; each call resolves to the work's cast.
const charactersUrl = (workId, name) => `/api/works/${encodeURIComponent(workId)}/characters${nameSuffix(name)}`;
export const createCharacter = (workId, character) => request('POST', charactersUrl(workId), character);
// Renaming (character.name !== name) also renames them in every scene's cast and on the work's lines.
export const updateCharacter = (workId, name, character) => request('PUT', charactersUrl(workId, name), character);
// Also takes them out of every scene of the work, with all their lines.
export const deleteCharacter = (workId, name) => request('DELETE', charactersUrl(workId, name));
// Drafts a personality profile from character.source (pasted lines and/or links); nothing is saved.
// Resolves to { personality, references }.
export const generateProfile = (workId, { name, cnName, personality, source, llm }) =>
  request('POST', `/api/works/${encodeURIComponent(workId)}/profile`, { name, cnName, personality, source, llm });

// A scene's cast. Adding a name the work already has adds that character; a new name also creates it in the work.
// Removing takes them out of this scene only, with their lines in it. Both resolve to the scene's characters.
const sceneCastUrl = (sceneId, name) => `/api/scenes/${encodeURIComponent(sceneId)}/characters${nameSuffix(name)}`;
export const addToScene = (sceneId, character) => request('POST', sceneCastUrl(sceneId), character);
export const removeFromScene = (sceneId, name) => request('DELETE', sceneCastUrl(sceneId, name));

export const fetchLines = () => request('GET', '/api/lines');
export const createLine = (line) => request('POST', '/api/lines', line);
export const updateLine = (id, line) => request('PUT', `/api/lines/${encodeURIComponent(id)}`, line);
// Moves the line to its scene's bin; it can be restored from there.
export const deleteLine = (id) => request('DELETE', `/api/lines/${encodeURIComponent(id)}`);

const trashUrl = (sceneId) => `/api/scenes/${encodeURIComponent(sceneId)}/trash`;
// The scene's deleted lines, most recent first: [{ id, sceneId, speaker, cn, en, deletedAt, after }].
export const fetchTrash = (sceneId) => request('GET', trashUrl(sceneId));
// Puts the line back where it was; resolves to { line, lines: the scene's lines in order, cast }.
export const restoreLine = (sceneId, lineId) =>
  request('POST', `${trashUrl(sceneId)}/${encodeURIComponent(lineId)}/restore`);
// Deletes lines in the bin for good; resolves to what is left in the bin.
export const purgeTrash = (sceneId, ids) => request('DELETE', trashUrl(sceneId), { ids });
// ids: every line ID of the scene in the new order. Resolves to the scene's lines in that order.
// ids: every scene ID of the work, in the new order; resolves to the work's scenes.
export const updateSceneOrder = (workId, ids) => request('PUT', `/api/works/${encodeURIComponent(workId)}/scene-order`, { ids });
export const updateLineOrder = (sceneId, ids) => request('PUT', `/api/scenes/${encodeURIComponent(sceneId)}/line-order`, { ids });
// draft: optional edited { cn, en } to refine instead of the saved line. URLs in instruction are fetched as references.
// Resolves to { versions: [{ cn, en }], references: [{ url, ok, chars?, error? }] }.
// preferOriginal: reuse the references' own lines (e.g. a game transcript) when they contain this moment.
export const refineLine = (id, { draft, instruction, styles, llm, preferOriginal }) =>
  request('POST', `/api/lines/${encodeURIComponent(id)}/refine`, { draft, instruction, styles, llm, preferOriginal });

// "Translate only": to ('cn' | 'en') is written from the other language of the line, or of draft when given.
// Resolves to { cn, en }; nothing is saved.
export const translateLine = (id, { draft, to, llm }) =>
  request('POST', `/api/lines/${encodeURIComponent(id)}/translate`, { draft, to, llm });

// Predicts the next count (1-10) lines of a scene; nothing is saved.
// Resolves to { lines: [{ speaker, cn, en }], references: [{ url, ok, chars?, error? }] }.
export const predictLines = (sceneId, { count, instruction, llm, preferOriginal }) =>
  request('POST', `/api/scenes/${encodeURIComponent(sceneId)}/predict`, { count, instruction, llm, preferOriginal });

export const fetchStyles = () => request('GET', '/api/styles');
export const updateStyles = (styles) => request('PUT', '/api/styles', { styles });

export const fetchLlms = () => request('GET', '/api/llms');

// Same as CHAT_TIMEOUT_MS in server/chat.js.
export const CHAT_TIMEOUT_MS = 120000;

// Story chat: messages is the whole conversation, oldest first, ending with the writer's question.
// Resolves to { reply, lines: [{ speaker, cn, en }], references }; nothing is saved. Rejects with timeout: true after 2 minutes.
export const chatAboutScene = (sceneId, { messages, llm }) =>
  request('POST', `/api/scenes/${encodeURIComponent(sceneId)}/chat`, { messages, llm }, CHAT_TIMEOUT_MS);
