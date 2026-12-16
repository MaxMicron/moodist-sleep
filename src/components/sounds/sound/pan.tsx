import { useRef } from 'react';
import { useSoundStore, type PanSettings } from '@/stores/sound';
import styles from './sound.module.css';

export function Pan({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
}) {
  const { pan = 0, motion = 'manual' } = useSoundStore(s => s.sounds[id]);
  const start = useRef({ x: 0, y: 0, pan: 0 });
  function change(patch: PanSettings) {
    useSoundStore.setState(state =>
      state.locked
        ? {}
        : {
            sounds: {
              ...state.sounds,
              [id]: { ...state.sounds[id], ...patch },
            },
          },
    );
  }
  function turn(value: number) {
    change({
      pan: Math.max(-100, Math.min(100, Math.round(value))),
      motion: 'manual',
    });
  }
  const right = Math.round((100 + pan) / 2);
  const value =
    motion === 'manual'
      ? 100 - right + '% L · ' + right + '% R'
      : motion === 'shift'
        ? '60 s sweep'
        : 'Random';
  return (
    <div
      className={styles.mixer}
      onClick={e => e.stopPropagation()}
      onKeyDown={e => e.stopPropagation()}
    >
      <div className={styles.balance}>
        <div
          className={styles.dial}
          role="slider"
          tabIndex={0}
          aria-label={label + ' pan'}
          aria-valuemin={-100}
          aria-valuemax={100}
          aria-valuenow={pan}
          aria-valuetext={value}
          title="Drag up or right to pan right. Double-click to centre."
          onPointerDown={e => {
            e.currentTarget.setPointerCapture(e.pointerId);
            start.current = { x: e.clientX, y: e.clientY, pan };
          }}
          onPointerMove={e => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const s = start.current;
            turn(s.pan + e.clientX - s.x + s.y - e.clientY);
          }}
          onDoubleClick={() => turn(0)}
          onKeyDown={e => {
            const values: Record<string, number> = {
              ArrowLeft: pan - 2,
              ArrowDown: pan - 2,
              ArrowRight: pan + 2,
              ArrowUp: pan + 2,
              Home: -100,
              End: 100,
              Enter: 0,
            };
            if (e.key in values) {
              e.preventDefault();
              turn(values[e.key]);
            }
          }}
        >
          <span style={{ transform: 'rotate(' + pan * 1.35 + 'deg)' }} />
        </div>
        <small>{value}</small>
        <div className={styles.positions}>
          {[-100, 0, 100].map((n, i) => (
            <button
              key={n}
              type="button"
              aria-label={label + ' ' + ['left', 'both', 'right'][i]}
              aria-pressed={motion === 'manual' && pan === n}
              onClick={() => turn(n)}
            >
              {['L', 'Both', 'R'][i]}
            </button>
          ))}
        </div>
      </div>
      <div className={styles.modes}>
        {(['random', 'shift'] as const).map(m => (
          <button
            key={m}
            type="button"
            aria-pressed={motion === m}
            onClick={() => change({ motion: motion === m ? 'manual' : m })}
          >
            {m === 'shift' ? 'Shift' : 'Random'}
          </button>
        ))}
        {children}
      </div>
    </div>
  );
}
