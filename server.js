// Local dialogue editor: serves the built React app (dist/) and stores scenes and lines in dialogue.json.
// Start with `npm start`, then open http://localhost:3000
const http = require('http');
const fs = require('fs');
const path = require('path');

// Tests point DIALOGUE_ENV_FILE / DIALOGUE_DATA_FILE (and the ones in server/styles.js, server/aiLog.js)
// at temporary files, so they never read the real API keys or touch the writer's data.
const ENV_FILE = process.env.DIALOGUE_ENV_FILE || path.join(__dirname, '.env');

// Load LLM settings from .env (optional; the app works without it, only refining is disabled).
try {
  process.loadEnvFile(ENV_FILE);
} catch {
  // No .env file.
}

const { chatAboutScene } = require('./server/chat.js');
const { publicLlms } = require('./server/llm.js');
const { predictLines } = require('./server/predict.js');
const { summarizeCharacter } = require('./server/profile.js');
const { refineLine } = require('./server/refine.js');
const { cleanStyles, loadStyles, saveStyles } = require('./server/styles.js');
const { translateLine } = require('./server/translate.js');
const { removeFromTrash, restoreLine, sceneTrash, trashLine } = require('./server/trash.js');

const PORT = process.env.PORT || 3000;
const DATA_FILE = process.env.DIALOGUE_DATA_FILE || path.join(__dirname, 'dialogue.json');
const BACKUP_FILE = DATA_FILE + '.before-works.bak';
const PUBLIC_DIR = path.join(__dirname, 'dist');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};

// Reserved speakers, not characters; keep in sync with client/src/service/speakers.js.
const SPECIAL_SPEAKERS = ['Background', 'Narrator'];

function load() {
  let raw;
  try {
    raw = fs.readFileSync(DATA_FILE, 'utf8');
  } catch {
    return { nextWorkNumber: 1, nextSceneNumber: 1, nextLineNumber: 1, works: [], scenes: [], lines: [], trash: [] };
  }
  const parsed = JSON.parse(raw);
  // Merging per-scene casts into one cast per work can drop a differing personality, so keep the old file once.
  if (!parsed.works && !fs.existsSync(BACKUP_FILE)) fs.writeFileSync(BACKUP_FILE, raw, 'utf8');
  const data = migrate(parsed);
  // Write migrated data back right away, so dialogue.json always shows the current format.
  if (JSON.stringify(data, null, 2) !== raw) save(data);
  return data;
}

function migrate(data) {
  // Files written before scenes existed: keep the line counter and put loose lines into one scene.
  if (!data.scenes) {
    const scenes = data.lines.length ? [{ id: makeId('S', 1), name: 'Scene 1' }] : [];
    data = {
      nextSceneNumber: scenes.length + 1,
      nextLineNumber: data.nextNumber,
      scenes,
      lines: data.lines.map((l) => ({ ...l, sceneId: scenes[0].id })),
    };
  }
  data.lines = data.lines.map(migrateLine);
  if (!data.works) data = groupIntoWork(migrateSceneCasts(data));
  data.works = data.works.map((w) => ({ ...w, characters: w.characters.map(migrateCharacter) }));
  // source (the original script for the scene) came later; keep it right after the name.
  data.scenes = data.scenes.map(({ id, workId, name, source = '', cast = [], ...rest }) => ({ id, workId, name, source, cast, ...rest }));
  // The bin (deleted lines that can still be restored) came later and starts empty.
  if (!Array.isArray(data.trash)) data.trash = [];
  return data;
}

// Before works existed every scene had its own full cast (characters).
function migrateSceneCasts(data) {
  // Each scene kept its own cast. Older files had one shared top-level list of names (seed every scene from it),
  // or none at all: then only the people already speaking in the scene, since the cast is the writer's own.
  const shared = data.characters || [];
  delete data.characters;
  data.scenes = data.scenes.map((s) =>
    s.characters ? s : { ...s, characters: seedCast(shared, data.lines.filter((l) => l.sceneId === s.id)) }
  );
  data.scenes = data.scenes.map((s) => ({ ...s, characters: s.characters.map(migrateCharacter) }));
  return data;
}

// Works came after scenes: all existing scenes go into one work, and their casts merge into the work's cast.
// The same name (any case) is one character; empty fields are filled from later scenes. Speakers take the merged spelling.
function groupIntoWork(data) {
  const characters = [];
  const find = (name) => characters.find((c) => c.name.toLowerCase() === name.toLowerCase());
  for (const scene of data.scenes) {
    for (const character of scene.characters) {
      const known = find(character.name);
      if (!known) characters.push({ ...character });
      else for (const key of ['cnName', 'personality', 'source']) if (!known[key]) known[key] = character[key];
    }
  }
  const works = data.scenes.length ? [{ id: makeId('W', 1), name: 'Work 1', characters }] : [];
  const scenes = data.scenes.map(({ characters: cast, ...scene }) => ({
    ...scene,
    workId: works[0].id,
    cast: [...new Set(cast.map((c) => find(c.name).name))],
  }));
  const lines = data.lines.map((l) => {
    const known = !SPECIAL_SPEAKERS.includes(l.speaker) && find(l.speaker);
    return known ? { ...l, speaker: known.name } : l;
  });
  return { nextWorkNumber: works.length + 1, nextSceneNumber: data.nextSceneNumber, nextLineNumber: data.nextLineNumber, works, scenes, lines };
}

// Base names (strings or characters) plus anyone already speaking in the scene.
function seedCast(base, sceneLines) {
  const blank = (name) => ({ name, cnName: '', personality: '', source: '', useSource: true });
  const cast = base.map((c) => (typeof c === 'string' ? blank(c) : c));
  for (const { speaker } of sceneLines) {
    if (!SPECIAL_SPEAKERS.includes(speaker) && !cast.some((c) => c.name === speaker)) cast.push(blank(speaker));
  }
  return cast;
}

const URL_PATTERN = /https?:\/\/\S+/g;

// Characters used to have one free-text notes field: its links become source, the rest personality.
// cnName (shown before Chinese lines) came later and starts empty; useSource came later too and starts on.
function migrateCharacter(character) {
  let { name, cnName = '', personality = '', source = '' } = character;
  if ('notes' in character) {
    personality = character.notes.replace(URL_PATTERN, '').trim();
    source = (character.notes.match(URL_PATTERN) || []).join('\n');
  }
  return { name, cnName, personality, source, useSource: character.useSource !== false };
}

const CHINESE = /[一-鿿]/;

// Lines written before cn/en existed had { text, translation }: text goes to its own language, translation to the other.
function migrateLine(line) {
  if (!('text' in line)) return line;
  const { text = '', translation = '', ...rest } = line;
  return CHINESE.test(text) ? { ...rest, cn: text, en: translation } : { ...rest, cn: translation, en: text };
}

function save(data) {
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, DATA_FILE);
}

// IDs are never reused, even after a scene or line is deleted.
function makeId(prefix, n) {
  return prefix + String(n).padStart(3, '0');
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
  });
}

// source: the scene's original script, pasted text and/or links; sent to the LLM as a reference when refining or predicting.
// Left out of the result when the body has none, so renaming alone keeps the saved source.
function cleanScene(body) {
  const name = String(body.name || '').trim();
  if (!name) return null;
  return body.source === undefined ? { name } : { name, source: String(body.source || '').trim() };
}

// cnName: Chinese name shown before Chinese lines (name is used when empty).
// personality: traits and way of speaking, sent to the LLM as text.
// source: the character's past lines, pasted text and/or links; used as a reference like a scene's source.
// useSource: false once personality holds a profile made from source, so requests send the short profile only.
function cleanCharacter(body) {
  const name = String(body.name || '').trim();
  if (!name) return null;
  const field = (key) => String(body[key] || '').trim();
  return {
    name,
    cnName: field('cnName'),
    personality: field('personality'),
    source: field('source'),
    useSource: body.useSource !== false,
  };
}

// cast: names of the work's characters in the scene, kept in the order given. Resolves to {} when left out,
// so renaming a scene alone keeps its cast.
function cleanCast(input, work) {
  if (input === undefined) return {};
  if (!Array.isArray(input)) return { error: 'cast must be a list of character names' };
  const cast = [];
  for (const raw of input) {
    const known = work.characters.find((c) => c.name === String(raw).trim());
    if (!known) return { error: `${raw} is not a character of ${work.id}` };
    if (!cast.includes(known.name)) cast.push(known.name);
  }
  return { cast };
}

// Characters live on the work; a scene only lists names. The AI modules read scene.characters, so they get the
// work's characters for the cast, in the cast's order.
function withCharacters(data, scene) {
  const work = data.works.find((w) => w.id === scene.workId);
  const characters = scene.cast.map((name) => work.characters.find((c) => c.name === name)).filter(Boolean);
  return { ...scene, characters };
}

function speakersOf(data, sceneIds) {
  return new Set(data.lines.filter((l) => sceneIds.includes(l.sceneId) && !SPECIAL_SPEAKERS.includes(l.speaker)).map((l) => l.speaker));
}

// A line needs a speaker and at least one of cn / en.
function cleanLine(body) {
  const speaker = String(body.speaker || '').trim();
  const cn = String(body.cn || '').trim();
  const en = String(body.en || '').trim();
  return speaker && (cn || en) ? { speaker, cn, en } : null;
}

// A work holds scenes and the one cast they all pick from. Deleting it deletes its scenes and their lines.
async function handleWorks(req, res, data, id) {
  if (!id && req.method === 'GET') return send(res, 200, data.works);

  if (!id && req.method === 'POST') {
    const name = String((await readBody(req)).name || '').trim();
    if (!name) return send(res, 400, { error: 'name is required' });
    const created = { id: makeId('W', data.nextWorkNumber++), name, characters: [] };
    data.works.push(created);
    save(data);
    return send(res, 201, created);
  }

  const index = data.works.findIndex((w) => w.id === id);
  if (index === -1) return send(res, 404, { error: `work ${id} not found` });

  if (req.method === 'PUT') {
    const name = String((await readBody(req)).name || '').trim();
    if (!name) return send(res, 400, { error: 'name is required' });
    data.works[index] = { ...data.works[index], name };
    save(data);
    return send(res, 200, data.works[index]);
  }

  if (req.method === 'DELETE') {
    const sceneIds = data.scenes.filter((s) => s.workId === id).map((s) => s.id);
    data.works.splice(index, 1);
    data.scenes = data.scenes.filter((s) => s.workId !== id);
    data.lines = data.lines.filter((l) => !sceneIds.includes(l.sceneId));
    removeFromTrash(data, (t) => sceneIds.includes(t.sceneId));
    save(data);
    return send(res, 200, { id });
  }

  send(res, 405, { error: 'method not allowed' });
}

async function handleScenes(req, res, data, id) {
  if (!id && req.method === 'GET') return send(res, 200, data.scenes);

  if (!id && req.method === 'POST') {
    const body = await readBody(req);
    const scene = cleanScene(body);
    if (!scene) return send(res, 400, { error: 'name is required' });
    const work = data.works.find((w) => w.id === body.workId);
    if (!work) return send(res, 400, { error: `work ${body.workId} not found` });
    const { cast = [], error } = cleanCast(body.cast, work);
    if (error) return send(res, 400, { error });
    const created = { id: makeId('S', data.nextSceneNumber++), workId: work.id, source: '', ...scene, cast };
    data.scenes.push(created);
    save(data);
    return send(res, 201, created);
  }

  const index = data.scenes.findIndex((s) => s.id === id);
  if (index === -1) return send(res, 404, { error: `scene ${id} not found` });

  if (req.method === 'PUT') {
    const body = await readBody(req);
    const scene = cleanScene(body);
    if (!scene) return send(res, 400, { error: 'name is required' });
    const { cast, error } = cleanCast(body.cast, data.works.find((w) => w.id === data.scenes[index].workId));
    if (error) return send(res, 400, { error });
    // Taking someone out of the cast would orphan their lines; removing them with their lines is a separate, confirmed step.
    const missing = cast && [...speakersOf(data, [id])].find((name) => !cast.includes(name));
    if (missing) return send(res, 400, { error: `${missing} has lines in this scene and must stay in the cast` });
    data.scenes[index] = { ...data.scenes[index], ...scene, ...(cast && { cast }) };
    save(data);
    return send(res, 200, data.scenes[index]);
  }

  if (req.method === 'DELETE') {
    data.scenes.splice(index, 1);
    data.lines = data.lines.filter((l) => l.sceneId !== id);
    removeFromTrash(data, (t) => t.sceneId === id);
    save(data);
    return send(res, 200, { id });
  }

  send(res, 405, { error: 'method not allowed' });
}

// A big scene continued in a new one: same work, source and cast, none of the lines.
// The copy goes right after the original, so the scene list still reads in story order.
async function handleSceneCopy(req, res, data, scene) {
  if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
  const body = cleanScene(await readBody(req));
  if (!body) return send(res, 400, { error: 'name is required' });
  const created = {
    id: makeId('S', data.nextSceneNumber++),
    workId: scene.workId,
    name: body.name,
    source: scene.source,
    cast: [...scene.cast],
  };
  data.scenes.splice(data.scenes.indexOf(scene) + 1, 0, created);
  save(data);
  send(res, 201, created);
}

async function handleLines(req, res, data, id) {
  if (!id && req.method === 'GET') return send(res, 200, data.lines);

  if (!id && req.method === 'POST') {
    const body = await readBody(req);
    const line = cleanLine(body);
    if (!line) return send(res, 400, { error: 'speaker and cn or en are required' });
    if (!data.scenes.some((s) => s.id === body.sceneId)) {
      return send(res, 400, { error: `scene ${body.sceneId} not found` });
    }
    const created = { id: makeId('L', data.nextLineNumber++), sceneId: body.sceneId, ...line };
    data.lines.push(created);
    save(data);
    return send(res, 201, created);
  }

  const index = data.lines.findIndex((l) => l.id === id);
  if (index === -1) return send(res, 404, { error: `line ${id} not found` });

  if (req.method === 'PUT') {
    const line = cleanLine(await readBody(req));
    if (!line) return send(res, 400, { error: 'speaker and cn or en are required' });
    const { id: lineId, sceneId } = data.lines[index];
    data.lines[index] = { id: lineId, sceneId, ...line };
    save(data);
    return send(res, 200, data.lines[index]);
  }

  // Into the bin, not gone: GET /api/scenes/:id/trash lists it and it can be restored.
  if (req.method === 'DELETE') {
    trashLine(data, index);
    save(data);
    return send(res, 200, { id });
  }

  send(res, 405, { error: 'method not allowed' });
}

// A scene's bin: GET lists the deleted lines (most recent first); DELETE with body.ids deletes those for good.
async function handleTrash(req, res, data, scene) {
  if (req.method === 'GET') return send(res, 200, sceneTrash(data, scene.id));

  if (req.method === 'DELETE') {
    const { ids } = await readBody(req);
    if (!Array.isArray(ids) || !ids.length) return send(res, 400, { error: 'ids must be a non-empty list of line IDs' });
    const inBin = new Set(sceneTrash(data, scene.id).map((t) => t.id));
    const unknown = ids.find((lineId) => !inBin.has(lineId));
    if (unknown) return send(res, 400, { error: `line ${unknown} is not in the bin of ${scene.id}` });
    removeFromTrash(data, (t) => t.sceneId === scene.id && ids.includes(t.id));
    save(data);
    return send(res, 200, sceneTrash(data, scene.id));
  }

  send(res, 405, { error: 'method not allowed' });
}

// Puts a deleted line back where it was (see server/trash.js) and resolves to the scene's lines in order.
// The speaker may have left the cast since; they are still a character of the work (deleting a character
// empties their bin), so they come back into the cast with the line.
async function handleRestore(req, res, data, scene, lineId) {
  if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
  const item = data.trash.find((t) => t.id === lineId && t.sceneId === scene.id);
  if (!item) return send(res, 404, { error: `line ${lineId} not found in the bin of ${scene.id}` });
  const speaker = item.speaker;
  if (!SPECIAL_SPEAKERS.includes(speaker) && !scene.cast.includes(speaker)) {
    const work = data.works.find((w) => w.id === scene.workId);
    if (!work.characters.some((c) => c.name === speaker)) {
      return send(res, 409, { error: `${speaker} is no longer a character of this work` });
    }
    scene.cast.push(speaker);
  }
  const line = restoreLine(data, item);
  save(data);
  send(res, 200, { line, lines: data.lines.filter((l) => l.sceneId === scene.id), cast: scene.cast });
}

async function handleRefine(req, res, data, id) {
  if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
  const target = data.lines.find((l) => l.id === id);
  if (!target) return send(res, 404, { error: `line ${id} not found` });

  const body = await readBody(req);
  const scene = withCharacters(data, data.scenes.find((s) => s.id === target.sceneId));
  // body.draft ({ cn, en }) is the writer's edited version when refining again; the saved line is untouched until they save.
  // The draft replaces the line in the scene script too, so the model never sees two versions of it.
  const draft = body.draft && cleanLine({ speaker: target.speaker, ...body.draft });
  const current = draft ? { ...target, cn: draft.cn, en: draft.en } : target;
  const result = await refineLine({
    scene,
    sceneLines: data.lines.filter((l) => l.sceneId === target.sceneId).map((l) => (l.id === id ? current : l)),
    target: current,
    instruction: String(body.instruction || '').trim(),
    // Styles confirmed in the refine dialog for this request; fall back to the saved defaults.
    styles: cleanStyles(body.styles, 1) || loadStyles(),
    llmId: body.llm || undefined,
    preferOriginal: body.preferOriginal === true,
  });
  send(res, 200, result);
}

// body.ids: every line ID of the scene, in the new order. Lines stay in one flat list, so the scene's lines are
// rearranged in the slots they already take; other scenes' lines do not move. IDs keep their numbers.
async function handleLineOrder(req, res, data, scene) {
  if (req.method !== 'PUT') return send(res, 405, { error: 'method not allowed' });
  const { ids } = await readBody(req);
  const byId = new Map(data.lines.filter((l) => l.sceneId === scene.id).map((l) => [l.id, l]));
  const valid = Array.isArray(ids) && ids.length === byId.size && new Set(ids).size === ids.length && ids.every((id) => byId.has(id));
  if (!valid) return send(res, 400, { error: `ids must list every line of ${scene.id} once` });
  let next = 0;
  data.lines = data.lines.map((l) => (l.sceneId === scene.id ? byId.get(ids[next++]) : l));
  save(data);
  send(res, 200, data.lines.filter((l) => l.sceneId === scene.id));
}

// body.ids: every scene ID of the work, in the new order. Like line-order: the work's scenes swap the slots they
// already take in the flat list, other works' scenes do not move, IDs keep their numbers.
async function handleSceneOrder(req, res, data, work) {
  if (req.method !== 'PUT') return send(res, 405, { error: 'method not allowed' });
  const { ids } = await readBody(req);
  const byId = new Map(data.scenes.filter((s) => s.workId === work.id).map((s) => [s.id, s]));
  const valid = Array.isArray(ids) && ids.length === byId.size && new Set(ids).size === ids.length && ids.every((id) => byId.has(id));
  if (!valid) return send(res, 400, { error: `ids must list every scene of ${work.id} once` });
  let next = 0;
  data.scenes = data.scenes.map((s) => (s.workId === work.id ? byId.get(ids[next++]) : s));
  save(data);
  send(res, 200, data.scenes.filter((s) => s.workId === work.id));
}

// "Translate only": body.to ('cn' | 'en') is written from the other language; body.draft ({ cn, en }) is the writer's
// edited text in the dialog. Returns { cn, en }; nothing is saved until the writer saves in the dialog.
async function handleTranslate(req, res, data, id) {
  if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
  const target = data.lines.find((l) => l.id === id);
  if (!target) return send(res, 404, { error: `line ${id} not found` });
  const body = await readBody(req);
  const draft = body.draft && cleanLine({ speaker: target.speaker, ...body.draft });
  const result = await translateLine({
    scene: withCharacters(data, data.scenes.find((s) => s.id === target.sceneId)),
    target,
    draft: draft || undefined,
    to: body.to,
    llmId: body.llm || undefined,
  });
  send(res, 200, result);
}

// Drafts a character's personality from their line reference; nothing is saved (the writer reviews it in the form).
async function handleProfile(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
  const body = await readBody(req);
  const character = cleanCharacter(body);
  if (!character) return send(res, 400, { error: 'name is required' });
  send(res, 200, await summarizeCharacter({ character, llmId: body.llm || undefined }));
}

async function handlePredict(req, res, data, scene) {
  if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
  const body = await readBody(req);
  const result = await predictLines({
    scene,
    sceneLines: data.lines.filter((l) => l.sceneId === scene.id),
    count: Number(body.count),
    instruction: String(body.instruction || '').trim(),
    llmId: body.llm || undefined,
    preferOriginal: body.preferOriginal === true,
  });
  send(res, 200, result);
}

// Story chat: body.messages is the whole conversation kept by the browser; resolves to { reply, lines, characters, references }.
// lines are suggested lines the writer may add with POST /api/lines, characters suggested new characters for
// POST /api/scenes/:id/characters; nothing is saved here.
async function handleChat(req, res, data, scene) {
  if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
  const body = await readBody(req);
  const result = await chatAboutScene({
    scene,
    sceneLines: data.lines.filter((l) => l.sceneId === scene.id),
    messages: body.messages,
    llmId: body.llm || undefined,
    workNames: data.works.find((w) => w.id === scene.workId)?.characters.map((c) => c.name) || [],
  });
  send(res, 200, result);
}

// The work's characters ({ name, cnName, personality, source, useSource }), identified by name (any case) within the work.
// Renaming also renames them in every scene's cast and on the lines; deleting removes them from every scene with their lines.
async function handleWorkCharacters(req, res, data, work, name) {
  const cast = work.characters;
  if (!name && req.method === 'GET') return send(res, 200, cast);

  if (!name && req.method === 'POST') {
    const character = cleanCharacter(await readBody(req));
    if (!character) return send(res, 400, { error: 'name is required' });
    if (nameTaken(work, character.name)) return send(res, 400, { error: `${character.name} already exists` });
    cast.push(character);
    save(data);
    return send(res, 201, cast);
  }

  const index = cast.findIndex((c) => c.name === name);
  if (index === -1) return send(res, 404, { error: `character ${name} not found in ${work.id}` });
  const scenes = data.scenes.filter((s) => s.workId === work.id);
  const speaksHere = (l) => l.speaker === name && scenes.some((s) => s.id === l.sceneId);

  if (req.method === 'PUT') {
    const character = cleanCharacter(await readBody(req));
    if (!character) return send(res, 400, { error: 'name is required' });
    if (nameTaken(work, character.name, name)) return send(res, 400, { error: `${character.name} already exists` });
    cast[index] = character;
    for (const s of scenes) s.cast = s.cast.map((n) => (n === name ? character.name : n));
    data.lines = data.lines.map((l) => (speaksHere(l) ? { ...l, speaker: character.name } : l));
    data.trash = data.trash.map((t) => (speaksHere(t) ? { ...t, speaker: character.name } : t));
    save(data);
    return send(res, 200, cast);
  }

  // Also deletes the character's lines in every scene of the work; the client confirms that first.
  if (req.method === 'DELETE') {
    cast.splice(index, 1);
    for (const s of scenes) s.cast = s.cast.filter((n) => n !== name);
    data.lines = data.lines.filter((l) => !speaksHere(l));
    removeFromTrash(data, speaksHere);
    save(data);
    return send(res, 200, cast);
  }

  send(res, 405, { error: 'method not allowed' });
}

function nameTaken(work, candidate, except) {
  return [...work.characters.map((c) => c.name), ...SPECIAL_SPEAKERS].some(
    (c) => c !== except && c.toLowerCase() === candidate.toLowerCase()
  );
}

// A scene's cast, picked from its work. POST with the name of a work character adds them; with a new name it also
// creates the character in the work. DELETE takes them out of this scene only, with their lines here.
// Editing a character goes through the work. Every call resolves to the scene's characters.
async function handleSceneCharacters(req, res, data, scene, name) {
  const work = data.works.find((w) => w.id === scene.workId);
  const resolved = () => withCharacters(data, scene).characters;
  if (!name && req.method === 'GET') return send(res, 200, resolved());

  if (!name && req.method === 'POST') {
    const character = cleanCharacter(await readBody(req));
    if (!character) return send(res, 400, { error: 'name is required' });
    const known = work.characters.find((c) => c.name.toLowerCase() === character.name.toLowerCase());
    if (known && scene.cast.includes(known.name)) return send(res, 400, { error: `${known.name} is already in the scene` });
    if (!known && nameTaken(work, character.name)) return send(res, 400, { error: `${character.name} is reserved` });
    if (!known) work.characters.push(character);
    scene.cast.push(known ? known.name : character.name);
    save(data);
    return send(res, 201, resolved());
  }

  if (!scene.cast.includes(name)) return send(res, 404, { error: `character ${name} not found in ${scene.id}` });

  if (req.method === 'DELETE') {
    scene.cast = scene.cast.filter((n) => n !== name);
    data.lines = data.lines.filter((l) => !(l.sceneId === scene.id && l.speaker === name));
    removeFromTrash(data, (t) => t.sceneId === scene.id && t.speaker === name);
    save(data);
    return send(res, 200, resolved());
  }

  send(res, 405, { error: 'method not allowed' });
}

async function handleStyles(req, res) {
  if (req.method === 'GET') return send(res, 200, loadStyles());
  if (req.method === 'PUT') {
    const styles = cleanStyles((await readBody(req)).styles);
    if (!styles) return send(res, 400, { error: 'styles must be 3 items, each with a name' });
    saveStyles(styles);
    return send(res, 200, styles);
  }
  send(res, 405, { error: 'method not allowed' });
}

async function handleApi(req, res, url) {
  if (url.pathname === '/api/llms' && req.method === 'GET') return send(res, 200, publicLlms());
  if (url.pathname === '/api/styles') return handleStyles(req, res);

  const data = load();

  const refine = url.pathname.match(/^\/api\/lines\/([^/]+)\/refine$/);
  if (refine) return handleRefine(req, res, data, decodeURIComponent(refine[1]));

  const translate = url.pathname.match(/^\/api\/lines\/([^/]+)\/translate$/);
  if (translate) return handleTranslate(req, res, data, decodeURIComponent(translate[1]));

  const profile = url.pathname.match(/^\/api\/works\/([^/]+)\/profile$/);
  if (profile) {
    if (!data.works.some((w) => w.id === decodeURIComponent(profile[1]))) {
      return send(res, 404, { error: `work ${profile[1]} not found` });
    }
    return handleProfile(req, res);
  }

  const workCharacters = url.pathname.match(/^\/api\/works\/([^/]+)\/characters(?:\/([^/]+))?$/);
  if (workCharacters) {
    const [workId, name] = workCharacters.slice(1).map((p) => p && decodeURIComponent(p));
    const work = data.works.find((w) => w.id === workId);
    if (!work) return send(res, 404, { error: `work ${workId} not found` });
    return handleWorkCharacters(req, res, data, work, name);
  }

  const sceneOrder = url.pathname.match(/^\/api\/works\/([^/]+)\/scene-order$/);
  if (sceneOrder) {
    const work = data.works.find((w) => w.id === decodeURIComponent(sceneOrder[1]));
    if (!work) return send(res, 404, { error: `work ${sceneOrder[1]} not found` });
    return handleSceneOrder(req, res, data, work);
  }

  const works = url.pathname.match(/^\/api\/works(?:\/([^/]+))?$/);
  if (works) return handleWorks(req, res, data, works[1] && decodeURIComponent(works[1]));

  const predict = url.pathname.match(/^\/api\/scenes\/([^/]+)\/predict$/);
  if (predict) {
    const scene = data.scenes.find((s) => s.id === decodeURIComponent(predict[1]));
    if (!scene) return send(res, 404, { error: `scene ${predict[1]} not found` });
    return handlePredict(req, res, data, withCharacters(data, scene));
  }

  const sceneChat = url.pathname.match(/^\/api\/scenes\/([^/]+)\/chat$/);
  if (sceneChat) {
    const scene = data.scenes.find((s) => s.id === decodeURIComponent(sceneChat[1]));
    if (!scene) return send(res, 404, { error: `scene ${sceneChat[1]} not found` });
    return handleChat(req, res, data, withCharacters(data, scene));
  }

  const copy = url.pathname.match(/^\/api\/scenes\/([^/]+)\/copy$/);
  if (copy) {
    const scene = data.scenes.find((s) => s.id === decodeURIComponent(copy[1]));
    if (!scene) return send(res, 404, { error: `scene ${copy[1]} not found` });
    return handleSceneCopy(req, res, data, scene);
  }

  const lineOrder = url.pathname.match(/^\/api\/scenes\/([^/]+)\/line-order$/);
  if (lineOrder) {
    const scene = data.scenes.find((s) => s.id === decodeURIComponent(lineOrder[1]));
    if (!scene) return send(res, 404, { error: `scene ${lineOrder[1]} not found` });
    return handleLineOrder(req, res, data, scene);
  }

  const trash = url.pathname.match(/^\/api\/scenes\/([^/]+)\/trash(?:\/([^/]+)\/(restore))?$/);
  if (trash) {
    const [sceneId, lineId] = trash.slice(1).map((p) => p && decodeURIComponent(p));
    const scene = data.scenes.find((s) => s.id === sceneId);
    if (!scene) return send(res, 404, { error: `scene ${sceneId} not found` });
    if (lineId) return handleRestore(req, res, data, scene, lineId);
    return handleTrash(req, res, data, scene);
  }

  const characters = url.pathname.match(/^\/api\/scenes\/([^/]+)\/characters(?:\/([^/]+))?$/);
  if (characters) {
    const [sceneId, name] = characters.slice(1).map((p) => p && decodeURIComponent(p));
    const scene = data.scenes.find((s) => s.id === sceneId);
    if (!scene) return send(res, 404, { error: `scene ${sceneId} not found` });
    return handleSceneCharacters(req, res, data, scene, name);
  }

  const match = url.pathname.match(/^\/api\/(scenes|lines)(?:\/([^/]+))?$/);
  if (!match) return send(res, 404, { error: 'not found' });

  const [, resource, rawId] = match;
  const id = rawId && decodeURIComponent(rawId);
  if (resource === 'scenes') return handleScenes(req, res, data, id);
  return handleLines(req, res, data, id);
}

function serveStatic(res, url) {
  // Client-side routes like /scene/1 have no file extension; let React Router handle them.
  const file = path.extname(url.pathname) ? url.pathname.slice(1) : 'index.html';
  const full = path.normalize(path.join(PUBLIC_DIR, file));
  if (!full.startsWith(PUBLIC_DIR)) return send(res, 403, { error: 'forbidden' });
  fs.readFile(full, (err, content) => {
    if (err) return send(res, 404, { error: 'not found' });
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
    res.end(content);
  });
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    try {
      if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
      else serveStatic(res, url);
    } catch (err) {
      send(res, err.status || 500, { error: err.message });
    }
  })
  .listen(PORT, '127.0.0.1', () => {
    console.log(`Dialogue editor running at http://localhost:${PORT}`);
  });
