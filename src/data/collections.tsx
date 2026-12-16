import { GiEarbuds, GiLotusFlower } from 'react-icons/gi/index';
import { MdHearing } from 'react-icons/md/index';
import { BiGift } from 'react-icons/bi/index';
import type { Categories, Sounds } from './types';

// Claim a sound once, then keep unclaimed sounds in their source category.
export function categorize(
  sources: Categories,
  recordings: Sounds,
): Categories {
  const bank = [...sources.flatMap(category => category.sounds), ...recordings];
  const remaining = new Map(bank.map(sound => [sound.id, sound]));
  if (remaining.size !== bank.length) throw new Error('Duplicate sound ID');
  function take(...ids: string[]) {
    return ids.map(id => {
      const sound = remaining.get(id);
      if (!sound) throw new Error('Missing or already assigned sound: ' + id);
      remaining.delete(id);
      return sound;
    });
  }
  const themed: Categories = [
    {
      id: 'asmr',
      title: 'ASMR',
      icon: <GiEarbuds />,
      sounds: take(
        'paper',
        'keyboard',
        'typewriter',
        'clock',
        'boiling-water',
        'bubbles',
        'droplets',
        'walk-on-leaves',
        'walk-on-gravel',
      ),
    },
    {
      id: 'holiday',
      title: 'Holiday',
      icon: <BiGift />,
      sounds: take(
        'campfire',
        'walk-in-snow',
        'church',
        'night-village',
        'fireworks',
      ),
    },
    {
      id: 'meditation',
      title: 'Meditation',
      icon: <GiLotusFlower />,
      sounds: take('singing-bowl', 'temple', 'wind-chimes', 'wind-in-trees'),
    },
    {
      id: 'tinnitus',
      title: 'Tinnitus',
      icon: <MdHearing />,
      sounds: take(
        'white-noise',
        'pink-noise',
        'brown-noise',
        'ceiling-fan',
        'waterfall',
      ),
    },
  ];
  const additions: Record<string, Sounds> = {
    transport: take('windshield-wipers'),
    noise: take(
      'dryer',
      'washing-machine',
      'slide-projector',
      'tuning-radio',
      'morse-code',
      'vinyl-effect',
    ),
  };
  const categories = sources.map(category => ({
    ...category,
    sounds: [
      ...category.sounds.filter(sound => remaining.delete(sound.id)),
      ...(additions[category.id] ?? []),
    ],
  }));
  if (remaining.size)
    throw new Error('Unassigned sounds: ' + [...remaining.keys()].join(', '));
  return [...categories, ...themed];
}
