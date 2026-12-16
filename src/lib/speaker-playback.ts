import { sounds } from '@/data/sounds';
import { useSettingsStore } from '@/stores/settings';
import { useSoundStore } from '@/stores/sound';

export interface Speaker {
  id: string;
  name: string;
  via: 'cast' | 'sonos' | 'airplay' | 'home-assistant' | 'music-assistant';
  group: boolean;
  available: boolean;
}

export interface SpeakerSession {
  id: string;
  status: 'preparing' | 'playing' | 'finished' | 'failed';
  error?: string;
  warning?: string;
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

export function sendMix(speakers: string[], countdown: number, fade: number) {
  const mixer = useSoundStore.getState();
  const { globalVolume } = useSettingsStore.getState();
  const layers = sounds.categories.flatMap(category =>
    category.sounds.flatMap(sound => {
      const layer = mixer.sounds[sound.id];
      if (!layer?.isSelected) return [];
      return [
        {
          path: sound.src.slice(sound.src.indexOf('/sounds/') + 1),
          volume: layer.volume * globalVolume,
          swell: layer.isOscillating,
        },
      ];
    }),
  );
  return speakerRequest<SpeakerSession>('/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ speakers, countdown, fade, layers }),
  });
}
