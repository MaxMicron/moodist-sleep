import { useCallback, useEffect } from 'react';
import { BiPause, BiPlay } from 'react-icons/bi/index';
import { useHotkeys } from 'react-hotkeys-hook';

import { useSoundStore } from '@/stores/sound';
import { useSnackbar } from '@/contexts/snackbar';
import { cn } from '@/helpers/styles';

import { useRemote, stopRemote } from '@/lib/shared-session';
import styles from './play.module.css';

export function PlayButton() {
  const { current, stopping } = useRemote();
  const isPlaying = useSoundStore(state => state.isPlaying);
  const pause = useSoundStore(state => state.pause);
  const toggle = useSoundStore(state => state.togglePlay);
  const noSelected = useSoundStore(state => state.noSelected());
  const locked = useSoundStore(state => state.locked);

  const showSnackbar = useSnackbar();

  const handleToggle = useCallback(() => {
    if (locked) return;
    if (current) {
      void stopRemote();
      return;
    }

    if (noSelected) return showSnackbar('Please first select a sound to play.');

    toggle();
  }, [showSnackbar, toggle, noSelected, locked, current]);

  useEffect(() => {
    if (isPlaying && noSelected) pause();
  }, [isPlaying, pause, noSelected]);

  useHotkeys(
    'shift+space',
    event => {
      event.preventDefault();
      handleToggle();
    },
    {},
    [handleToggle],
  );

  return (
    <button
      aria-disabled={noSelected}
      className={cn(styles.playButton, noSelected && styles.disabled)}
      onClick={handleToggle}
    >
      {current ? (
        stopping ? (
          'Stopping…'
        ) : (
          'Stop'
        )
      ) : isPlaying ? (
        <>
          <span aria-hidden="true">
            <BiPause />
          </span>{' '}
          Pause
        </>
      ) : (
        <>
          <span aria-hidden="true">
            <BiPlay />
          </span>{' '}
          Play
        </>
      )}
    </button>
  );
}
