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
// The writer is waiting in the chat window, so it never hangs longer than this (LLM_CHAT_TIMEOUT_MS can change it;
// the browser gives up at 2 minutes, see CHAT_TIMEOUT_MS in client/src/service/api.js).
const chatTimeout = () => Number(process.env.LLM_CHAT_TIMEOUT_MS) || 120000;

function systemPrompt(speakers) {
  return `Story discussion: you are a script consultant talking with a writer about the scene below.
- Discuss plot, pacing, motivations, conflict, foreshadowing and what could happen next; give concrete, opinionated suggestions.
- Stay true to the characters' personalities and to what has already happened in the script.
- Reply in the language the writer uses in their latest message. Be concise: a few short paragraphs or a short list.
- Reply in plain text (no JSON, no tables), except for the optional lines block below.

Suggested lines: when you propose concrete lines the writer could add to the script (or they ask you to write some),
end your reply with one block of at most ${MAX_SUGGESTED} lines, in script order. The app shows each one with an "add to script" button,
so do not repeat them in the text above and do not ask whether to add them. Leave the block out when you are only discussing.
<lines>
[{"speaker":"...","cn":"...","en":"..."}]
</lines>
- "speaker" must be one of: ${speakers.join(', ')}.
- "cn" is the line in Chinese, "en" the same line in natural spoken English; no speaker names, IDs or quotes inside them.`;
}

// The model's output is untrusted: lines with an unknown speaker or no text are dropped, and a malformed block
// just means no suggestions (the discussion text is still worth showing), never an error.
function parseReply(content, speakers) {
  const blocks = [...content.matchAll(LINES_BLOCK)];
  const text = content.replace(LINES_BLOCK, '').trim();
  let raw = [];
  try {
    raw = blocks.length ? JSON.parse(blocks[blocks.length - 1][1]) : [];
  } catch {
    // Malformed block.
  }
  const lines = (Array.isArray(raw) ? raw : [])
    .map((l) => ({ speaker: String(l?.speaker || '').trim(), cn: String(l?.cn || '').trim(), en: String(l?.en || '').trim() }))
    .filter((l) => speakers.includes(l.speaker) && (l.cn || l.en))
    .slice(0, MAX_SUGGESTED);
  return { reply: text, lines };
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

// Resolves to { reply, lines: [{ speaker, cn, en }], references }; lines are suggestions, nothing is saved.
// Every valid call is logged to logs/chat.jsonl, including failures.
async function chatAboutScene({ scene, sceneLines, messages, llmId }) {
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
        { role: 'system', content: systemPrompt(speakers) },
        { role: 'user', content: sceneContext(scene, sceneLines, references) },
        { role: 'assistant', content: 'Got it. I have read the scene. What would you like to discuss?' },
        ...history,
      ],
      llmId,
      chatTimeout()
    );
    log.modelOutput = content;
    const { reply, lines } = parseReply(content, speakers);
    if (!reply && !lines.length) throw httpError(502, 'LLM returned an empty reply');
    log.reply = reply;
    log.lines = lines;
    return { reply, lines, references: publicReferences(references) };
  } catch (err) {
    log.error = err.message;
    throw err;
  } finally {
    log.ms = Date.now() - started;
    appendLog('chat', log);
  }
}

module.exports = { chatAboutScene };
