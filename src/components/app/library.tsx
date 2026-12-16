import { useEffect, useState } from 'react';
import { BiMusic } from 'react-icons/bi/index';
import { sounds as catalog } from '@/data/sounds';
import { useSoundStore } from '@/stores/sound';
import styles from './library.module.css';

const api = '/api/sleep/library';
export type Items = Record<string, { label: string; category: string }>;
export function withUploads(items: Items) {
  return catalog.categories.map(category => ({
    ...category,
    sounds: [
      ...Object.entries(items)
        .filter(([, item]) => item.category === category.id)
        .map(([key, item]) => ({
          id: 'custom-' + key,
          label: item.label,
          src: '/sounds/custom/' + key + '.mp3',
          icon: <BiMusic />,
        })),
      ...category.sounds,
    ],
  }));
}
export function Library({
  items,
  setItems,
}: {
  items: Items;
  setItems: (items: Items) => void;
}) {
  const [category, setCategory] = useState('');
  const options = catalog.categories.map(c => (
    <option key={c.id} value={c.id}>
      {c.title}
    </option>
  ));
  async function move(id: string, target: string) {
    setBusy(true);
    try {
      const r = await fetch(
        api + '/move?' + new URLSearchParams({ id, category: target }),
        { method: 'POST', headers: { 'X-Moodist': 'library' } },
      );
      const result = await r.json();
      if (!r.ok) throw new Error(result.error);
      install(result.items);
      setStatus(
        'Moved ' +
          items[id].label +
          ' to ' +
          catalog.categories.find(c => c.id === target)?.title +
          '.',
      );
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Could not move sound.');
    } finally {
      setBusy(false);
    }
  }
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  function install(data: Items) {
    const state = useSoundStore.getState();
    const next = { ...state.sounds };
    let changed = false;
    for (const key of Object.keys(data)) {
      if (next['custom-' + key]) continue;
      next['custom-' + key] = {
        isSelected: false,
        isOscillating: false,
        isFavorite: false,
        volume: 0.5,
      };
      changed = true;
    }
    if (changed) useSoundStore.setState({ sounds: next, history: null });
    setItems(data);
  }
  useEffect(() => {
    async function refresh() {
      if (document.hidden) return;
      try {
        const r = await fetch(api, { cache: 'no-store' });
        if (r.ok) install((await r.json()).items);
      } catch {}
    }
    void refresh();
    document.addEventListener('visibilitychange', refresh);
    const timer = setInterval(refresh, 30000);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  async function importFiles(files: File[], restore: boolean) {
    if (!files.length) return;
    setBusy(true);
    try {
      let added = 0;
      for (const file of files) {
        setStatus(
          restore ? 'Checking backup…' : 'Converting ' + file.name + '…',
        );
        const label =
          files.length === 1 && name.trim()
            ? name.trim()
            : file.name.replace(/\.[^.]+$/, '');
        const response = await fetch(
          api +
            (restore
              ? '/restore'
              : '/upload?' + new URLSearchParams({ name: label, category })),
          { method: 'POST', headers: { 'X-Moodist': 'library' }, body: file },
        );
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        install(result.items);
        added = Object.keys(result.items).length - Object.keys(items).length;
      }
      setName('');
      setStatus(
        added
          ? 'Added ' + added + ' sound' + (added === 1 ? '' : 's') + '.'
          : 'Already in your library.',
      );
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Import failed.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={styles.library}>
      <details>
        <summary>
          Custom sounds · Upload &amp; backup ({Object.keys(items).length})
        </summary>
        <p>
          Choose audio files up to 100 MB and 30 minutes each. The library holds
          up to 100 sounds or 512 MB. Anyone with access to Moodist can listen
          and download.
        </p>
        <div>
          <select
            aria-label="Upload category"
            value={category}
            disabled={busy}
            onChange={e => setCategory(e.target.value)}
          >
            <option value="" disabled>
              Choose a category
            </option>
            {options}
          </select>
          <input
            disabled={busy}
            type="text"
            aria-label="Custom sound name"
            placeholder="Optional name for one sound"
            maxLength={100}
            value={name}
            onChange={event => setName(event.target.value)}
          />
        </div>
        <div>
          <label aria-disabled={busy || !category}>
            Upload sounds
            <input
              disabled={busy || !category}
              type="file"
              multiple
              accept=".mp3,.wav,.flac,.ogg,.m4a,.aac,.webm"
              onChange={e => {
                void importFiles(Array.from(e.target.files ?? []), false);
                e.target.value = '';
              }}
            />
          </label>
          <a href={api + '/backup'} download>
            Download ZIP
          </a>
          <label>
            Restore ZIP
            <input
              disabled={busy}
              type="file"
              accept=".zip"
              onChange={e => {
                void importFiles(Array.from(e.target.files ?? []), true);
                e.target.value = '';
              }}
            />
          </label>
        </div>
        {Object.keys(items).length > 0 && (
          <details className={styles.manage}>
            <summary>Move uploaded sounds</summary>
            {Object.entries(items).map(([id, item]) => (
              <div key={id}>
                <span>{item.label}</span>
                <select
                  disabled={busy}
                  value={item.category}
                  aria-label={'Category for ' + item.label}
                  onChange={e => void move(id, e.target.value)}
                >
                  {options}
                </select>
              </div>
            ))}
          </details>
        )}
        <p role="status">{status}</p>
      </details>
    </section>
  );
}
