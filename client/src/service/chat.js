// Story chat messages are [{ role: 'user' | 'assistant', content, failed?, lines?, added?, characters?, addedCharacters? }];
// the browser keeps them per scene. lines: suggested [{ id?, speaker, cn, en }] from the reply (id: the script line it
// revises); added: indexes of those the writer already put in the script. characters / addedCharacters: the same for
// suggested [{ name, cnName, personality }].
const ROLES = ['user', 'assistant'];

export const chatStorageKey = (sceneId) => `dialogue-board.chat.${sceneId}`;
export const CHAT_LLM_STORAGE_KEY = 'dialogue-board.chat-llm';

// The chat has its own model choice (a stronger one is often worth it for discussion); until one is picked, or if the
// picked one was removed from .env, it follows the page's model.
export function chatLlmId(llms, chosen, pageLlmId) {
  return llms.some((l) => l.id === chosen) ? chosen : pageLlmId;
}

function isLine(line) {
  const id = line?.id === undefined || typeof line.id === 'string';
  return id && typeof line?.speaker === 'string' && typeof line.cn === 'string' && typeof line.en === 'string';
}

function isCharacter(character) {
  return (
    typeof character?.name === 'string' &&
    character.name.trim() !== '' &&
    typeof character.cnName === 'string' &&
    typeof character.personality === 'string'
  );
}

// [items, indexes of those already added]; indexes past the end or not integers are dropped.
function storedSuggestions(rawItems, rawAdded, isItem) {
  const items = Array.isArray(rawItems) ? rawItems.filter(isItem) : [];
  const added = Array.isArray(rawAdded) ? rawAdded.filter((i) => Number.isInteger(i) && i < items.length) : [];
  return [items, added];
}

// Stored text may be from an older version or hand-edited; anything unreadable starts a fresh conversation.
export function parseStoredChat(raw) {
  try {
    const messages = JSON.parse(raw);
    if (!Array.isArray(messages)) return [];
    return messages
      .filter((m) => ROLES.includes(m?.role) && typeof m.content === 'string')
      .map(({ lines: rawLines, added: rawAdded, characters: rawChars, addedCharacters: rawAddedChars, errorCode, ...m }) => {
        if (m.failed && Number.isInteger(errorCode)) m.errorCode = errorCode;
        const [lines, added] = storedSuggestions(rawLines, rawAdded, isLine);
        if (lines.length) Object.assign(m, { lines, added });
        const [characters, addedCharacters] = storedSuggestions(rawChars, rawAddedChars, isCharacter);
        if (characters.length) Object.assign(m, { characters, addedCharacters });
        return m;
      })
      .filter((m) => m.content || m.lines || m.characters);
  } catch {
    return [];
  }
}

// A question that failed got no answer, so it is left out of what the model sees. Suggested lines and characters go
// back in the reply's own block format, so the model remembers what it proposed ("change the second line").
export function messagesToSend(messages) {
  return messages
    .filter((m) => !m.failed)
    .map(({ role, content, lines, characters }) => {
      const parts = [content];
      if (lines?.length) {
        parts.push(`<lines>\n${JSON.stringify(lines.map(suggestionForModel))}\n</lines>`);
      }
      if (characters?.length) {
        const shown = characters.map(({ name, cnName, personality }) => ({ name, cnName, personality }));
        parts.push(`<characters>\n${JSON.stringify(shown)}\n</characters>`);
      }
      return { role, content: parts.filter(Boolean).join('\n') };
    });
}

// The id stays on a revision, so the model knows which script line it was about.
function suggestionForModel({ id, speaker, cn, en }) {
  if (id) return { id, speaker, cn, en };
  return { speaker, cn, en };
}

// The scene line a suggestion replaces, or null when it is a new line. A line deleted since the reply came is
// gone, so the suggestion falls back to being added as a new line.
export function replaceTarget(suggestion, sceneLines) {
  if (!suggestion.id) return null;
  return sceneLines.find((l) => l.id === suggestion.id) || null;
}

// What a replacement saves: the suggestion, with the old text kept for a language the model left empty.
export function replacedLine(suggestion, target) {
  return { speaker: suggestion.speaker, cn: suggestion.cn || target.cn, en: suggestion.en || target.en };
}

// The server reports a model-service failure as 502 "<llm> request failed (503): …". The writer only needs the
// service's own code (503 busy, 429 quota), so it is taken from the message; otherwise our server's status is used.
export function chatErrorCode(err) {
  const match = /request failed \((\d{3})\)/.exec(err?.message || '');
  if (match) return Number(match[1]);
  if (Number.isInteger(err?.status)) return err.status;
  return null;
}

// Indexes of a reply's suggested lines that are not in the script yet.
export function pendingLines(message) {
  const added = message.added || [];
  return (message.lines || []).map((_, i) => i).filter((i) => !added.includes(i));
}

export function markAdded(messages, messageIndex, lineIndexes) {
  return markIn(messages, messageIndex, 'added', lineIndexes);
}

// Indexes of a reply's suggested characters that are not in the cast yet.
export function pendingCharacters(message) {
  const added = message.addedCharacters || [];
  return (message.characters || []).map((_, i) => i).filter((i) => !added.includes(i));
}

export function markCharactersAdded(messages, messageIndex, characterIndexes) {
  return markIn(messages, messageIndex, 'addedCharacters', characterIndexes);
}

function markIn(messages, messageIndex, key, indexes) {
  return messages.map((m, i) => {
    if (i !== messageIndex) return m;
    return { ...m, [key]: [...new Set([...(m[key] || []), ...indexes])].sort((a, b) => a - b) };
  });
}