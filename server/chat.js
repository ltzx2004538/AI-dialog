// Story chat: the floating chat on the scene page, for talking the plot through with the LLM. Nothing is saved:
// the browser keeps the conversation and sends it with every question, so the server stays stateless.
const { appendLog, logReferences } = require('./aiLog.js');
const { chat, httpError, referenceLimit } = require('./llm.js');
const { loadReferences } = require('./references.js');
const { BACKGROUND, NARRATOR, characterNotes, publicReferences, referenceBlock, sceneScript } = require('./prompt.js');

// Older turns are dropped (not rejected) so a long conversation keeps working within the model's context.
const MAX_MESSAGES = 20;
const MAX_CHARS = 8000;
const ROLES = ['user', 'assistant'];
// Suggested lines come after the reply in this block, so the reply itself stays plain text.
const LINES_BLOCK = /<lines>([\s\S]*?)<\/lines>/g;
const MAX_SUGGESTED = 10;
// Suggested new characters (extras, passers-by) come in their own block, in the same shape the app stores,
// so the writer can add them to the cast as they are.
const CHARACTERS_BLOCK = /<characters>([\s\S]*?)<\/characters>/g;
const MAX_CHARACTERS = 10;
const MAX_NAME_CHARS = 40;
// The writer is waiting in the chat window, so it never hangs longer than this (LLM_CHAT_TIMEOUT_MS can change it;
// the browser gives up at 2 minutes, see CHAT_TIMEOUT_MS in client/src/service/api.js).
const chatTimeout = () => Number(process.env.LLM_CHAT_TIMEOUT_MS) || 120000;

function systemPrompt(speakers, taken) {
  return `Story discussion: you are a script consultant talking with a writer about the scene below.
- Discuss plot, pacing, motivations, conflict, foreshadowing and what could happen next; give concrete, opinionated suggestions.
- Stay true to the characters' personalities and to what has already happened in the script.
- Reply in the language the writer uses in their latest message. Be concise: a few short paragraphs or a short list.
- Reply in plain text (no JSON, no tables), except for the optional lines and characters blocks below.
- Tone: neutral and to the point, like working notes. No small talk, praise, agreement fillers or enthusiasm
  ("Sure!", "Great idea", "没问题", "原来如此", "完美契合"), no restating the request, no "here is / 下面是…" intros,
  no closing questions or offers. Do not comment on the writer's choices unless they ask for your opinion.
- When the writer asks you to write, fix or organise lines or characters, the block is the answer: leave the text above it
  empty, or at most one short sentence with information the writer needs (an assumption you made, something you could not do).

Suggested lines: when you propose concrete lines the writer could add to the script (or they ask you to write some),
end your reply with one block of at most ${MAX_SUGGESTED} lines, in script order. The app shows each one with an "add to script"
or "replace" button, so do not repeat them in the text above and do not ask whether to add them. Leave the block out when you
are only discussing.
<lines>
[{"id":"L012","speaker":"...","cn":"...","en":"..."},{"speaker":"...","cn":"...","en":"..."}]
</lines>
- "id": only when the line revises a line already in the scene script above (the ID shown in [brackets] there, e.g. "L012");
  the app then replaces that line. Leave "id" out for a new line, and for your earlier suggestions that are not in the
  script yet (they have no ID). Never make up an ID, and use each ID at most once.
- "speaker" must be one of: ${speakers.join(', ')}.
- "cn" is the line in Chinese, "en" the same line in natural spoken English; no speaker names, IDs or quotes inside them.
  A revised line is given whole: both "cn" and "en", even if only one of them changed.

Suggested characters: when the writer asks you to create characters (extras, passers-by, henchmen, a new role...),
end your reply with one block of at most ${MAX_CHARACTERS} new characters. The app shows each one with an "add to cast" button,
so do not repeat them in the text above. Leave the block out when nobody asked for new characters.
<characters>
[{"name":"...","cnName":"...","personality":"..."}]
</characters>
- "name" is the English name, at most ${MAX_NAME_CHARS} characters (plain labels like "Robber A" are fine for extras);
  each must be unique and none may be: ${taken.join(', ')}.
- "cnName" is the Chinese name; "personality" is a short note in Chinese on personality and way of speaking (one or two sentences).
- New characters cannot speak in a lines block of the same reply: they join the script only after the writer adds them.

Decide from the writer's latest message which block the reply needs: lines, characters, or neither.`;
}

// The model's output is untrusted: lines with an unknown speaker or no text are dropped, and a malformed block
// just means no suggestions (the discussion text is still worth showing), never an error.
// lineIds: the scene's line IDs. A suggestion's id must be one of them (and used once) to replace that line;
// an unknown or repeated id is dropped, so the suggestion is offered as a new line instead of replacing a wrong one.
function parseReply(content, speakers, taken, lineIds = []) {
  const text = content.replace(LINES_BLOCK, '').replace(CHARACTERS_BLOCK, '').trim();
  const used = new Set();
  const lines = lastBlock(content, LINES_BLOCK)
    .map((l) => {
      const line = { speaker: String(l?.speaker || '').trim(), cn: String(l?.cn || '').trim(), en: String(l?.en || '').trim() };
      const id = String(l?.id || '').trim().toUpperCase();
      if (lineIds.includes(id) && !used.has(id)) {
        used.add(id);
        return { id, ...line };
      }
      return line;
    })
    .filter((l) => speakers.includes(l.speaker) && (l.cn || l.en))
    .slice(0, MAX_SUGGESTED);
  const characters = cleanSuggestedCharacters(lastBlock(content, CHARACTERS_BLOCK), taken);
  return { reply: text, lines, characters };
}

// The last block of a kind wins; a malformed one reads as empty.
function lastBlock(content, pattern) {
  const blocks = [...content.matchAll(pattern)];
  if (!blocks.length) return [];
  try {
    const raw = JSON.parse(blocks[blocks.length - 1][1]);
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

// A suggested character must be addable as is: a name not taken in the work (any case, reserved speakers included)
// nor repeated in the block. Anything else is dropped here rather than failing later when the writer clicks "add".
function cleanSuggestedCharacters(raw, taken) {
  const seen = new Set(taken.map((n) => n.toLowerCase()));
  const characters = [];
  for (const c of raw) {
    const name = String(c?.name || '').trim();
    if (!name || name.length > MAX_NAME_CHARS || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    characters.push({ name, cnName: String(c?.cnName || '').trim(), personality: String(c?.personality || '').trim() });
  }
  return characters.slice(0, MAX_CHARACTERS);
}

// Scene context goes in its own message before the conversation, so every turn is answered with the current script.
function sceneContext(scene, sceneLines, references) {
  return [
    referenceBlock(references, false),
    characterNotes(scene, [...scene.characters.map((c) => c.name), ...sceneLines.map((l) => l.speaker)]),
    `Scene: ${scene.name}`,
    `Scene script so far:\n${sceneScript(sceneLines) || '(no lines yet)'}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

// messages: [{ role: 'user' | 'assistant', content }] from the browser, oldest first; the last must be the writer's.
function cleanMessages(messages) {
  if (!Array.isArray(messages) || !messages.length) throw httpError(400, 'messages must be a non-empty array');
  const cleaned = messages.map((m) => ({ role: m?.role, content: String(m?.content ?? '').trim().slice(0, MAX_CHARS) }));
  if (cleaned.some((m) => !ROLES.includes(m.role) || !m.content)) {
    throw httpError(400, 'each message needs role "user" or "assistant" and some content');
  }
  if (cleaned[cleaned.length - 1].role !== 'user') throw httpError(400, 'the last message must be from the user');
  const kept = cleaned.slice(-MAX_MESSAGES);
  // The cut can land on a reply; some APIs reject a conversation whose turns don't alternate after the context.
  while (kept[0].role !== 'user') kept.shift();
  return kept;
}

// Resolves to { reply, lines: [{ id?, speaker, cn, en }] (id: the scene line it replaces), characters: [{ name, cnName, personality }], references };
// both are suggestions, nothing is saved. workNames: every character of the work, so suggested names never clash.
// Every valid call is logged to logs/chat.jsonl, including failures.
async function chatAboutScene({ scene, sceneLines, messages, llmId, workNames = [] }) {
  const history = cleanMessages(messages);
  const started = Date.now();
  const log = {
    time: new Date(started).toISOString(),
    sceneId: scene.id,
    sceneName: scene.name,
    llm: llmId || 'default',
    turns: history.length,
    question: history[history.length - 1].content,
  };
  const speakers = [...scene.characters.map((c) => c.name), NARRATOR, BACKGROUND];
  const taken = [...new Set([...workNames, ...speakers])];
  try {
    const sources = scene.characters.filter((c) => c.source && c.useSource !== false);
    const focus = sceneLines.slice(-3).reverse().flatMap((l) => [l.en, l.cn]);
    const references = await loadReferences(
      [scene.source, ...sources.map((c) => c.source)].filter(Boolean).join('\n'),
      focus,
      referenceLimit(llmId),
      [{ text: scene.source }, ...sources.map((c) => ({ text: c.source, name: c.name }))]
    );
    log.references = logReferences(references);
    const content = await chat(
      [
        { role: 'system', content: systemPrompt(speakers, taken) },
        { role: 'user', content: sceneContext(scene, sceneLines, references) },
        { role: 'assistant', content: 'Got it. I have read the scene. What would you like to discuss?' },
        ...history,
      ],
      llmId,
      chatTimeout()
    );
    log.modelOutput = content;
    const { reply, lines, characters } = parseReply(content, speakers, taken, sceneLines.map((l) => l.id));
    if (!reply && !lines.length && !characters.length) throw httpError(502, 'LLM returned an empty reply');
    log.reply = reply;
    log.lines = lines;
    log.characters = characters;
    return { reply, lines, characters, references: publicReferences(references) };
  } catch (err) {
    log.error = err.message;
    throw err;
  } finally {
    log.ms = Date.now() - started;
    appendLog('chat', log);
  }
}

module.exports = { chatAboutScene };
