import { useState } from 'react';
import { Link } from 'react-router-dom';
import { workPath } from '../service/routes.js';
import { useTranslation } from '../translation/index.jsx';
import ActionMenu from './ActionMenu.jsx';
import TextInputDialog from './TextInputDialog.jsx';

// counts: { scenes, lines } in this work, shown in the delete confirmation since those go too.
export default function WorkItem({ work, counts, onRename, onDelete }) {
  const { t } = useTranslation();
  const [mode, setMode] = useState('view'); // view | rename | confirm

  function backToView() {
    setMode('view');
  }

  function startRename() {
    setMode('rename');
  }

  function askDelete() {
    setMode('confirm');
  }

  function confirmDelete() {
    onDelete(work.id);
  }

  function rename(name) {
    onRename(work.id, name);
    backToView();
  }

  function renderActions() {
    if (mode === 'confirm') {
      return (
        <div className="confirm scene-confirm">
          <span>{t('work.deleteConfirm', counts)}</span>
          <span className="confirm-buttons">
            <button className="danger" onClick={confirmDelete}>{t('work.delete')}</button>
            <button onClick={backToView}>{t('work.cancel')}</button>
          </span>
        </div>
      );
    }
    return (
      <div className="scene-actions">
        <ActionMenu
          label={t('work.actions')}
          items={[
            { label: t('work.rename'), onClick: startRename },
            { label: t('work.delete'), onClick: askDelete, danger: true },
          ]}
        />
      </div>
    );
  }

  function renderDialog() {
    if (mode !== 'rename') return null;
    return (
      <TextInputDialog
        title={t('workDialog.renameTitle')}
        label={t('workDialog.nameLabel')}
        placeholder={t('workDialog.namePlaceholder')}
        initialValue={work.name}
        confirmText={t('workDialog.save')}
        cancelText={t('workDialog.cancel')}
        onConfirm={rename}
        onCancel={backToView}
      />
    );
  }

  return (
    <li className="scene-item">
      <Link to={workPath(work.id)} className="scene-link">
        <span className="scene-name">{work.name}</span>
        <span className="scene-meta">
          {work.id} · {t('work.sceneCount', { count: counts.scenes })} · {t('scene.characterCount', { count: work.characters.length })}
        </span>
      </Link>
      {renderActions()}
      {renderDialog()}
    </li>
  );
}
