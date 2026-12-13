import { useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { toggleCastName } from '../service/cast.js';
import { useTranslation } from '../translation/index.jsx';

const EMPTY = { name: '', source: '', cast: [] };

// Create or edit a scene: name (required) + source, the scene's original script (pasted lines and/or links)
// that the server sends to the LLM as a reference when refining or predicting, + the cast picked from the work.
// characters: the work's characters to pick from. lockedNames: people with lines in the scene; they stay ticked,
// because taking them out also deletes their lines (done from the characters dialog, which asks first).
// onConfirm({ name, source, cast }); the parent closes the dialog.
export default function SceneDialog({ title, initialValue = EMPTY, characters, lockedNames = [], confirmText, onConfirm, onCancel }) {
  const { t } = useTranslation();
  const [name, setName] = useState(initialValue.name);
  const [source, setSource] = useState(initialValue.source || '');
  const [cast, setCast] = useState(initialValue.cast || []);
  const titleId = useId();
  const nameId = useId();
  const sourceId = useId();
  const castId = useId();

  function submit(e) {
    e.preventDefault();
    // React events bubble through portals, so keep this from submitting the form behind the dialog.
    e.stopPropagation();
    if (name.trim()) onConfirm({ name: name.trim(), source: source.trim(), cast });
  }

  function toggle(characterName) {
    setCast((prev) => toggleCastName(prev, characterName));
  }

  // Clicks on the dimmed area (not inside the dialog) close it.
  function closeOnBackdrop(e) {
    if (e.target === e.currentTarget) onCancel();
  }

  function onKeyDown(e) {
    e.stopPropagation();
    if (e.key === 'Escape') onCancel();
  }

  function renderCastOption(character, index) {
    const id = `${castId}-${index}`;
    let label = character.name;
    if (character.cnName) label = `${character.name} · ${character.cnName}`;
    return (
      <li key={character.name} className="cast-option">
        <input
          id={id}
          type="checkbox"
          checked={cast.includes(character.name)}
          disabled={lockedNames.includes(character.name)}
          onChange={() => toggle(character.name)}
        />
        <label htmlFor={id}>{label}</label>
      </li>
    );
  }

  function renderCastHint() {
    if (!lockedNames.length) return null;
    return <p className="refine-hint">{t('sceneDialog.castLockedHint')}</p>;
  }

  function renderCastPicker() {
    if (!characters) return null;
    let options = <p className="refine-hint">{t('sceneDialog.noCharacters')}</p>;
    if (characters.length) options = <ul className="cast-picker">{characters.map(renderCastOption)}</ul>;
    return (
      <fieldset className="cast-fieldset">
        <legend className="modal-label">{t('sceneDialog.castLabel')}</legend>
        {options}
        {renderCastHint()}
      </fieldset>
    );
  }

  return createPortal(
    <div className="modal-backdrop" onMouseDown={closeOnBackdrop} onKeyDown={onKeyDown}>
      <form className="modal modal-wide" role="dialog" aria-modal="true" aria-labelledby={titleId} onSubmit={submit}>
        <h2 id={titleId}>{title}</h2>
        <label className="modal-label" htmlFor={nameId}>{t('sceneDialog.nameLabel')}</label>
        <input
          id={nameId}
          className="text-input"
          autoFocus
          placeholder={t('sceneDialog.namePlaceholder')}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        {renderCastPicker()}
        <label className="modal-label" htmlFor={sourceId}>{t('sceneDialog.sourceLabel')}</label>
        <textarea
          id={sourceId}
          className="text-input scene-source-input"
          rows={10}
          placeholder={t('sceneDialog.sourcePlaceholder')}
          value={source}
          onChange={(e) => setSource(e.target.value)}
        />
        <p className="refine-hint">{t('sceneDialog.sourceHint')}</p>
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>{t('sceneDialog.cancel')}</button>
          <button type="submit" className="primary" disabled={!name.trim()}>{confirmText}</button>
        </div>
      </form>
    </div>,
    document.body
  );
}
