import { BlockType } from './blocks';

export interface SurvivalStats {
  health: number;
  hunger: number;
  saturation: number;
}

export const MAX_HEALTH = 20;
export const MAX_HUNGER = 20;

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

export function isFood(type: BlockType): boolean {
  return FOOD_VALUES[type] !== undefined;
}

export function eatFood(stats: SurvivalStats, type: BlockType): SurvivalStats | null {
  const food = FOOD_VALUES[type];
  if (!food || stats.hunger >= MAX_HUNGER) return null;
  const hunger = Math.min(MAX_HUNGER, stats.hunger + food.hunger);
  return {
    health: stats.health,
    hunger,
    saturation: Math.min(hunger, stats.saturation + food.saturation),
  };
}

export function damageHealth(stats: SurvivalStats, amount: number): SurvivalStats {
  return { ...stats, health: Math.max(0, stats.health - Math.max(0, amount)) };
}

export function advanceHunger(stats: SurvivalStats, seconds: number): SurvivalStats {
  const exhaustion = seconds * 0.02;
  const saturationDrain = Math.min(stats.saturation, exhaustion);
  const hungerDrain = exhaustion - saturationDrain;
  return {
    ...stats,
    saturation: stats.saturation - saturationDrain,
    hunger: Math.max(0, stats.hunger - hungerDrain),
  };
}

export function applyNaturalRegeneration(stats: SurvivalStats): SurvivalStats {
  if (stats.health >= MAX_HEALTH || stats.hunger < 18) return stats;
  if (stats.saturation > 0) {
    return {
      ...stats,
      health: Math.min(MAX_HEALTH, stats.health + 1),
      saturation: Math.max(0, stats.saturation - 1),
    };
  }
  return {
    ...stats,
    health: Math.min(MAX_HEALTH, stats.health + 1),
    hunger: Math.max(0, stats.hunger - 1),
  };
}

export function getFallDamage(fallDistance: number): number {
  return Math.max(0, Math.floor(fallDistance - 4));
}
