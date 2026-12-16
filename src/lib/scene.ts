import { useSoundStore } from '@/stores/sound';

const scenes = {
  cabin: '/images/scene-cabin.webp',
  kyoto: '/images/scene-kyoto.webp',
  ocean: '/images/scene-ocean.webp',
  original: '/images/hero-background.webp',
};
const key = 'moodist-background';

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
        /^(light-rain|heavy-rain|rain-on-|thunder|droplets|temple)/.test(id),
    )
  )
    return 'kyoto';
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
    image.src = scenes[scene];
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
