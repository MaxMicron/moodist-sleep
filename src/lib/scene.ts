import { scenes } from '@/data/scenes';
import { useSoundStore } from '@/stores/sound';

const key = 'moodist-background';

const soundScenes = {
  temple: 'temple',
  'singing-bowl': 'temple',
  'walk-in-snow': 'snow',
  campfire: 'hearth',
  jungle: 'jungle',
  sailboat: 'beach',
  river: 'stream',
  waterfall: 'stream',
  'wind-in-trees': 'woods',
  woodpecker: 'woods',
  'walk-on-leaves': 'woods',
  birds: 'meadow',
  beehive: 'meadow',
  'night-village': 'bench',
  'howling-wind': 'arctic',
} as const satisfies Record<string, keyof typeof scenes>;

function automatic() {
  const { sounds } = useSoundStore.getState();
  if (
    ['waves', 'seagulls', 'whale', 'underwater'].some(
      id => sounds[id]?.isSelected,
    )
  )
    return 'ocean';
  if (
    Object.keys(sounds).some(
      id =>
        sounds[id].isSelected &&
        /^(light-rain|heavy-rain|rain-on-|thunder|droplets)/.test(id),
    )
  )
    return 'kyoto';
  for (const [id, scene] of Object.entries(soundScenes)) {
    if (sounds[id]?.isSelected) return scene;
  }
  return 'cabin';
}

export function bindScene() {
  const picker = document.querySelector<HTMLSelectElement>('#scene-picker');
  const image = document.querySelector<HTMLImageElement>('#scene-image');
  if (!picker || !image) return;
  try {
    const saved = localStorage.getItem(key);
    if (saved && (saved === 'auto' || Object.hasOwn(scenes, saved)))
      picker.value = saved;
  } catch {
    /* Use the default when storage is disabled. */
  }

  const update = () => {
    const scene =
      picker.value === 'auto'
        ? automatic()
        : (picker.value as keyof typeof scenes);
    if (image.dataset.scene === scene) return;
    image.dataset.scene = scene;
    image.style.setProperty('--scene-x', scenes[scene].mobileX);
    image.src = scenes[scene].src;
  };
  const change = () => {
    update();
    try {
      localStorage.setItem(key, picker.value);
    } catch {
      /* Session only. */
    }
  };
  picker.addEventListener('change', change);
  update();
  const unsubscribe = useSoundStore.subscribe(() => {
    if (picker.value === 'auto') update();
  });
  return () => {
    unsubscribe();
    picker.removeEventListener('change', change);
  };
}
