import { useEffect, useId, useState } from 'react';

import {
  Modal,
  ModalActions,
  ModalButton,
  ModalDescription,
  ModalHeader,
  ModalTitle,
} from '@/components/modal';
import {
  sendMix,
  speakerRequest,
  speakerSessionEvent,
  speakerSessionKey,
  SpeakerRequestError,
} from '@/lib/speaker-playback';
import type { Speaker, SpeakerSession } from '@/lib/speaker-playback';
import { useSoundStore } from '@/stores/sound';

import styles from './speakers.module.css';
import { SpeakerVolumes } from './volume';

interface Group {
  name: string;
  speakers: string[];
}

const storageKey = 'moodist-speaker-groups';

const labels: Record<Speaker['via'], string> = {
  cast: 'Google Cast',
  sonos: 'Sonos',
  airplay: 'AirPlay',
};

export function SpeakerButton() {
  const [open, setOpen] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(false);
  const [speakers, setSpeakers] = useState<Speaker[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [groupName, setGroupName] = useState('');
  const [minutes, setMinutes] = useState('30');
  const [fade, setFade] = useState('60');
  const [sending, setSending] = useState(false);
  const [session, setSession] = useState<SpeakerSession | null>(null);
  const [error, setError] = useState('');
  const [discoverError, setDiscoverError] = useState('');
  const noSelected = useSoundStore(state => state.noSelected());
  const groupId = useId();
  const minutesId = useId();
  const fadeId = useId();

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) || '[]');
      if (Array.isArray(stored)) {
        setGroups(
          stored.filter(
            group =>
              typeof group?.name === 'string' &&
              Array.isArray(group.speakers) &&
              group.speakers.every((id: unknown) => typeof id === 'string'),
          ),
        );
      }
    } catch {
      // The picker works with an empty list if storage is unavailable.
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setDiscoverError('');
    speakerRequest<{ speakers: Speaker[] }>('/speakers', {
      signal: controller.signal,
    })
      .then(({ speakers: found }) =>
        setSpeakers(found.sort((a, b) => a.name.localeCompare(b.name))),
      )
      .catch(() => {
        if (!controller.signal.aborted)
          setDiscoverError('Could not reach the speaker discovery service.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, refresh]);

  useEffect(() => {
    const onSession = (event: Event) =>
      setSession((event as CustomEvent<SpeakerSession>).detail);
    window.addEventListener(speakerSessionEvent, onSession);
    const controller = new AbortController();
    if (open && !session) {
      try {
        const id = localStorage.getItem(speakerSessionKey);
        if (id && /^[a-f0-9-]{36}$/.test(id)) {
          speakerRequest<SpeakerSession>(`/sessions/${id}`, {
            signal: controller.signal,
          })
            .then(restored => {
              if (!controller.signal.aborted)
                setSession(current => current ?? restored);
            })
            .catch(() => {});
        }
      } catch {
        // Playback remains available when the browser blocks storage.
      }
    }
    return () => {
      controller.abort();
      window.removeEventListener(speakerSessionEvent, onSession);
    };
  }, [open, session]);

  useEffect(() => {
    if (
      session?.status !== 'preparing' &&
      !(open && session?.status === 'playing')
    )
      return;
    const controller = new AbortController();
    const timer = setTimeout(
      async () => {
        try {
          const updated = await speakerRequest<SpeakerSession>(
            `/sessions/${session.id}`,
            {
              signal: controller.signal,
            },
          );
          if (!controller.signal.aborted) setSession(updated);
        } catch (error) {
          if (controller.signal.aborted) return;
          if (error instanceof SpeakerRequestError && error.status === 404) {
            setSession({ ...session, status: 'failed', error: error.message });
          } else {
            setSession({ ...session });
          }
        }
      },
      session.status === 'preparing' ? 900 : 5000,
    );
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [session, open]);

  function updateGroupList(updated: Group[]) {
    setGroups(updated);
    try {
      localStorage.setItem(storageKey, JSON.stringify(updated));
    } catch {
      setError('This browser could not save the speaker group.');
    }
  }

  function saveGroup() {
    const name = groupName.trim();
    if (!name || selected.length < 2) return;
    setError('');
    updateGroupList([
      ...groups.filter(group => group.name !== name),
      { name, speakers: selected },
    ]);
    setGroupName('');
  }

  const available = new Set(
    speakers.filter(speaker => speaker.available).map(speaker => speaker.id),
  );
  const offline = selected.filter(id => !available.has(id)).length;
  const busy = sending || session?.status === 'preparing';
  const volumeTargets = selected.filter(id =>
    speakers.some(
      speaker =>
        speaker.id === id && speaker.available && speaker.via !== 'airplay',
    ),
  );
  const volumeQuery = new URLSearchParams(
    volumeTargets.map(id => ['speaker', id]),
  ).toString();
  const volumeEndpoint =
    session?.status === 'playing'
      ? `/sessions/${session.id}/volumes`
      : volumeQuery
        ? `/speakers/volumes?${volumeQuery}`
        : null;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || noSelected || !selected.length || offline) return;
    setSending(true);
    setError('');
    try {
      const started = await sendMix(
        selected,
        Number(minutes) * 60,
        Number(fade),
      );
      useSoundStore.getState().pause();
      setSession(started);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Could not send this mix.',
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className={styles.trigger}
        onClick={() => setOpen(true)}
      >
        {session?.status === 'playing' ? 'Speaker volume' : 'Send to speaker'}
      </button>
      <Modal show={open} onClose={() => setOpen(false)}>
        <ModalHeader>
          <div>
            <ModalTitle>Send to speaker</ModalTitle>
            <ModalDescription>
              Select one or more speakers on your network.
            </ModalDescription>
          </div>
        </ModalHeader>
        {open && volumeEndpoint && (
          <SpeakerVolumes key={volumeEndpoint} endpoint={volumeEndpoint} />
        )}
        <form className={styles.form} onSubmit={submit}>
          <div className={styles.row}>
            <strong>Available speakers</strong>
            <button
              type="button"
              onClick={() => setRefresh(value => value + 1)}
              disabled={loading}
            >
              Refresh
            </button>
          </div>
          {loading && <p role="status">Looking for speakers…</p>}
          {discoverError && <p role="alert">{discoverError}</p>}
          {!loading && !discoverError && !speakers.length && (
            <p>No speakers found on this network.</p>
          )}
          {speakers.length > 0 && (
            <div
              className={styles.list}
              role="group"
              aria-label="Available speakers"
            >
              {speakers.map(speaker => (
                <label key={speaker.id} className={styles.speaker}>
                  <input
                    type="checkbox"
                    checked={selected.includes(speaker.id)}
                    disabled={!speaker.available}
                    onChange={event => {
                      const checked = event.target.checked;
                      setSelected(current =>
                        checked
                          ? [...current, speaker.id].slice(0, 12)
                          : current.filter(id => id !== speaker.id),
                      );
                    }}
                  />
                  <span>
                    {speaker.name}
                    <small>
                      {labels[speaker.via]}
                      {speaker.group ? ' group' : ''}
                    </small>
                  </span>
                </label>
              ))}
            </div>
          )}
          {groups.length > 0 && (
            <div
              role="group"
              aria-label="Saved groups"
              className={styles.groups}
            >
              {groups.map(group => (
                <div key={group.name} className={styles.row}>
                  <button
                    type="button"
                    onClick={() => setSelected(group.speakers)}
                  >
                    {group.name}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateGroupList(groups.filter(other => other !== group))
                    }
                  >
                    Remove<span className={styles.srOnly}> {group.name}</span>
                  </button>
                </div>
              ))}
            </div>
          )}
          {selected.length > 1 && (
            <div className={styles.groupEditor}>
              <label htmlFor={groupId}>Group name</label>
              <div className={styles.row}>
                <input
                  id={groupId}
                  value={groupName}
                  maxLength={40}
                  onChange={event => setGroupName(event.target.value)}
                />
                <button
                  type="button"
                  onClick={saveGroup}
                  disabled={!groupName.trim()}
                >
                  Save group
                </button>
              </div>
            </div>
          )}
          <div className={styles.timing}>
            <label htmlFor={minutesId}>
              Play for (minutes)
              <input
                id={minutesId}
                type="number"
                min="1"
                max="480"
                required
                value={minutes}
                onChange={event => setMinutes(event.target.value)}
              />
            </label>
            <label htmlFor={fadeId}>
              Fade (seconds)
              <input
                id={fadeId}
                type="number"
                min="0"
                max="600"
                required
                value={fade}
                onChange={event => setFade(event.target.value)}
              />
            </label>
          </div>
          {offline > 0 && (
            <div className={styles.row}>
              <p role="status">Some selected speakers are unavailable.</p>
              <button
                type="button"
                onClick={() =>
                  setSelected(selected.filter(id => available.has(id)))
                }
              >
                Clear unavailable
              </button>
            </div>
          )}
          {noSelected && <p>Select at least one ambient sound to send.</p>}
          {session?.status === 'preparing' && (
            <p role="status">
              {session.mode === 'file'
                ? 'Preparing a compatible audio file…'
                : 'Connecting to your speakers…'}{' '}
              You can close this popup.
            </p>
          )}
          {session?.status === 'playing' && (
            <p role="status">
              {session.mode === 'live' ? 'Streaming live.' : 'Mix sent.'}{' '}
              {session.warning}
            </p>
          )}
          {(error || session?.error) && (
            <p role="alert">{error || session?.error}</p>
          )}
          <ModalActions>
            <ModalButton
              type="submit"
              variant="primary"
              disabled={busy || noSelected || !selected.length || offline > 0}
            >
              {busy ? 'Preparing…' : 'Send mix'}
            </ModalButton>
          </ModalActions>
        </form>
      </Modal>
    </>
  );
}
