const STORAGE_KEY = 'plushie_grab_save_v1';

export interface SaveData {
  coins: number;
  score: number;
  collection: Record<string, number>;
}

const DEFAULT_SAVE: SaveData = {
  coins: 12,
  score: 0,
  collection: {},
};

export class CollectionManager {
  private data: SaveData;

  constructor() {
    this.data = this.load();
  }

  private load(): SaveData {
    if (typeof window === 'undefined') return { ...DEFAULT_SAVE, collection: {} };
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_SAVE, collection: {} };
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      return {
        coins: typeof parsed.coins === 'number' ? Math.max(0, parsed.coins) : DEFAULT_SAVE.coins,
        score: typeof parsed.score === 'number' ? Math.max(0, parsed.score) : 0,
        collection:
          parsed.collection && typeof parsed.collection === 'object'
            ? { ...parsed.collection }
            : {},
      };
    } catch {
      return { ...DEFAULT_SAVE, collection: {} };
    }
  }

  private save(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore storage quota errors
    }
  }

  getCoins(): number {
    return this.data.coins;
  }

  getScore(): number {
    return this.data.score;
  }

  getCollection(): Record<string, number> {
    return { ...this.data.collection };
  }

  getTotalCollectedCount(): number {
    return Object.values(this.data.collection).reduce((sum, n) => sum + n, 0);
  }

  spendCoins(amount: number): boolean {
    if (this.data.coins < amount) return false;
    this.data.coins -= amount;
    this.save();
    return true;
  }

  addCoins(amount: number): number {
    this.data.coins += Math.max(0, amount);
    this.save();
    return this.data.coins;
  }

  recordCatch(plushieId: string, points: number): void {
    this.data.score += points;
    this.data.collection[plushieId] = (this.data.collection[plushieId] || 0) + 1;
    this.save();
  }

  resetSave(): void {
    this.data = { ...DEFAULT_SAVE, collection: {} };
    this.save();
  }
}
