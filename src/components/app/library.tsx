import { useEffect, useState } from 'react';
import { BiMusic } from 'react-icons/bi/index';
import { Category } from '@/components/categories/category';
import { useSoundStore } from '@/stores/sound';
import styles from './library.module.css';

const api = '/api/sleep/library';
type Items = Record<string, string>;
export function Library() {
  const [items, setItems] = useState<Items>({});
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
              : '/upload?name=' + encodeURIComponent(label)),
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
  const sounds = Object.entries(items).map(([key, label]) => ({
    id: 'custom-' + key,
    label,
    src: '/sounds/custom/' + key + '.mp3',
    icon: <BiMusic />,
  }));
  return (
    <section className={styles.library}>
      <details>
        <summary>Custom sounds · Upload &amp; backup ({sounds.length})</summary>
        <p>
          Choose audio files up to 100 MB and 30 minutes each. The library holds
          up to 100 sounds or 512 MB. Anyone with access to Moodist can listen
          and download.
        </p>
        <input
          type="text"
          aria-label="Custom sound name"
          placeholder="Optional name for one sound"
          maxLength={100}
          value={name}
          onChange={event => setName(event.target.value)}
        />
        <div>
          <label>
            Upload sounds
            <input
              disabled={busy}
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
        <p role="status">{status}</p>
      </details>
      {sounds.length > 0 && (
        <Category
          title="My sounds"
          id="custom"
          icon={<BiMusic />}
          sounds={sounds}
        />
      )}
    </section>
  );
}
