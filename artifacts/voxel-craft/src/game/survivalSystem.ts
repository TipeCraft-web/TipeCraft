import { BlockType } from './blocks';

export type Difficulty = 'peaceful' | 'easy' | 'normal' | 'hard';

export interface SurvivalStats {
  health: number;
  hunger: number;
  saturation: number;
  exhaustion: number; // Neu: Sammelt Erschöpfung bis 4.0
  foodTimer: number;  // Neu: Zählt Sekunden für Regeneration / Verhungern
}

export const MAX_HEALTH = 20;
export const MAX_HUNGER = 20;
export const EXHAUSTION_THRESHOLD = 4.0;

// Alle deine bisherigen Nahrungswerte waren bereits exakt wie in Minecraft!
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

// Offizielle Exhaustion-Werte pro Aktion (Java Edition)
export const EXHAUSTION_COSTS = {
  SWIM_PER_METER: 0.01,
  BREAK_BLOCK: 0.005,
  SPRINT_PER_METER: 0.1,
  JUMP: 0.05,
  SPRINT_JUMP: 0.2,
  ATTACK: 0.1,
  TAKE_DAMAGE: 0.1,
  REGENERATE_HEALTH: 6.0, // Heilung von 1 HP kostet 6.0 Exhaustion (= 1.5 Sättigung/Hunger)
  HUNGER_EFFECT_PER_SEC: 0.1, // Pro Level des Status-Effekts "Hunger"
} as const;

export function createInitialStats(): SurvivalStats {
  return {
    health: MAX_HEALTH,
    hunger: MAX_HUNGER,
    saturation: 5.0, // Start-Sättigung beim Spawnen in Minecraft
    exhaustion: 0,
    foodTimer: 0,
  };
}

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
    // Sättigung wird addiert, darf aber den aktuellen Hungerwert nie übersteigen
    saturation: Math.min(hunger, stats.saturation + food.saturation),
  };
}

export function addExhaustion(stats: SurvivalStats, amount: number): SurvivalStats {
  let exhaustion = stats.exhaustion + Math.max(0, amount);
  let saturation = stats.saturation;
  let hunger = stats.hunger;

  // Sobald Exhaustion 4.0 erreicht, wird 1 Punkt Sättigung (oder Hunger) abgezogen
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

export function updateSurvivalTick(
  stats: SurvivalStats,
  deltaSeconds: number,
  difficulty: Difficulty = 'normal'
): SurvivalStats {
  if (difficulty === 'peaceful') {
    return {
      ...stats,
      hunger: MAX_HUNGER,
      saturation: Math.max(stats.saturation, 5.0),
      exhaustion: 0,
      foodTimer: 0,
      // Auf Peaceful regeneriert Gesundheit zusätzlich alle 1.0 Sekunde
      health: Math.min(MAX_HEALTH, stats.health + (stats.foodTimer + deltaSeconds >= 1.0 ? 1 : 0)),
    };
  }

  let current = { ...stats, foodTimer: stats.foodTimer + Math.max(0, deltaSeconds) };

  // 1. Java-Exklusiv: Schnelle Regeneration ("Saturation Boost") bei vollem Hunger (20) + Sättigung > 0
  if (current.health < MAX_HEALTH && current.hunger === MAX_HUNGER && current.saturation > 0) {
    if (current.foodTimer >= 0.5) { // Alle 0.5 Sekunden (10 Ticks)
      current.foodTimer -= 0.5;
      current.health = Math.min(MAX_HEALTH, current.health + 1);
      current = addExhaustion(current, EXHAUSTION_COSTS.REGENERATE_HEALTH);
    }
    return current;
  }

  // 2. Normale Regeneration bei Hunger >= 18
  if (current.health < MAX_HEALTH && current.hunger >= 18) {
    if (current.foodTimer >= 4.0) { // Alle 4.0 Sekunden (80 Ticks)
      current.foodTimer -= 4.0;
      current.health = Math.min(MAX_HEALTH, current.health + 1);
      current = addExhaustion(current, EXHAUSTION_COSTS.REGENERATE_HEALTH);
    }
    return current;
  }

  // 3. Verhungern (Starvation) bei Hunger === 0
  if (current.hunger === 0) {
    if (current.foodTimer >= 4.0) { // Alle 4.0 Sekunden (80 Ticks)
      current.foodTimer -= 4.0;
      const minHealth = difficulty === 'easy' ? 10 : difficulty === 'normal' ? 1 : 0;
      if (current.health > minHealth) {
        current.health = Math.max(minHealth, current.health - 1);
      }
    }
    return current;
  }

  // Timer zurücksetzen, wenn weder geheilt noch verhungert wird
  current.foodTimer = 0;
  return current;
}

export function damageHealth(stats: SurvivalStats, amount: number): SurvivalStats {
  const actualDamage = Math.max(0, amount);
  const damaged = { ...stats, health: Math.max(0, stats.health - actualDamage) };
  // Schaden zu nehmen erzeugt in Minecraft 0.1 Exhaustion
  return actualDamage > 0 ? addExhaustion(damaged, EXHAUSTION_COSTS.TAKE_DAMAGE) : damaged;
}

export function getFallDamage(fallDistance: number): number {
  // In Minecraft verursacht alles über 3.0 Blöcken Fallhöhe Schaden (abgerundet)
  return Math.max(0, Math.floor(fallDistance - 3));
}
