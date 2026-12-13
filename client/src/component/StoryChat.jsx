import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { pendingLines } from '../service/chat.js';
import { speakerNames } from '../service/speakers.js';
import { useTranslation } from '../translation/index.jsx';
import IconButton from './IconButton.jsx';
import LlmSelect from './LlmSelect.jsx';

// Floating chat in the corner of the scene page for talking the plot through. The page owns the conversation.
// messages: [{ role: 'user' | 'assistant', content, failed?, errorCode?, lines?, added? }]; onSend(text) -> Promise;
// onRetry(messageIndex) asks a failed question again; onClear() empties it.
// A reply's suggested lines show as cards; onAddLines(messageIndex, lineIndexes) -> Promise appends them to the scene.
// cnNames: { [character name]: Chinese name }. disabled: no LLM configured, so the button only explains why.
// llmProps: { llms, value, onChange } for the chat's own model, picked in the header.
export default function StoryChat({ messages, loading, error, disabled, cnNames, llmProps, onSend, onRetry, onAddLines, onClear }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [adding, setAdding] = useState(false);
  const listEnd = useRef(null);
  const inputId = useId();
  const titleId = useId();

  useEffect(() => {
    if (open) listEnd.current?.scrollIntoView({ block: 'end' });
  }, [open, messages, loading]);

  function openChat() {
    setOpen(true);
  }

  function closeChat() {
    setOpen(false);
    setConfirmClear(false);
  }

  function send(e) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || loading) return;
    setDraft('');
    onSend(text);
  }

  // Enter sends, Shift+Enter starts a new line (IME composition uses Enter too, so it is left alone).
  function sendOnEnter(e) {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    send(e);
  }

  function askClear() {
    setConfirmClear(true);
  }

  function cancelClear() {
    setConfirmClear(false);
  }

  function clear() {
    setConfirmClear(false);
    onClear();
  }

  async function addLines(messageIndex, lineIndexes) {
    setAdding(true);
    try {
      await onAddLines(messageIndex, lineIndexes);
    } finally {
      setAdding(false);
    }
  }

  function addAll(messageIndex) {
    addLines(messageIndex, pendingLines(messages[messageIndex]));
  }

  function renderAddButton(message, messageIndex, lineIndex) {
    if (message.added.includes(lineIndex)) {
      return <span className="chat-line-added">✓ {t('storyChat.added')}</span>;
    }
    return (
      <button type="button" disabled={adding} onClick={() => addLines(messageIndex, [lineIndex])}>
        {t('storyChat.addLine')}
      </button>
    );
  }

  function renderSuggestedLine(message, messageIndex, line, lineIndex) {
    const names = speakerNames(line.speaker, cnNames);
    let cnText = null;
    if (line.cn) cnText = <span className="refine-text">{names.cn}：{line.cn}</span>;
    let enText = null;
    if (line.en) enText = <span className="refine-en">{names.en}: {line.en}</span>;
    return (
      <li key={lineIndex} className="chat-line">
        <span className="chat-line-body">
          {cnText}
          {enText}
        </span>
        {renderAddButton(message, messageIndex, lineIndex)}
      </li>
    );
  }

  function renderAddAll(messageIndex, pending) {
    if (pending.length < 2) return null;
    return (
      <button type="button" className="primary chat-add-all" disabled={adding} onClick={() => addAll(messageIndex)}>
        {t('storyChat.addAll', { count: pending.length })}
      </button>
    );
  }

  function renderSuggestedLines(message, messageIndex) {
    if (!message.lines?.length) return null;
    return (
      <div className="chat-suggestions">
        <ol className="chat-lines">
          {message.lines.map((line, lineIndex) => renderSuggestedLine(message, messageIndex, line, lineIndex))}
        </ol>
        {renderAddAll(messageIndex, pendingLines(message))}
      </div>
    );
  }

  // A reply can be only suggested lines; a caption keeps the cards from looking like an empty answer.
  function renderContent(message) {
    if (message.content) return <div className="chat-message-text">{message.content}</div>;
    if (message.lines?.length) return <div className="chat-message-text">{t('storyChat.suggestedOnly')}</div>;
    return null;
  }

  // Only the error code, not the service's whole message (that is in logs/chat.jsonl); retry is hidden while waiting.
  function renderFailure(message, index) {
    if (!message.failed) return null;
    let text = t('storyChat.failed');
    if (message.errorCode) text = t('storyChat.errorCode', { code: message.errorCode });
    let retry = null;
    if (!loading) retry = <IconButton icon="retry" label={t('storyChat.retry')} onClick={() => onRetry(index)} />;
    return (
      <li className="chat-failure">
        <span>{text}</span>
        {retry}
      </li>
    );
  }

  function renderMessage(message, index) {
    let className = `chat-message chat-${message.role}`;
    if (message.failed) className += ' chat-failed';
    if (message.lines?.length) className += ' chat-with-lines';
    return (
      <Fragment key={index}>
        <li className={className}>
          {renderContent(message)}
          {renderSuggestedLines(message, index)}
        </li>
        {renderFailure(message, index)}
      </Fragment>
    );
  }

  // Three bouncing dots in a reply bubble while the model is answering.
  function renderTyping() {
    if (!loading) return null;
    return (
      <li className="chat-message chat-assistant chat-typing" role="status" aria-label={t('storyChat.thinking')}>
        <span className="chat-dot" />
        <span className="chat-dot" />
        <span className="chat-dot" />
      </li>
    );
  }

  function renderMessages() {
    if (!messages.length && !loading) return <p className="chat-empty">{t('storyChat.empty')}</p>;
    return (
      <ol className="chat-messages">
        {messages.map(renderMessage)}
        {renderTyping()}
      </ol>
    );
  }

  function renderStatus() {
    if (loading || !error) return null;
    return <p className="chat-status chat-error">⚠ {t('storyChat.error', { message: error })}</p>;
  }

  function renderClear() {
    if (!messages.length) return null;
    if (confirmClear) {
      return (
        <span className="chat-confirm">
          {t('storyChat.clearConfirm')}
          <button type="button" className="danger" onClick={clear}>
            {t('storyChat.clear')}
          </button>
          <button type="button" onClick={cancelClear}>
            {t('storyChat.cancel')}
          </button>
        </span>
      );
    }
    return <IconButton icon="bin" label={t('storyChat.clear')} danger onClick={askClear} />;
  }

  if (disabled) {
    return (
      <button type="button" className="chat-fab" disabled title={t('storyChat.noLlm')} aria-label={t('storyChat.open')}>
        {t('storyChat.button')}
      </button>
    );
  }

  if (!open) {
    return (
      <button type="button" className="chat-fab" onClick={openChat} title={t('storyChat.open')} aria-label={t('storyChat.open')}>
        {t('storyChat.button')}
      </button>
    );
  }

  return (
    <section className="chat-panel" aria-labelledby={titleId}>
      <header className="chat-header">
        <h2 id={titleId}>{t('storyChat.title')}</h2>
        <LlmSelect {...llmProps} className="chat-llm-select" />
        {renderClear()}
        <IconButton icon="close" label={t('storyChat.close')} onClick={closeChat} />
      </header>
      <div className="chat-body">
        {renderMessages()}
        {renderStatus()}
        <div ref={listEnd} />
      </div>
      <form className="chat-form" onSubmit={send}>
        <label className="modal-label" htmlFor={inputId}>
          {t('storyChat.inputLabel')}
        </label>
        <div className="chat-input-row">
          <textarea
            id={inputId}
            className="text-input"
            rows={2}
            placeholder={t('storyChat.inputPlaceholder')}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={sendOnEnter}
          />
          <button type="submit" className="primary" disabled={loading || !draft.trim()}>
            {t('storyChat.send')}
          </button>
        </div>
      </form>
    </section>
  );
}
