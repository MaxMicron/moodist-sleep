import { useEffect, useId, useState } from 'react';

import {
  Modal,
  ModalActions,
  ModalButton,
  ModalDescription,
  ModalHeader,
  ModalTitle,
} from '@/components/modal';
import { FADE_OUT } from '@/constants/events';
import { sounds } from '@/data/sounds';
import { dispatch } from '@/lib/event';
import { useSettingsStore } from '@/stores/settings';
import { useSleepTimerStore } from '@/stores/sleep-timer';
import { useSoundStore } from '@/stores/sound';
import { Timer } from './timer';

import styles from './sleep-timer.module.css';

interface SleepTimerModalProps {
  onClose: () => void;
  show: boolean;
}

interface Speaker {
  id: string;
  name: string;
}

interface Session {
  id: string;
  status: 'preparing' | 'playing' | 'finished' | 'failed';
  error?: string;
}

interface LocalTimer {
  deadline: number;
  fade: number;
  totalSeconds: number;
}

const api = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/sleep`;

class SleepRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(api + path, { cache: 'no-store', ...options });
  const result = await response.json();
  if (!response.ok)
    throw new SleepRequestError(
      result.error || 'Could not reach the sleep timer server',
      response.status,
    );
  return result as T;
}

export function SleepTimerModal({ onClose, show }: SleepTimerModalProps) {
  const outputId = useId();
  const setActive = useSleepTimerStore(state => state.set);
  const noSelected = useSoundStore(state => state.noSelected());
  const [hours, setHours] = useState('0');
  const [minutes, setMinutes] = useState('10');
  const [fade, setFade] = useState('60');
  const [speaker, setSpeaker] = useState('');
  const [speakers, setSpeakers] = useState<Speaker[]>([]);
  const [session, setSession] = useState<Session | null>(null);
  const [localTimer, setLocalTimer] = useState<LocalTimer | null>(null);
  const [fadingUntil, setFadingUntil] = useState<number | null>(null);
  const [timeLeft, setTimeLeft] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [connectionLost, setConnectionLost] = useState(false);

  const remoteActive =
    session?.status === 'preparing' || session?.status === 'playing';
  const running = Boolean(localTimer || fadingUntil || remoteActive);

  useEffect(() => setActive(running), [running, setActive]);

  useEffect(() => {
    if (!show) return;
    const controller = new AbortController();
    request<{ speakers: Speaker[] }>('/speakers', { signal: controller.signal })
      .then(result => setSpeakers(result.speakers))
      .catch(() => {
        if (!controller.signal.aborted) setSpeakers([]);
      });
    return () => controller.abort();
  }, [show]);

  useEffect(() => {
    if (!localTimer) return;
    let expired = false;
    const tick = () => {
      if (expired) return;
      const remaining = localTimer.deadline - Date.now();
      setTimeLeft(Math.max(0, Math.ceil(remaining / 1000)));
      if (remaining <= 0) {
        expired = true;
        clearInterval(interval);
        const duration = Math.max(0, remaining + localTimer.fade * 1000);
        if (duration) setFadingUntil(Date.now() + duration);
        setLocalTimer(null);
        dispatch(FADE_OUT, { duration });
      }
    };
    const interval = setInterval(tick, 250);
    document.addEventListener('visibilitychange', tick);
    tick();
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [localTimer]);

  useEffect(() => {
    if (!fadingUntil) return;
    const timer = setTimeout(
      () => setFadingUntil(null),
      Math.max(0, fadingUntil - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [fadingUntil]);

  useEffect(() => {
    const sessionId = session?.id;
    if (!sessionId || !remoteActive) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const updated = await request<Session>(`/sessions/${sessionId}`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setConnectionLost(false);
        setSession(updated);
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof SleepRequestError && error.status === 404) {
          setSession({ id: sessionId, status: 'failed', error: error.message });
          return;
        }
        setConnectionLost(true);
      }
      timer = setTimeout(poll, 2000);
    };
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [session?.id, remoteActive]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const countdown = Number(hours) * 3600 + Number(minutes) * 60;
    const fadeSeconds = Number(fade);
    if (countdown < 1) {
      setError('Set a timer of at least one minute.');
      return;
    }
    if (speaker && countdown > 28_800) {
      setError('Speaker timers can run for up to 8 hours.');
      return;
    }
    if (noSelected || running || pending) return;
    setError('');
    setSession(null);
    const mixer = useSoundStore.getState();

    if (!speaker) {
      mixer.play();
      setTimeLeft(countdown);
      setLocalTimer({
        deadline: Date.now() + countdown * 1000,
        fade: fadeSeconds,
        totalSeconds: countdown,
      });
      return;
    }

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
    setPending(true);
    try {
      const created = await request<Session>('/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ speaker, countdown, fade: fadeSeconds, layers }),
      });
      mixer.pause();
      setConnectionLost(false);
      setSession(created);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Could not start the speaker.',
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal show={show} onClose={onClose}>
      <ModalHeader>
        <div>
          <ModalTitle>Sleep Timer</ModalTitle>
          <ModalDescription>
            Play your mix for a set time, then fade to silence.
          </ModalDescription>
        </div>
      </ModalHeader>

      <form onSubmit={handleSubmit}>
        <div className={styles.controls}>
          {!running && (
            <>
              <div className={styles.inputs}>
                <Field
                  label="Hours"
                  max={speaker ? 8 : 59}
                  value={hours}
                  onChange={setHours}
                />
                <Field
                  label="Minutes"
                  max={59}
                  value={minutes}
                  onChange={setMinutes}
                />
                <Field
                  label="Fade (seconds)"
                  max={600}
                  value={fade}
                  onChange={setFade}
                />
              </div>
              {speakers.length > 0 && (
                <div className={styles.output}>
                  <label htmlFor={outputId}>Play on</label>
                  <select
                    id={outputId}
                    value={speaker}
                    onChange={event => setSpeaker(event.target.value)}
                  >
                    <option value="">This device</option>
                    {speakers.map(({ id, name }) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </>
          )}

          {localTimer && (
            <Timer
              reverse={localTimer.totalSeconds - timeLeft}
              timer={timeLeft}
            />
          )}
          {fadingUntil && <p role="status">Fading out…</p>}
          {connectionLost && remoteActive && (
            <p role="status">Reconnecting to the sleep timer server…</p>
          )}
          {!connectionLost && session?.status === 'preparing' && (
            <p role="status">Preparing your mix. You can close this page.</p>
          )}
          {!connectionLost && session?.status === 'playing' && (
            <p role="status">
              Sent to your speaker. The mix will fade and stop on its own.
            </p>
          )}
          {session?.status === 'finished' && (
            <p role="status">Speaker timer finished.</p>
          )}
          {(error || session?.error) && (
            <p role="alert">{error || session?.error}</p>
          )}

          <ModalActions>
            {localTimer && (
              <ModalButton type="button" onClick={() => setLocalTimer(null)}>
                Cancel timer
              </ModalButton>
            )}
            {!running && (
              <ModalButton
                disabled={noSelected || pending}
                variant="primary"
                type="submit"
              >
                {pending ? 'Sending…' : speaker ? 'Play on speaker' : 'Start'}
              </ModalButton>
            )}
          </ModalActions>
        </div>
      </form>
    </Modal>
  );
}

interface FieldProps {
  label: string;
  max: number;
  onChange: (value: string) => void;
  value: string;
}

function Field({ label, max, onChange, value }: FieldProps) {
  const id = useId();
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <input
        className={styles.input}
        id={id}
        max={max}
        min={0}
        required
        type="number"
        value={value}
        onChange={event => onChange(event.target.value)}
      />
    </div>
  );
}
