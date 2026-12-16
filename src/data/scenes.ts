function scene(id: string, title: string, mobileX: number) {
  return { title, src: `/images/scene-${id}.webp`, mobileX: `${mobileX}%` };
}

export const scenes = {
  cabin: scene('cabin', 'Midnight Cabin', 86),
  kyoto: scene('kyoto', 'Kyoto Rain', 12),
  ocean: scene('ocean', 'Moonlit Ocean', 94),
  snow: scene('snow', 'Snowy Mountain', 84),
  meadow: scene('meadow', 'Flower Meadow', 12),
  hearth: scene('hearth', 'Inside the Cabin', 14),
  christmas: scene('christmas', 'Christmas Tree', 87),
  halloween: scene('halloween', 'Halloween', 15),
  bench: scene('bench', 'Park Bench', 81),
  woods: scene('woods', 'Deep in the Woods', 20),
  stream: scene('stream', 'River Stream', 76),
  beach: scene('beach', 'Tropical Beach', 6),
  jungle: scene('jungle', 'Tropical Forest', 82),
  volcano: scene('volcano', 'Volcano', 81),
  arctic: scene('arctic', 'Arctic', 3),
  temple: scene('temple', 'Japanese Temple', 98),
  original: { title: 'Original', src: '/images/hero-background.webp', mobileX: '56%' },
};
