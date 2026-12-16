import { GiEarbuds, GiLotusFlower } from 'react-icons/gi/index';
import { MdHearing } from 'react-icons/md/index';
import { BiGift } from 'react-icons/bi/index';
import { sounds } from './sounds';
import type { Categories } from './types';

// Keep the playback catalogue unique. These categories only mirror its controls.
const byId = new Map(
  sounds.categories.flatMap(category =>
    category.sounds.map(sound => [sound.id, sound] as const),
  ),
);

function select(...ids: string[]) {
  return ids.map(id => {
    const sound = byId.get(id);
    if (!sound) throw new Error('Unknown collection sound ' + id);
    return sound;
  });
}

export const collections: Categories = [
  {
    id: 'asmr',
    title: 'ASMR',
    icon: <GiEarbuds />,
    sounds: select(
      'paper',
      'keyboard',
      'cat-purring',
      'droplets',
      'typewriter',
      'walk-on-leaves',
    ),
  },
  {
    id: 'holiday',
    title: 'Holiday',
    icon: <BiGift />,
    sounds: select(
      'campfire',
      'walk-in-snow',
      'church',
      'night-village',
      'wind-chimes',
      'fireworks',
    ),
  },
  {
    id: 'meditation',
    title: 'Meditation',
    icon: <GiLotusFlower />,
    sounds: select(
      'singing-bowl',
      'temple',
      'river',
      'waves',
      'wind-in-trees',
      'light-rain',
    ),
  },
  {
    id: 'tinnitus',
    title: 'Tinnitus',
    icon: <MdHearing />,
    sounds: select(
      'white-noise',
      'pink-noise',
      'brown-noise',
      'ceiling-fan',
      'heavy-rain',
      'waterfall',
    ),
  },
];

export const browseCategories = [...sounds.categories, ...collections];
export const collectionTitles = (id: string) =>
  collections
    .filter(category => category.sounds.some(sound => sound.id === id))
    .map(category => category.title);
