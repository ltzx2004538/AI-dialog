import { useState } from 'react';
import { useTranslation } from '../translation/index.jsx';
import TextInputDialog from './TextInputDialog.jsx';
import WorkItem from './WorkItem.jsx';

// counts: { [workId]: { scenes, lines } }.
export default function WorkList({ works, counts, onCreate, onRename, onDelete }) {
  const { t } = useTranslation();
  const [creating, setCreating] = useState(false);

  function openCreate() {
    setCreating(true);
  }

  function closeCreate() {
    setCreating(false);
  }

  function create(name) {
    onCreate(name);
    closeCreate();
  }

  function renderCreateDialog() {
    if (!creating) return null;
    return (
      <TextInputDialog
        title={t('workDialog.createTitle')}
        label={t('workDialog.nameLabel')}
        placeholder={t('workDialog.namePlaceholder')}
        confirmText={t('workDialog.create')}
        cancelText={t('workDialog.cancel')}
        onConfirm={create}
        onCancel={closeCreate}
      />
    );
  }

  function renderWorks() {
    if (works.length === 0) return <p className="empty">{t('work.empty')}</p>;
    return (
      <ul className="scene-items">
        {works.map((work) => (
          <WorkItem
            key={work.id}
            work={work}
            counts={counts[work.id] || { scenes: 0, lines: 0 }}
            onRename={onRename}
            onDelete={onDelete}
          />
        ))}
      </ul>
    );
  }

  return (
    <section className="scene-list">
      <div className="scene-list-header">
        <h2>{t('work.listTitle')}</h2>
        <button type="button" className="primary" onClick={openCreate}>
          {t('work.create')}
        </button>
      </div>

      {renderWorks()}

      {renderCreateDialog()}
    </section>
  );
}
