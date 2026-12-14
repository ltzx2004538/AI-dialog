import { useEffect, useRef, useState } from 'react';
import { gridInsertionIndex, isMove, moveId } from '../service/reorder.js';
import { useTranslation } from '../translation/index.jsx';
import SceneDialog from './SceneDialog.jsx';
import SceneItem from './SceneItem.jsx';

// While dragging near the top or bottom of the window, the page scrolls so cards off screen can be reached.
const SCROLL_EDGE = 60;
const SCROLL_STEP = 12;
const KEY_STEPS = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 2, ArrowDown: 2 };

// characters: the work's characters, offered as the cast of a new scene.
// Cards are reordered like lines: drag a card's grip (pointer events: mouse, pen or finger) or focus it and press the
// arrow keys. onReorder(ids): the work's scene IDs in the new order.
export default function SceneList({ scenes, characters, lineCounts, onCreate, onRename, onCopy, onDelete, onReorder }) {
  const { t } = useTranslation();
  const [creating, setCreating] = useState(false);
  // { from, to } while a card is dragged: from is its index, to the insertion index (0..scenes.length).
  const [drag, setDrag] = useState(null);
  const listRef = useRef(null);
  const refocusId = useRef(null);

  // Moving a card can take focus off its grip; give it back so the arrow keys keep working.
  useEffect(() => {
    if (!refocusId.current || !listRef.current) return;
    listRef.current.querySelector(`.drag-handle[data-scene-id="${refocusId.current}"]`)?.focus();
    refocusId.current = null;
  }, [scenes]);

  function indexOf(e) {
    return scenes.findIndex((s) => s.id === e.currentTarget.dataset.sceneId);
  }

  function insertionIndex(e) {
    const cards = [...listRef.current.querySelectorAll('li[data-scene-id]')];
    return gridInsertionIndex(cards.map((card) => card.getBoundingClientRect()), e.clientX, e.clientY);
  }

  function move(from, to) {
    if (!isMove(from, to)) return;
    onReorder(moveId(scenes.map((s) => s.id), from, to));
  }

  function startDrag(e) {
    if (e.button !== 0) return;
    // No text selection and no focus change while dragging; capture keeps the moves coming outside the grip.
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const from = indexOf(e);
    setDrag({ from, to: from });
  }

  function moveDrag(e) {
    if (!drag) return;
    if (e.clientY < SCROLL_EDGE) window.scrollBy(0, -SCROLL_STEP);
    else if (e.clientY > window.innerHeight - SCROLL_EDGE) window.scrollBy(0, SCROLL_STEP);
    const to = insertionIndex(e);
    if (to !== drag.to) setDrag({ ...drag, to });
  }

  function endDrag() {
    if (!drag) return;
    setDrag(null);
    move(drag.from, drag.to);
  }

  function cancelDrag() {
    setDrag(null);
  }

  // Left / up moves a card one place earlier, right / down one place later.
  function moveByKey(e) {
    const step = KEY_STEPS[e.key];
    if (!step) return;
    e.preventDefault();
    const from = indexOf(e);
    const to = from + step;
    if (to < 0 || to > scenes.length) return;
    refocusId.current = scenes[from].id;
    move(from, to);
  }

  const dragHandleProps = {
    onPointerDown: startDrag,
    onPointerMove: moveDrag,
    onPointerUp: endDrag,
    onPointerCancel: cancelDrag,
    onKeyDown: moveByKey,
  };

  function dragClass(index) {
    if (!drag) return '';
    if (index === drag.from) return 'dragging';
    if (!isMove(drag.from, drag.to)) return '';
    if (index === drag.to) return 'drop-before';
    if (index === scenes.length - 1 && drag.to === scenes.length) return 'drop-after';
    return '';
  }

  function listClass() {
    if (drag) return 'scene-items reordering';
    return 'scene-items';
  }

  function openCreate() {
    setCreating(true);
  }

  function closeCreate() {
    setCreating(false);
  }

  // scene: { name, source, cast }
  function create(scene) {
    onCreate(scene);
    closeCreate();
  }

  function renderCreateDialog() {
    if (!creating) return null;
    return (
      <SceneDialog
        title={t('sceneDialog.createTitle')}
        characters={characters}
        confirmText={t('sceneDialog.create')}
        onConfirm={create}
        onCancel={closeCreate}
      />
    );
  }

  function renderScenes() {
    if (scenes.length === 0) return <p className="empty">{t('scene.empty')}</p>;
    return (
      <ul ref={listRef} className={listClass()}>
        {scenes.map((scene, index) => (
          <SceneItem
            key={scene.id}
            scene={scene}
            lineCount={lineCounts[scene.id] || 0}
            dragHandleProps={dragHandleProps}
            dragClass={dragClass(index)}
            onRename={onRename}
            onCopy={onCopy}
            onDelete={onDelete}
          />
        ))}
      </ul>
    );
  }

  return (
    <section className="scene-list">
      <div className="scene-list-header">
        <h2>{t('scene.listTitle')}</h2>
        <button type="button" className="primary" onClick={openCreate}>
          {t('scene.create')}
        </button>
      </div>

      {renderScenes()}

      {renderCreateDialog()}
    </section>
  );
}
