import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import CharactersDialog from '../component/CharactersDialog.jsx';
import IconButton from '../component/IconButton.jsx';
import SceneList from '../component/SceneList.jsx';
import TextInputDialog from '../component/TextInputDialog.jsx';
import {
  copyScene,
  createCharacter,
  createScene,
  deleteCharacter,
  deleteScene,
  fetchLines,
  fetchLlms,
  fetchScenes,
  fetchWorks,
  generateProfile,
  updateCharacter,
  updateScene,
  updateSceneOrder,
  updateWork,
} from '../service/api.js';
import {
  removeFromScenes,
  removeSpeaker,
  renameInScenes,
  renameSpeaker,
  setWorkCharacters,
  speakerLineCounts,
} from '../service/cast.js';
import { applyGroupOrder } from '../service/reorder.js';
import { workIdFromParam } from '../service/routes.js';
import { readStorage } from '../service/storage.js';
import { useTranslation } from '../translation/index.jsx';

// Same key as ScenePage: the profile uses the LLM picked at the bottom of a scene.
const LLM_STORAGE_KEY = 'dialogue-board.llm';

// One work: its scenes and the characters every scene picks its cast from.
export default function WorkPage() {
  const { t } = useTranslation();
  const { workNumber } = useParams();
  const workId = workIdFromParam(workNumber);
  const [works, setWorks] = useState(null);
  const [scenes, setScenes] = useState([]);
  const [lines, setLines] = useState([]);
  const [llms, setLlms] = useState([]);
  const [showCharacters, setShowCharacters] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([fetchWorks(), fetchScenes(), fetchLines()])
      .then(([loadedWorks, loadedScenes, loadedLines]) => {
        setWorks(loadedWorks);
        setScenes(loadedScenes);
        setLines(loadedLines);
      })
      .catch((err) => setError(err.message));
    // Only needed to generate profiles; the page works without any LLM.
    fetchLlms()
      .then(setLlms)
      .catch(() => setLlms([]));
  }, []);

  const work = works?.find((w) => w.id === workId);
  const workScenes = useMemo(() => scenes.filter((s) => s.workId === workId), [scenes, workId]);
  const sceneIds = useMemo(() => workScenes.map((s) => s.id), [workScenes]);
  const lineCounts = useMemo(() => {
    const counts = {};
    for (const l of lines) counts[l.sceneId] = (counts[l.sceneId] || 0) + 1;
    return counts;
  }, [lines]);
  const speakerCounts = useMemo(() => speakerLineCounts(lines, sceneIds), [lines, sceneIds]);

  const storedLlm = readStorage(LLM_STORAGE_KEY);
  const activeLlmId = llms.some((l) => l.id === storedLlm) ? storedLlm : llms[0]?.id;

  async function run(action) {
    try {
      setError('');
      await action();
    } catch (err) {
      setError(err.message);
    }
  }

  // scene: { name, source, cast }
  const handleCreate = (scene) =>
    run(async () => {
      const created = await createScene({ ...scene, workId });
      setScenes((prev) => [...prev, created]);
    });

  const handleRename = (id, name) =>
    run(async () => {
      const updated = await updateScene(id, { name });
      setScenes((prev) => prev.map((s) => (s.id === id ? updated : s)));
    });

  // Shown right after the original, where the server puts it too.
  const handleCopy = (id, name) =>
    run(async () => {
      const created = await copyScene(id, name);
      setScenes((prev) => {
        const next = [...prev];
        next.splice(prev.findIndex((s) => s.id === id) + 1, 0, created);
        return next;
      });
    });

  // Shown in the new order right away; if saving fails, reload so the cards match the file again.
  const handleReorder = (ids) =>
    run(async () => {
      setScenes((prev) => applyGroupOrder(prev, (s) => s.workId === workId, ids));
      try {
        await updateSceneOrder(workId, ids);
      } catch (err) {
        setScenes(await fetchScenes());
        throw err;
      }
    });

  const handleDelete = (id) =>
    run(async () => {
      await deleteScene(id);
      setScenes((prev) => prev.filter((s) => s.id !== id));
      setLines((prev) => prev.filter((l) => l.sceneId !== id));
    });

  const setCharacters = (cast) => setWorks((prev) => setWorkCharacters(prev, workId, cast));

  // Dialog handlers throw on failure so CharactersDialog can show the error itself.
  const characterHandlers = {
    onAdd: async (character) => setCharacters(await createCharacter(workId, character)),
    onUpdate: async (name, character) => {
      setCharacters(await updateCharacter(workId, name, character));
      // On rename the server changed every scene's cast and the lines too.
      setScenes((prev) => renameInScenes(prev, workId, name, character.name));
      setLines((prev) => renameSpeaker(prev, sceneIds, name, character.name));
    },
    onDelete: async (name) => {
      setCharacters(await deleteCharacter(workId, name));
      setScenes((prev) => removeFromScenes(prev, workId, name));
      setLines((prev) => removeSpeaker(prev, sceneIds, name));
    },
    onGenerateProfile: (character) => generateProfile(workId, { ...character, llm: activeLlmId }),
  };

  function openCharacters() {
    setShowCharacters(true);
  }

  function closeCharacters() {
    setShowCharacters(false);
  }

  function startRename() {
    setRenaming(true);
  }

  function stopRename() {
    setRenaming(false);
  }

  function renameWork(name) {
    stopRename();
    run(async () => {
      const updated = await updateWork(workId, name);
      setWorks((prev) => prev.map((w) => (w.id === workId ? updated : w)));
    });
  }

  function renderError() {
    if (!error) return null;
    return <div className="error">⚠ {error}</div>;
  }

  function renderCharactersDialog() {
    if (!showCharacters) return null;
    return (
      <CharactersDialog
        scope="work"
        characters={work.characters}
        lineCounts={speakerCounts}
        {...characterHandlers}
        onClose={closeCharacters}
      />
    );
  }

  function renderRenameDialog() {
    if (!renaming) return null;
    return (
      <TextInputDialog
        title={t('workDialog.renameTitle')}
        label={t('workDialog.nameLabel')}
        placeholder={t('workDialog.namePlaceholder')}
        initialValue={work.name}
        confirmText={t('workDialog.save')}
        cancelText={t('workDialog.cancel')}
        onConfirm={renameWork}
        onCancel={stopRename}
      />
    );
  }

  const backLink = <Link to="/" className="back-link">{t('work.back')}</Link>;

  // Still loading (and no load error yet).
  if (!works && !error) return backLink;

  if (!work) {
    let message = <p className="empty">{t('work.notFound')}</p>;
    if (error) message = renderError();
    return (
      <div className="scene-page">
        {backLink}
        {message}
      </div>
    );
  }

  return (
    <div className="scene-page">
      {backLink}
      <div className="scene-header">
        <h2>{work.name}</h2>
        <IconButton icon="gear" label={t('work.settings')} onClick={startRename} />
        <span className="count">
          {work.id} · {t('work.sceneCount', { count: workScenes.length })} · {t('scene.characterCount', { count: work.characters.length })}
        </span>
        <div className="scene-header-actions">
          <button type="button" onClick={openCharacters}>
            {t('characters.workManage')}
          </button>
        </div>
      </div>

      {renderError()}

      <SceneList
        scenes={workScenes}
        characters={work.characters}
        lineCounts={lineCounts}
        onCreate={handleCreate}
        onRename={handleRename}
        onCopy={handleCopy}
        onDelete={handleDelete}
        onReorder={handleReorder}
      />

      {renderCharactersDialog()}
      {renderRenameDialog()}
    </div>
  );
}
