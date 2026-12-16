import { PlayButton } from './play';
import { UnselectButton } from './unselect';
import { SaveButton } from './save';
import { SpeakerButton } from './speakers/speakers';

import styles from './buttons.module.css';

export function Buttons() {
  return (
    <div className={styles.buttons}>
      <PlayButton />
      <SpeakerButton />
      <SaveButton />
      <UnselectButton />
    </div>
  );
}
