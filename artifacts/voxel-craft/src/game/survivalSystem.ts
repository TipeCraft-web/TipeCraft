import { BlockType } from './blocks';

export type Difficulty = 'peaceful' | 'easy' | 'normal' | 'hard';

export interface SurvivalStats {
  health: number;
  hunger: number;
  saturation: number;
  // Optional gemacht, damit bestehende Objekte im restlichen Projekt nicht kaputtgehen:
  exhaustion?: number;
  foodTimer?: number;
}

export const MAX_HEALTH = 20;
export const MAX_HUNGER = 20;
export const EXHAUSTION_THRESHOLD = 4.0;

export const FOOD_VALUES: Partial<Record<BlockType, { hunger: number; saturation: number }>> = {
  [BlockType.RAW_BEEF]: { hunger: 3, saturation: 1.8 },
  [BlockType.COOKED_BEEF]: { hunger: 8, saturation: 12.8 },
  [BlockType.RAW_PORKCHOP]: { hunger: 3, saturation: 1.8 },
  [BlockType.COOKED_PORKCHOP]: { hunger: 8, saturation: 12.8 },
  [BlockType.RAW_MUTTON]: { hunger: 2, saturation: 1.2 },
  [BlockType.COOKED_MUTTON]: { hunger: 6, saturation: 9.6 },
  [BlockType.APPLE]: { hunger: 4, saturation: 2.4 },
  [BlockType.BREAD]: { hunger: 5, saturation: 6 },
  [BlockType.CARROT]: { hunger: 3, saturation: 3.6 },
  [BlockType.BAKED_POTATO]: { hunger: 5, saturation: 6 },
  [BlockType.ROTTEN_FLESH]: { hunger: 4, saturation: 0.8 },
};

export const EXHAUSTION_COSTS = {
  SWIM_PER_METER: 0.01,
  BREAK_BLOCK: 0.005,
  SPRINT_PER_METER: 0.1,
  JUMP: 0.05,
  SPRINT_JUMP: 0.2,
  ATTACK: 0.1,
  TAKE_DAMAGE: 0.1,
  REGENERATE_HEALTH: 6.0,
} as const;

export function isFood(type: BlockType): boolean {
  return FOOD_VALUES[type] !== undefined;
}

export function eatFood(stats: SurvivalStats, type: BlockType): SurvivalStats | null {
  const food = FOOD_VALUES[type];
  if (!food || stats.hunger >= MAX_HUNGER) return null;

  const hunger = Math.min(MAX_HUNGER, stats.hunger + food.hunger);
  return {
    ...stats,
    hunger,
    saturation: Math.min(hunger, stats.saturation + food.saturation),
  };
}

export function addExhaustion(stats: SurvivalStats, amount: number): SurvivalStats {
  let exhaustion = (stats.exhaustion ?? 0) + Math.max(0, amount);
  let saturation = stats.saturation;
  let hunger = stats.hunger;

  while (exhaustion >= EXHAUSTION_THRESHOLD) {
    exhaustion -= EXHAUSTION_THRESHOLD;
    if (saturation > 0) {
      saturation = Math.max(0, saturation - 1);
    } else {
      hunger = Math.max(0, hunger - 1);
    }
  }

  return { ...stats, exhaustion, saturation, hunger };
}

export function damageHealth(stats: SurvivalStats, amount: number): SurvivalStats {
  const actualDamage = Math.max(0, amount);
  const damaged = { ...stats, health: Math.max(0, stats.health - actualDamage) };
  return actualDamage > 0 ? addExhaustion(damaged, EXHAUSTION_COSTS.TAKE_DAMAGE) : damaged;
}

// Abwärtskompatibel für deinen bestehenden Game-Loop:
export function advanceHunger(
  stats: SurvivalStats,
  seconds: number,
  difficulty: Difficulty = 'normal'
): SurvivalStats {
  if (difficulty === 'peaceful') {
    return {
      ...stats,
      hunger: MAX_HUNGER,
      saturation: Math.max(stats.saturation, 5.0),
      exhaustion: 0,
      foodTimer: 0,
    };
  }

  // Verhungern (Starvation) bei Hunger === 0
  if (stats.hunger === 0) {
    const timer = (stats.foodTimer ?? 0) + Math.max(0, seconds);
    if (timer >= 4.0) {
      const minHealth = difficulty === 'easy' ? 10 : difficulty === 'normal' ? 1 : 0;
      return {
        ...stats,
        foodTimer: timer - 4.0,
        health: stats.health > minHealth ? Math.max(minHealth, stats.health - 1) : stats.health,
      };
    }
    return { ...stats, foodTimer: timer };
  }

  return { ...stats, foodTimer: 0 };
}

// Abwärtskompatibel mit exakten Minecraft Java-Regeln (6.0 Exhaustion pro HP):
export function applyNaturalRegeneration(stats: SurvivalStats): SurvivalStats {
  if (stats.health >= MAX_HEALTH || stats.hunger < 18) return stats;

  const healed = {
    ...stats,
    health: Math.min(MAX_HEALTH, stats.health + 1),
  };

  return addExhaustion(healed, EXHAUSTION_COSTS.REGENERATE_HEALTH);
}

export function getFallDamage(fallDistance: number): number {
  return Math.max(0, Math.floor(fallDistance - 3));
}
