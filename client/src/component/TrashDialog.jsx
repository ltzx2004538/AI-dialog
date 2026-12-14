import { useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { speakerNames } from '../service/speakers.js';
import { allSelected, toggleAllSelected, toggleSelected } from '../service/trash.js';
import { useTranslation } from '../translation/index.jsx';

// The scene's bin: deleted lines, each with "restore"; ticked ones can be deleted for good.
// items: [{ id, speaker, cn, en }] most recent first, or null while loading. cnNames: { [character name]: Chinese name }.
// onRestore(id) and onPurge(ids) -> Promise; they throw on failure and the error is shown here.
export default function TrashDialog({ items, cnNames, onRestore, onPurge, onClose }) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const titleId = useId();
  const selectAllId = useId();
  const idPrefix = useId();
  const list = items || [];
  // Only lines still in the bin count, so a restored line drops out of the selection.
  const ticked = selected.filter((id) => list.some((item) => item.id === id));

  function closeOnBackdrop(e) {
    if (e.target === e.currentTarget) onClose();
  }

  function onKeyDown(e) {
    e.stopPropagation();
    if (e.key === 'Escape') onClose();
  }

  function toggleAll() {
    setSelected(toggleAllSelected(ticked, list));
  }

  function toggle(id) {
    setSelected(toggleSelected(ticked, id));
  }

  async function act(action) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function restore(id) {
    act(() => onRestore(id));
  }

  function purge() {
    act(async () => {
      await onPurge(ticked);
      setSelected([]);
    });
  }

  function renderSelectAll() {
    if (!list.length) return null;
    return (
      <span className="trash-select-all">
        <input id={selectAllId} type="checkbox" checked={allSelected(ticked, list)} disabled={busy} onChange={toggleAll} />
        <label htmlFor={selectAllId}>{t('trashDialog.selectAll')}</label>
      </span>
    );
  }

  function renderText(className, name, text, separator) {
    if (!text) return null;
    return (
      <span className={className}>
        {name}
        {separator}
        {text}
      </span>
    );
  }

  function renderItem(item) {
    const names = speakerNames(item.speaker, cnNames);
    const checkboxId = `${idPrefix}-${item.id}`;
    return (
      <li key={item.id} className="trash-item">
        <input
          id={checkboxId}
          type="checkbox"
          checked={ticked.includes(item.id)}
          disabled={busy}
          onChange={() => toggle(item.id)}
        />
        <label htmlFor={checkboxId} className="trash-item-body">
          <span className="line-id">{item.id}</span>
          {renderText('refine-text', names.cn, item.cn, '：')}
          {renderText('refine-en', names.en, item.en, ': ')}
        </label>
        <button type="button" disabled={busy} onClick={() => restore(item.id)}>
          {t('trashDialog.restore')}
        </button>
      </li>
    );
  }

  function renderList() {
    if (!items) return <p className="modal-hint">{t('trashDialog.loading')}</p>;
    if (!items.length) return <p className="empty">{t('trashDialog.empty')}</p>;
    return <ul className="trash-list">{items.map(renderItem)}</ul>;
  }

  function renderError() {
    if (!error) return null;
    return <div className="error">⚠ {error}</div>;
  }

  return createPortal(
    <div className="modal-backdrop" onMouseDown={closeOnBackdrop} onKeyDown={onKeyDown}>
      <div className="modal modal-wide" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="trash-header">
          <h2 id={titleId}>{t('trashDialog.title')}</h2>
          {renderSelectAll()}
        </div>
        <p className="modal-hint">{t('trashDialog.hint')}</p>
        {renderList()}
        {renderError()}
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            {t('trashDialog.cancel')}
          </button>
          <button type="button" className="danger" disabled={busy || !ticked.length} onClick={purge}>
            {t('trashDialog.delete', { count: ticked.length })}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
