import { useEffect, useId, useRef, useState } from 'react';

import { speakerRequest } from '@/lib/speaker-playback';

import styles from './speakers.module.css';

interface Volume {
  id: string;
  name: string;
  level: number;
}

export function SpeakerVolumes({ sessionId }: { sessionId: string }) {
  const [volumes, setVolumes] = useState<Volume[]>([]);
  const [error, setError] = useState('');
  const endpoint = `/sessions/${sessionId}/volumes`;

  useEffect(() => {
    const controller = new AbortController();
    speakerRequest<{ volumes: Volume[] }>(endpoint, {
      signal: controller.signal,
    })
      .then(result => setVolumes(result.volumes))
      .catch(() => {
        if (!controller.signal.aborted)
          setError('Speaker volume is unavailable.');
      });
    return () => controller.abort();
  }, [endpoint]);

  if (error) return <p role="alert">{error}</p>;
  if (!volumes.length) return null;
  return (
    <fieldset className={styles.volumes}>
      <legend>Speaker volume</legend>
      {volumes.map(volume => (
        <VolumeSlider key={volume.id} volume={volume} endpoint={endpoint} />
      ))}
    </fieldset>
  );
}

function VolumeSlider({
  volume,
  endpoint,
}: {
  volume: Volume;
  endpoint: string;
}) {
  const id = useId();
  const [level, setLevel] = useState(volume.level);
  const [error, setError] = useState('');
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requests = useRef(Promise.resolve());

  useEffect(
    () => () => {
      if (pending.current) clearTimeout(pending.current);
    },
    [],
  );

  function change(value: number) {
    setLevel(value);
    if (pending.current) clearTimeout(pending.current);
    pending.current = setTimeout(() => {
      pending.current = null;
      requests.current = requests.current.then(async () => {
        try {
          await speakerRequest(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ speaker: volume.id, level: value }),
          });
          setError('');
        } catch (error) {
          setError(
            error instanceof Error
              ? error.message
              : 'Could not set speaker volume.',
          );
        }
      });
    }, 150);
  }

  return (
    <div className={styles.volume}>
      <div className={styles.row}>
        <label htmlFor={id}>{volume.name} volume</label>
        <output htmlFor={id}>{level}%</output>
      </div>
      <input
        id={id}
        type="range"
        min="0"
        max="100"
        value={level}
        onChange={event => change(event.target.valueAsNumber)}
      />
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
