import type { Rarity } from '../../shared/protocol.ts';

export interface PlushieDefinition {
  id: string;
  name: string;
  rarity: Rarity;
  points: number;
  spawnWeight: number;
  gripDifficulty: number; // 0.0 (easiest) to 0.35 (harder)
  sprite: {
    x: number;
    y: number;
    w: number;
    h: number;
  };
}

export const RARITY_CONFIG: Record<
  Rarity,
  { color: string; bg: string; label: string; weightMultiplier: number }
> = {
  Common: { color: '#94a3b8', bg: '#1e293b', label: 'COMMON', weightMultiplier: 1.0 },
  Uncommon: { color: '#4ade80', bg: '#052e16', label: 'UNCOMMON', weightMultiplier: 0.7 },
  Rare: { color: '#38bdf8', bg: '#082f49', label: 'RARE', weightMultiplier: 0.45 },
  Epic: { color: '#c084fc', bg: '#3b0764', label: 'EPIC', weightMultiplier: 0.25 },
  Legendary: { color: '#fbbf24', bg: '#451a03', label: 'LEGENDARY', weightMultiplier: 0.12 },
};

// Exact bounding boxes from /assets/thu.png (512x512, 4x4 grid)
export const PLUSHIE_CATALOG: PlushieDefinition[] = [
  {
    id: 'bear',
    name: 'Cocoa Bear',
    rarity: 'Common',
    points: 100,
    spawnWeight: 14,
    gripDifficulty: 0.08,
    sprite: { x: 22, y: 11, w: 90, h: 114 },
  },
  {
    id: 'bunny',
    name: 'Strawberry Bunny',
    rarity: 'Uncommon',
    points: 180,
    spawnWeight: 11,
    gripDifficulty: 0.12,
    sprite: { x: 136, y: 11, w: 114, h: 114 },
  },
  {
    id: 'cat',
    name: 'Mochi Kitty',
    rarity: 'Uncommon',
    points: 200,
    spawnWeight: 10,
    gripDifficulty: 0.12,
    sprite: { x: 273, y: 14, w: 100, h: 111 },
  },
  {
    id: 'puppy',
    name: 'Biscuit Pup',
    rarity: 'Common',
    points: 120,
    spawnWeight: 14,
    gripDifficulty: 0.08,
    sprite: { x: 393, y: 16, w: 110, h: 108 },
  },
  {
    id: 'chick',
    name: 'Sunny Chick',
    rarity: 'Common',
    points: 100,
    spawnWeight: 14,
    gripDifficulty: 0.08,
    sprite: { x: 22, y: 136, w: 90, h: 115 },
  },
  {
    id: 'penguin',
    name: 'Pebble Penguin',
    rarity: 'Uncommon',
    points: 180,
    spawnWeight: 10,
    gripDifficulty: 0.12,
    sprite: { x: 143, y: 140, w: 97, h: 111 },
  },
  {
    id: 'panda',
    name: 'Bamboo Panda',
    rarity: 'Rare',
    points: 350,
    spawnWeight: 7,
    gripDifficulty: 0.16,
    sprite: { x: 275, y: 139, w: 95, h: 113 },
  },
  {
    id: 'frog',
    name: 'Matcha Frog',
    rarity: 'Common',
    points: 110,
    spawnWeight: 13,
    gripDifficulty: 0.08,
    sprite: { x: 405, y: 142, w: 85, h: 110 },
  },
  {
    id: 'elephant',
    name: 'Bluebell Elephant',
    rarity: 'Rare',
    points: 320,
    spawnWeight: 7,
    gripDifficulty: 0.18,
    sprite: { x: 7, y: 268, w: 122, h: 110 },
  },
  {
    id: 'fox',
    name: 'Amber Fox',
    rarity: 'Rare',
    points: 360,
    spawnWeight: 6,
    gripDifficulty: 0.16,
    sprite: { x: 147, y: 264, w: 104, h: 114 },
  },
  {
    id: 'pig',
    name: 'Peach Piggy',
    rarity: 'Uncommon',
    points: 170,
    spawnWeight: 10,
    gripDifficulty: 0.12,
    sprite: { x: 277, y: 268, w: 93, h: 110 },
  },
  {
    id: 'dino',
    name: 'Sprout Dino',
    rarity: 'Epic',
    points: 550,
    spawnWeight: 4,
    gripDifficulty: 0.22,
    sprite: { x: 394, y: 261, w: 107, h: 117 },
  },
  {
    id: 'sheep',
    name: 'Cloud Sheep',
    rarity: 'Epic',
    points: 520,
    spawnWeight: 4,
    gripDifficulty: 0.2,
    sprite: { x: 9, y: 390, w: 114, h: 110 },
  },
  {
    id: 'koala',
    name: 'Puff Koala',
    rarity: 'Rare',
    points: 340,
    spawnWeight: 6,
    gripDifficulty: 0.16,
    sprite: { x: 135, y: 392, w: 115, h: 108 },
  },
  {
    id: 'monkey',
    name: 'Banana Monkey',
    rarity: 'Uncommon',
    points: 190,
    spawnWeight: 9,
    gripDifficulty: 0.12,
    sprite: { x: 265, y: 387, w: 116, h: 114 },
  },
  {
    id: 'polar',
    name: 'Snowy Polar Bear',
    rarity: 'Legendary',
    points: 1000,
    spawnWeight: 2,
    gripDifficulty: 0.26,
    sprite: { x: 404, y: 392, w: 87, h: 110 },
  },
];

export function getPlushieById(id: string): PlushieDefinition | undefined {
  return PLUSHIE_CATALOG.find((p) => p.id === id);
}

export function pickWeightedPlushie(): PlushieDefinition {
  const total = PLUSHIE_CATALOG.reduce((sum, p) => sum + p.spawnWeight, 0);
  let r = Math.random() * total;
  for (const plushie of PLUSHIE_CATALOG) {
    r -= plushie.spawnWeight;
    if (r <= 0) return plushie;
  }
  return PLUSHIE_CATALOG[0];
}
