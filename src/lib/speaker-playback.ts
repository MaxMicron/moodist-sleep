import { sounds } from '@/data/sounds';
import { useSettingsStore } from '@/stores/settings';
import { useSoundStore } from '@/stores/sound';

export interface Speaker {
  id: string;
  name: string;
  via: 'cast' | 'sonos' | 'airplay';
  group: boolean;
  available: boolean;
}

export interface SpeakerSession {
  id: string;
  status: 'preparing' | 'playing' | 'finished' | 'failed';
  error?: string;
  warning?: string;
  mode?: 'live' | 'file';
}

export class SpeakerRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const api = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/sleep`;

export async function speakerRequest<T>(
  path: string,
  options?: RequestInit,
): Promise<T> {
  const response = await fetch(api + path, { cache: 'no-store', ...options });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw new SpeakerRequestError(
      result?.error || 'The speaker service is unavailable.',
      response.status,
    );
  }
  return result as T;
}

export const speakerSessionEvent = 'moodist-speaker-session-started';

export async function sendMix(
  speakers: string[],
  countdown: number,
  fade: number,
  routes: Record<string, string> = {},
) {
  const { layers, master } = currentMix();
  const session = await speakerRequest<SpeakerSession>('/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ routes, speakers, countdown, fade, layers, master }),
  });
  window.dispatchEvent(
    new CustomEvent(speakerSessionEvent, { detail: session }),
  );
  return session;
}

export function currentMix() {
  const mixer = useSoundStore.getState();
  const { globalVolume } = useSettingsStore.getState();
  const layers: typeof mixer.tones = sounds.categories.flatMap(category =>
    category.sounds.flatMap(sound => {
      const layer = mixer.sounds[sound.id];
      if (!layer?.isSelected) return [];
      return [
        {
          path: sound.src.slice(sound.src.indexOf('/sounds/') + 1),
          volume: layer.volume,
          swell: layer.isOscillating,
          ...(layer.pan ? { pan: layer.pan } : {}),
          ...(layer.motion && layer.motion !== 'manual'
            ? { motion: layer.motion }
            : {}),
        },
      ];
    }),
  );
  for (const [id, layer] of Object.entries(mixer.sounds)) {
    if (/^custom-[a-f0-9]{64}$/.test(id) && layer.isSelected)
      layers.push({
        path: 'sounds/custom/' + id.slice(7) + '.mp3',
        volume: layer.volume,
        swell: layer.isOscillating,
        ...(layer.pan ? { pan: layer.pan } : {}),
        ...(layer.motion && layer.motion !== 'manual'
          ? { motion: layer.motion }
          : {}),
      });
  }
  layers.push(...mixer.tones);
  return { layers, master: globalVolume };
}
export type SharedSession = SpeakerSession &
  ReturnType<typeof currentMix> & {
    revision: number;
    names: string[];
    routes: Record<string, string>;
    speakers: string[];
    countdown: number;
    fade: number;
  };
