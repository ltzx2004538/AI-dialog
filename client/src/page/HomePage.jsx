import { useEffect, useMemo, useState } from 'react';
import WorkList from '../component/WorkList.jsx';
import { createWork, deleteWork, fetchLines, fetchScenes, fetchWorks, updateWork } from '../service/api.js';
import { workCounts } from '../service/cast.js';

// The list of works; each work holds its scenes and its characters.
export default function HomePage() {
  const [works, setWorks] = useState([]);
  const [scenes, setScenes] = useState([]);
  const [lines, setLines] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([fetchWorks(), fetchScenes(), fetchLines()])
      .then(([loadedWorks, loadedScenes, loadedLines]) => {
        setWorks(loadedWorks);
        setScenes(loadedScenes);
        setLines(loadedLines);
      })
      .catch((err) => setError(err.message));
  }, []);

  const counts = useMemo(() => workCounts(scenes, lines), [scenes, lines]);

  async function run(action) {
    try {
      setError('');
      await action();
    } catch (err) {
      setError(err.message);
    }
  }

  const handleCreate = (name) =>
    run(async () => {
      const created = await createWork(name);
      setWorks((prev) => [...prev, created]);
    });

  const handleRename = (id, name) =>
    run(async () => {
      const updated = await updateWork(id, name);
      setWorks((prev) => prev.map((w) => (w.id === id ? updated : w)));
    });

  // The server deleted the work's scenes and their lines too.
  const handleDelete = (id) =>
    run(async () => {
      await deleteWork(id);
      const sceneIds = scenes.filter((s) => s.workId === id).map((s) => s.id);
      setWorks((prev) => prev.filter((w) => w.id !== id));
      setScenes((prev) => prev.filter((s) => s.workId !== id));
      setLines((prev) => prev.filter((l) => !sceneIds.includes(l.sceneId)));
    });

  function renderError() {
    if (!error) return null;
    return <div className="error">⚠ {error}</div>;
  }

  return (
    <>
      {renderError()}
      <WorkList works={works} counts={counts} onCreate={handleCreate} onRename={handleRename} onDelete={handleDelete} />
    </>
  );
}
