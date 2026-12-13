// Story chat messages are [{ role: 'user' | 'assistant', content, failed?, lines?, added? }]; the browser keeps them per scene.
// lines: suggested [{ speaker, cn, en }] from the reply; added: indexes of those the writer already put in the script.
const ROLES = ['user', 'assistant'];

export const chatStorageKey = (sceneId) => `dialogue-board.chat.${sceneId}`;
export const CHAT_LLM_STORAGE_KEY = 'dialogue-board.chat-llm';

// The chat has its own model choice (a stronger one is often worth it for discussion); until one is picked, or if the
// picked one was removed from .env, it follows the page's model.
export function chatLlmId(llms, chosen, pageLlmId) {
  return llms.some((l) => l.id === chosen) ? chosen : pageLlmId;
}

function isLine(line) {
  return typeof line?.speaker === 'string' && typeof line.cn === 'string' && typeof line.en === 'string';
}

// Stored text may be from an older version or hand-edited; anything unreadable starts a fresh conversation.
export function parseStoredChat(raw) {
  try {
    const messages = JSON.parse(raw);
    if (!Array.isArray(messages)) return [];
    return messages
      .filter((m) => ROLES.includes(m?.role) && typeof m.content === 'string')
      .map(({ lines: rawLines, added: rawAdded, errorCode, ...m }) => {
        if (m.failed && Number.isInteger(errorCode)) m.errorCode = errorCode;
        const lines = Array.isArray(rawLines) ? rawLines.filter(isLine) : [];
        if (!lines.length) return m;
        const added = Array.isArray(rawAdded) ? rawAdded.filter((i) => Number.isInteger(i) && i < lines.length) : [];
        return { ...m, lines, added };
      })
      .filter((m) => m.content || m.lines);
  } catch {
    return [];
  }
}

// A question that failed got no answer, so it is left out of what the model sees. Suggested lines go back in the
// reply's own block format, so the model remembers what it proposed ("change the second line").
export function messagesToSend(messages) {
  return messages
    .filter((m) => !m.failed)
    .map(({ role, content, lines }) => {
      if (!lines?.length) return { role, content };
      const block = `<lines>\n${JSON.stringify(lines.map(({ speaker, cn, en }) => ({ speaker, cn, en })))}\n</lines>`;
      return { role, content: [content, block].filter(Boolean).join('\n') };
    });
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
  return messages.map((m, i) => {
    if (i !== messageIndex) return m;
    return { ...m, added: [...new Set([...(m.added || []), ...lineIndexes])].sort((a, b) => a - b) };
  });
}
