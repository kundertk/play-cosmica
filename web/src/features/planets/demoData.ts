export const INDUSTRIES = {
  alloy: { name: 'Alloy Factory', color: '#e8ad72', job: 'Alloy production' },
  mine: { name: 'Crystal Mine', color: '#6ee2e4', job: 'Energy Crystal production' },
  synthetic: { name: 'Synthetic System', color: '#b1b9ff', job: 'Intelligent Array production' },
  radar: { name: 'Radar Station', color: '#b4e2a4', job: 'Scans adjacent systems' },
  yard: { name: 'Shipyard', color: '#a1d7ff', job: 'Starship construction capacity' },
  gate: { name: 'Warp Gate', color: '#e6b9fc', job: 'Ship and trade route capacity' },
} as const;

export type Industry = keyof typeof INDUSTRIES;
export const industryIds = Object.keys(INDUSTRIES) as Industry[];

export type Counts = Partial<Record<Industry, number>>;

interface Planet {
  id: string;
  name: string;
  biome: string;
  seed: number;
  sky: string;
  haze: string;
  ground: string;
  shore: string;
  water: string;
  map: readonly [number, number];
  built: Counts;
  queued: Counts;
}

export const PLANETS: readonly Planet[] = [
  {
    id: 'nereid', name: 'Nereid', biome: 'Temperate coast', seed: 12,
    sky: '#16354e', haze: '#b1cec5', ground: '#52745b', shore: '#ab9d75', water: '#29627b',
    map: [21, 66], built: {}, queued: {},
  },
  {
    id: 'vesper', name: 'Vesper', biome: 'Copper basin', seed: 31,
    sky: '#382944', haze: '#e7b796', ground: '#977050', shore: '#c5916e', water: '#8d5e69',
    map: [50, 34], built: { alloy: 2, mine: 1 }, queued: { mine: 3 },
  },
  {
    id: 'halcyon', name: 'Halcyon', biome: 'Glacial highlands', seed: 65,
    sky: '#1d345c', haze: '#b4cbeb', ground: '#697f9c', shore: '#a8b7bb', water: '#426681',
    map: [79, 60], built: { synthetic: 4, radar: 2, yard: 2, gate: 1 }, queued: {},
  },
];

export const CONNECTIONS = [[0, 1], [1, 2]] as const;

export const TRADE_ROUTES = [
  { id: 'alloys', from: 1, to: 2, cargo: 'Alloys', amount: 120, schedule: 'Every turn' },
  { id: 'arrays', from: 2, to: 1, cargo: 'Intelligent Arrays', amount: 35, schedule: 'One time' },
] as const;

export const FLEET = { planet: 2, ships: 3 } as const;

export const SITES: Record<Industry, readonly [number, number, number]> = {
  alloy: [-5, 0, -13],
  mine: [6, 0, -10],
  synthetic: [3, 0, -25],
  radar: [11, 0, -21],
  yard: [-8, 12, -29],
  gate: [9, 13, -30],
};
