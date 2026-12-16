import { create } from 'zustand';
import { sounds } from '@/data/sounds';
import { useSettingsStore } from '@/stores/settings';
import { useSoundStore } from '@/stores/sound';
import {
  currentMix,
  speakerRequest,
  speakerSessionEvent,
  type SharedSession,
} from './speaker-playback';

type State = {
  current: SharedSession | null;
  list: SharedSession[];
  message: string;
  stopping: boolean;
};
export const useRemote = create<State>(() => ({
  current: null,
  list: [],
  message: '',
  stopping: false,
}));
const set = useRemote.setState;
let applying = false;
let pending = false;
let writing = false;
let generation = 0;
let timer: ReturnType<typeof setTimeout>;

export function follow(session: SharedSession | null) {
  generation++;
  clearTimeout(timer);
  pending = false;
  applying = true;
  if (session) {
    const layers = new Map(session.layers.map(layer => [layer.path, layer]));
    const next = { ...useSoundStore.getState().sounds };
    for (const sound of sounds.categories.flatMap(
      category => category.sounds,
    )) {
      const layer = layers.get(
        sound.src.slice(sound.src.indexOf('/sounds/') + 1),
      );
      next[sound.id] = {
        ...next[sound.id],
        isSelected: !!layer,
        volume: layer?.volume ?? 0.5,
        isOscillating: layer?.swell ?? false,
        pan: layer?.pan ?? 0,
        motion: layer?.motion ?? 'manual',
      };
    }
    for (const id of Object.keys(next))
      if (id.startsWith('custom-'))
        next[id] = { ...next[id], isSelected: false };
    for (const layer of session.layers) {
      if (!layer.path.startsWith('sounds/custom/')) continue;
      const id = 'custom-' + layer.path.slice(14, -4);
      next[id] = {
        isSelected: true,
        volume: layer.volume,
        isOscillating: layer.swell,
        pan: layer.pan ?? 0,
        motion: layer.motion ?? 'manual',
        isFavorite: next[id]?.isFavorite ?? false,
      };
    }
    useSoundStore.setState({
      sounds: next,
      isPlaying: false,
      history: null,
      tones: session.layers.filter(layer => layer.path.startsWith('tones/')),
    });
    useSettingsStore.getState().setGlobalVolume(session.master);
  }
  if (!session) useSoundStore.setState({ tones: [] });
  set({ current: session, message: '' });
  applying = false;
}

export async function stopRemote() {
  const { current, stopping } = useRemote.getState();
  if (!current || stopping) return;
  set({ stopping: true });
  try {
    const result = await speakerRequest<SharedSession>(
      '/sessions/' + current.id,
      { method: 'DELETE' },
    );
    if (useRemote.getState().current?.id === current.id) follow(null);
    set({
      message: result.warning || '',
      list: useRemote.getState().list.filter(s => s.id !== current.id),
    });
  } catch {
    set({ message: 'Could not confirm stop. Check the speaker.' });
  } finally {
    set({ stopping: false });
  }
}

async function flush() {
  const { current, stopping } = useRemote.getState();
  if (!current || !pending || writing || stopping) return;
  const mix = currentMix();
  if (!mix.layers.length) {
    pending = false;
    await stopRemote();
    return;
  }
  if (current.status === 'preparing') return;
  pending = false;
  writing = true;
  const token = generation;
  try {
    const result = await speakerRequest<SharedSession>(
      '/sessions/' + current.id,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...mix, revision: current.revision }),
      },
    );
    if (token === generation) set({ current: result, message: '' });
  } catch (error) {
    if (token === generation) {
      try {
        const latest = await speakerRequest<SharedSession>(
          '/sessions/' + current.id,
        );
        if (token === generation)
          follow(latest.status === 'playing' ? latest : null);
      } catch {}
      set({
        message: error instanceof Error ? error.message : 'Mix update failed.',
      });
    }
  } finally {
    writing = false;
    if (pending) queue();
  }
}

function queue() {
  const { current, stopping } = useRemote.getState();
  if (applying || !current || stopping) return;
  if (useSoundStore.getState().isPlaying) {
    useSoundStore.getState().pause();
    return;
  }
  const mix = currentMix();
  pending =
    writing ||
    mix.master !== current.master ||
    JSON.stringify(mix.layers) !== JSON.stringify(current.layers);
  clearTimeout(timer);
  if (pending) {
    const selectionChanged =
      mix.layers.length !== current.layers.length ||
      mix.layers.some((layer, i) => layer.path !== current.layers[i]?.path);
    timer = setTimeout(flush, selectionChanged ? 100 : 300);
  }
}

export function monitorSessions() {
  let disposed = false;
  let reading = false;
  async function sync() {
    if (reading || document.hidden || writing || useRemote.getState().stopping)
      return;
    reading = true;
    const token = generation;
    try {
      const { sessions } = await speakerRequest<{ sessions: SharedSession[] }>(
        '/sessions',
        { signal: AbortSignal.timeout(8000) },
      );
      if (
        disposed ||
        token !== generation ||
        writing ||
        useRemote.getState().stopping
      )
        return;
      const { current } = useRemote.getState();
      set({ list: sessions });
      if (useRemote.getState().message === 'Reconnecting to Moodist…')
        set({ message: '' });
      const next = sessions.find(s => s.id === current?.id);
      if (!next) {
        if (current || sessions.length) follow(sessions[0] ?? null);
        if (current?.status === 'preparing')
          set({ message: 'Speaker session ended. Check the connection.' });
      } else if (current && next.revision > current.revision) {
        follow(next);
        if (next.revision > current.revision + 1)
          set({ message: 'Loaded latest speaker mix.' });
      } else if (
        current?.status !== next.status ||
        current.mode !== next.mode
      ) {
        set({ current: next });
        if (pending) queue();
      }
    } catch {
      if (useRemote.getState().current)
        set({ message: 'Reconnecting to Moodist…' });
    } finally {
      reading = false;
    }
  }
  const onStart = (event: Event) =>
    follow((event as CustomEvent<SharedSession>).detail);
  window.addEventListener(speakerSessionEvent, onStart);
  document.addEventListener('visibilitychange', sync);
  const off = useSoundStore.subscribe(queue);
  const settings = useSettingsStore.subscribe((a, b) => {
    if (a.globalVolume !== b.globalVolume) queue();
  });
  const interval = setInterval(sync, 1500);
  void sync();
  return () => {
    disposed = true;
    clearInterval(interval);
    off();
    settings();
    window.removeEventListener(speakerSessionEvent, onStart);
    document.removeEventListener('visibilitychange', sync);
  };
}
