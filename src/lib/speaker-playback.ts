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

export const speakerSessionKey = 'moodist-current-speaker-session';
export const speakerSessionEvent = 'moodist-speaker-session-started';

export async function sendMix(
  speakers: string[],
  countdown: number,
  fade: number,
) {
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
  const session = await speakerRequest<SpeakerSession>('/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ speakers, countdown, fade, layers }),
  });
  try {
    localStorage.setItem(speakerSessionKey, session.id);
  } catch {
    // The active tab can still track the session without storage.
  }
  window.dispatchEvent(
    new CustomEvent(speakerSessionEvent, { detail: session }),
  );
  return session;
}
