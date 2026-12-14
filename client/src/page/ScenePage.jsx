import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import CharactersDialog from '../component/CharactersDialog.jsx';
import Composer from '../component/Composer.jsx';
import IconButton from '../component/IconButton.jsx';
import LineList from '../component/LineList.jsx';
import PredictDialog from '../component/PredictDialog.jsx';
import SceneDialog from '../component/SceneDialog.jsx';
import StoryChat from '../component/StoryChat.jsx';
import TrashDialog from '../component/TrashDialog.jsx';
import {
  addToScene,
  chatAboutScene,
  createLine,
  deleteLine,
  generateProfile,
  fetchLines,
  fetchLlms,
  fetchScenes,
  fetchStyles,
  fetchTrash,
  fetchWorks,
  predictLines,
  purgeTrash,
  refineLine,
  restoreLine,
  translateLine,
  updateCharacter,
  updateLine,
  updateLineOrder,
  updateScene,
  removeFromScene,
} from '../service/api.js';
import {
  addMissingCharacters,
  castCharacters,
  otherCharacters,
  renameInScenes,
  renameSpeaker,
  setSceneCast,
  setWorkCharacters,
} from '../service/cast.js';
import {
  CHAT_LLM_STORAGE_KEY,
  chatErrorCode,
  chatLlmId,
  chatStorageKey,
  markAdded,
  markCharactersAdded,
  messagesToSend,
  parseStoredChat,
  replaceTarget,
  replacedLine,
} from '../service/chat.js';
import { applyLineOrder, replaceSceneLines } from '../service/lines.js';
import { sceneIdFromParam, workPath } from '../service/routes.js';
import { readStorage, writeStorage } from '../service/storage.js';
import { useTranslation } from '../translation/index.jsx';

const LLM_STORAGE_KEY = 'dialogue-board.llm';

export default function ScenePage() {
  const { t } = useTranslation();
  const { sceneNumber } = useParams();
  const sceneId = sceneIdFromParam(sceneNumber);
  const [works, setWorks] = useState([]);
  const [scenes, setScenes] = useState(null);
  const [lines, setLines] = useState([]);
  const [showCharacters, setShowCharacters] = useState(false);
  // The bin dialog's deleted lines; null while they load.
  const [trashItems, setTrashItems] = useState(null);
  const [showTrash, setShowTrash] = useState(false);
  const [showPredict, setShowPredict] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [error, setError] = useState('');
  const [llms, setLlms] = useState([]);
  const [llmId, setLlmId] = useState(() => readStorage(LLM_STORAGE_KEY));
  const [styles, setStyles] = useState([]);
  const [chatMessages, setChatMessages] = useState(() => parseStoredChat(readStorage(chatStorageKey(sceneId))));
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState('');
  const [chosenChatLlm, setChosenChatLlm] = useState(() => readStorage(CHAT_LLM_STORAGE_KEY));
  const listEnd = useRef(null);

  useEffect(() => {
    Promise.all([fetchWorks(), fetchScenes(), fetchLines()])
      .then(([loadedWorks, loadedScenes, loadedLines]) => {
        setWorks(loadedWorks);
        setScenes(loadedScenes);
        setLines(loadedLines);
      })
      .catch((err) => setError(err.message));
    // Loaded separately: the page still works without any LLM.
    fetchLlms()
      .then(setLlms)
      .catch((err) => setError(err.message));
    fetchStyles()
      .then(setStyles)
      .catch((err) => setError(err.message));
  }, []);

  // The chat belongs to the scene: switching scenes (same page component, new URL) loads that scene's conversation.
  useEffect(() => {
    setChatMessages(parseStoredChat(readStorage(chatStorageKey(sceneId))));
    setChatError('');
  }, [sceneId]);

  // Fall back to the first LLM if the stored one was removed from .env.
  const activeLlmId = llms.some((l) => l.id === llmId) ? llmId : llms[0]?.id;

  const chatLlmProps = {
    llms,
    value: chatLlmId(llms, chosenChatLlm, activeLlmId),
    onChange: (id) => {
      setChosenChatLlm(id);
      writeStorage(CHAT_LLM_STORAGE_KEY, id);
    },
  };

  const llmProps = {
    llms,
    value: activeLlmId,
    onChange: (id) => {
      setLlmId(id);
      writeStorage(LLM_STORAGE_KEY, id);
    },
  };

  const refineProps = {
    styles,
    onRefine: (id, options) => refineLine(id, { ...options, llm: activeLlmId }),
    onTranslate: (id, options) => translateLine(id, { ...options, llm: activeLlmId }),
  };

  const scene = scenes?.find((s) => s.id === sceneId);
  const sceneLines = useMemo(() => lines.filter((l) => l.sceneId === sceneId), [lines, sceneId]);

  // Characters belong to the work; the scene's cast lists which of them are in it.
  const work = works.find((w) => w.id === scene?.workId);
  const characters = useMemo(() => castCharacters(work, scene), [work, scene]);
  const others = useMemo(() => otherCharacters(work, scene), [work, scene]);
  const speakers = useMemo(() => characters.map((c) => c.name), [characters]);
  const speakerProps = { speakers };
  const cnNames = useMemo(() => Object.fromEntries(characters.map((c) => [c.name, c.cnName])), [characters]);

  const lineCounts = useMemo(() => {
    const counts = {};
    for (const l of sceneLines) counts[l.speaker] = (counts[l.speaker] || 0) + 1;
    return counts;
  }, [sceneLines]);

  // Adding a new name creates the character in the work too, so the work's list takes in whoever it lacks.
  async function addCharacter(character) {
    const cast = await addToScene(sceneId, character);
    setWorks((prev) => addMissingCharacters(prev, work.id, cast));
    setScenes((prev) => setSceneCast(prev, sceneId, cast));
  }

  // Dialog handlers throw on failure so CharactersDialog can show the error itself.
  const characterHandlers = {
    onAdd: addCharacter,
    onAddExisting: (name) => addCharacter({ name }),
    // Edits the work's character, so every scene of the work sees the change.
    onUpdate: async (name, character) => {
      const cast = await updateCharacter(work.id, name, character);
      const workSceneIds = scenes.filter((s) => s.workId === work.id).map((s) => s.id);
      setWorks((prev) => setWorkCharacters(prev, work.id, cast));
      // On rename the server changed every scene's cast and the work's lines too.
      setScenes((prev) => renameInScenes(prev, work.id, name, character.name));
      setLines((prev) => renameSpeaker(prev, workSceneIds, name, character.name));
    },
    // Only out of this scene; the server deleted their lines here too.
    onDelete: async (name) => {
      const cast = await removeFromScene(sceneId, name);
      setScenes((prev) => setSceneCast(prev, sceneId, cast));
      setLines((prev) => prev.filter((l) => !(l.sceneId === sceneId && l.speaker === name)));
    },
    // Uses the LLM picked at the bottom of the page; a stronger model gives a better profile.
    onGenerateProfile: (character) => generateProfile(work.id, { ...character, llm: activeLlmId }),
  };

  function openCharacters() {
    setShowCharacters(true);
  }

  function closeCharacters() {
    setShowCharacters(false);
  }

  function openTrash() {
    setTrashItems(null);
    setShowTrash(true);
    run(async () => {
      try {
        setTrashItems(await fetchTrash(sceneId));
      } catch (err) {
        setShowTrash(false);
        throw err;
      }
    });
  }

  function closeTrash() {
    setShowTrash(false);
  }

  // The restored line is back in its old place; its speaker may have rejoined the cast with it.
  async function restoreFromTrash(lineId) {
    const { lines: restored, cast } = await restoreLine(sceneId, lineId);
    setLines((prev) => replaceSceneLines(prev, sceneId, restored));
    setScenes((prev) => prev.map((s) => (s.id === sceneId ? { ...s, cast } : s)));
    setTrashItems((prev) => prev.filter((item) => item.id !== lineId));
  }

  async function deleteForGood(ids) {
    setTrashItems(await purgeTrash(sceneId, ids));
  }

  function renderTrashDialog() {
    if (!showTrash) return null;
    return (
      <TrashDialog
        items={trashItems}
        cnNames={cnNames}
        onRestore={restoreFromTrash}
        onPurge={deleteForGood}
        onClose={closeTrash}
      />
    );
  }

  function openPredict() {
    setShowPredict(true);
  }

  function closePredict() {
    setShowPredict(false);
  }

  function predict(options) {
    return predictLines(sceneId, { ...options, llm: activeLlmId });
  }

  // Lines are created one by one so they keep their order and get consecutive IDs.
  async function addPredicted(predicted) {
    for (const line of predicted) {
      const created = await createLine({ ...line, sceneId });
      setLines((prev) => [...prev, created]);
    }
    requestAnimationFrame(() => listEnd.current?.scrollIntoView({ behavior: 'smooth' }));
  }

  // update(prev) -> next; works on the latest messages, since replies and added lines arrive after an await.
  function updateChat(update) {
    const key = chatStorageKey(sceneId);
    setChatMessages((prev) => {
      const next = update(prev);
      writeStorage(key, JSON.stringify(next));
      return next;
    });
  }

  // A failed question stays visible (marked, with the error code) but is not sent again, so the next question still
  // gets a clean history. history: the conversation to ask after; a retry passes it without the failed question.
  async function sendChat(text, history = chatMessages) {
    const asked = [...history, { role: 'user', content: text }];
    const index = asked.length - 1;
    updateChat(() => asked);
    setChatLoading(true);
    setChatError('');
    try {
      const { reply, lines, characters } = await chatAboutScene(sceneId, {
        messages: messagesToSend(asked),
        llm: chatLlmProps.value,
      });
      const answer = { role: 'assistant', content: reply };
      if (lines.length) Object.assign(answer, { lines, added: [] });
      if (characters?.length) Object.assign(answer, { characters, addedCharacters: [] });
      updateChat((prev) => [...prev, answer]);
    } catch (err) {
      const errorCode = chatErrorCode(err);
      updateChat((prev) => prev.map((m, i) => (i === index ? { ...m, failed: true, errorCode } : m)));
      // The bubble shows only the code; a timeout has none, so it gets its explanation below.
      if (err.timeout) setChatError(t('storyChat.timeout'));
    } finally {
      setChatLoading(false);
    }
  }

  // The failed question moves to the end and is asked again, so it is not shown twice.
  function retryChat(index) {
    sendChat(chatMessages[index].content, chatMessages.filter((_, i) => i !== index));
  }

  // A suggestion with the ID of a script line replaces that line (same ID, same place); the others go to the end of the
  // scene one by one, like predicted lines, so they keep their order.
  async function addChatLines(messageIndex, lineIndexes) {
    const message = chatMessages[messageIndex];
    setChatError('');
    try {
      for (const index of lineIndexes) {
        const { speaker, cn, en } = message.lines[index];
        const target = replaceTarget(message.lines[index], sceneLines);
        if (target) {
          const updated = await updateLine(target.id, replacedLine(message.lines[index], target));
          setLines((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
        } else {
          const created = await createLine({ speaker, cn, en, sceneId });
          setLines((prev) => [...prev, created]);
        }
        updateChat((prev) => markAdded(prev, messageIndex, [index]));
      }
      requestAnimationFrame(() => listEnd.current?.scrollIntoView({ behavior: 'smooth' }));
    } catch (err) {
      setChatError(err.message);
    }
  }

  // Suggested characters join this scene's cast, and the work's character list as new characters, one by one in order.
  async function addChatCharacters(messageIndex, characterIndexes) {
    const message = chatMessages[messageIndex];
    setChatError('');
    try {
      for (const index of characterIndexes) {
        const { name, cnName, personality } = message.characters[index];
        await addCharacter({ name, cnName, personality });
        updateChat((prev) => markCharactersAdded(prev, messageIndex, [index]));
      }
    } catch (err) {
      setChatError(err.message);
    }
  }

  function clearChat() {
    setChatError('');
    updateChat(() => []);
  }

  function renderCharactersDialog() {
    if (!showCharacters) return null;
    return (
      <CharactersDialog
        scope="scene"
        characters={characters}
        others={others}
        lineCounts={lineCounts}
        {...characterHandlers}
        onClose={closeCharacters}
      />
    );
  }

  // Disabled with an explanation when no LLM is configured in .env.
  function renderPredictButton() {
    if (!llms.length) {
      return (
        <button type="button" disabled title={t('predictDialog.noLlm')}>
          ✦ {t('predictDialog.open')}
        </button>
      );
    }
    return (
      <button type="button" onClick={openPredict}>
        ✦ {t('predictDialog.open')}
      </button>
    );
  }

  function renderPredictDialog() {
    if (!showPredict) return null;
    return <PredictDialog onPredict={predict} onAdd={addPredicted} onClose={closePredict} />;
  }

  function openSettings() {
    setShowSettings(true);
  }

  function closeSettings() {
    setShowSettings(false);
  }

  // scene: { name, source, cast }
  function saveSettings(changes) {
    closeSettings();
    run(async () => {
      const updated = await updateScene(sceneId, changes);
      setScenes((prev) => prev.map((s) => (s.id === sceneId ? updated : s)));
    });
  }

  function renderSettingsDialog() {
    if (!showSettings) return null;
    return (
      <SceneDialog
        title={t('sceneDialog.editTitle')}
        initialValue={scene}
        characters={work?.characters || []}
        lockedNames={Object.keys(lineCounts)}
        confirmText={t('sceneDialog.save')}
        onConfirm={saveSettings}
        onCancel={closeSettings}
      />
    );
  }

  async function run(action) {
    try {
      setError('');
      await action();
    } catch (err) {
      setError(err.message);
    }
  }

  const handleAdd = (line) =>
    run(async () => {
      const created = await createLine({ ...line, sceneId });
      setLines((prev) => [...prev, created]);
      requestAnimationFrame(() => listEnd.current?.scrollIntoView({ behavior: 'smooth' }));
    });

  const handleUpdate = (id, line) =>
    run(async () => {
      const updated = await updateLine(id, line);
      setLines((prev) => prev.map((l) => (l.id === id ? updated : l)));
    });

  const handleDelete = (id) =>
    run(async () => {
      await deleteLine(id);
      setLines((prev) => prev.filter((l) => l.id !== id));
    });

  // Shown in the new order right away; if saving fails, reload so the list matches the file again.
  const handleReorder = (ids) =>
    run(async () => {
      setLines((prev) => applyLineOrder(prev, sceneId, ids));
      try {
        await updateLineOrder(sceneId, ids);
      } catch (err) {
        setLines(await fetchLines());
        throw err;
      }
    });

  const lineProps = { speakerProps, cnNames, refineProps, onUpdate: handleUpdate, onDelete: handleDelete };

  let backLink = <Link to="/" className="back-link">{t('work.back')}</Link>;
  if (work) backLink = <Link to={workPath(work.id)} className="back-link">{t('scene.back', { work: work.name })}</Link>;

  function renderError() {
    if (!error) return null;
    return <div className="error">⚠ {error}</div>;
  }

  // Still loading (and no load error yet).
  if (!scenes && !error) return backLink;

  function renderNotFound() {
    if (error) return renderError();
    return <p className="empty">{t('scene.notFound')}</p>;
  }

  if (!scene) {
    return (
      <div className="scene-page">
        {backLink}
        {renderNotFound()}
      </div>
    );
  }

  return (
    <div className="scene-page">
      {backLink}
      <div className="scene-header">
        <h2>{scene.name}</h2>
        <IconButton icon="gear" label={t('scene.settings')} onClick={openSettings} />
        <span className="count">
          {scene.id} · {t('scene.lineCount', { count: sceneLines.length })}
        </span>
        <div className="scene-header-actions">
          <IconButton icon="bin" label={t('scene.trash')} onClick={openTrash} />
          <button type="button" onClick={openCharacters}>
            {t('characters.manage')}
          </button>
        </div>
      </div>

      {renderError()}

      <LineList lines={sceneLines} lineProps={lineProps} onReorder={handleReorder}>
        <li ref={listEnd} className="list-end">
          {renderPredictButton()}
        </li>
      </LineList>

      <Composer speakerProps={speakerProps} llmProps={llmProps} onSubmit={handleAdd} />

      {renderCharactersDialog()}
      {renderPredictDialog()}
      {renderSettingsDialog()}
      {renderTrashDialog()}
      <StoryChat
        messages={chatMessages}
        loading={chatLoading}
        error={chatError}
        disabled={!llms.length}
        cnNames={cnNames}
        sceneLines={sceneLines}
        llmProps={chatLlmProps}
        onSend={sendChat}
        onRetry={retryChat}
        onAddLines={addChatLines}
        onAddCharacters={addChatCharacters}
        onClear={clearChat}
      />
    </div>
  );
}
