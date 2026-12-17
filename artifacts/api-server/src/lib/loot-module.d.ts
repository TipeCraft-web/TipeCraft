declare module "#loot" {
  export interface Stack { type: number; count: number }
  export type Slots = Array<Stack | null>;
  export const CHEST_SLOTS: number;
  export function emptyChest(): Slots;
  export function rollLoot(structure: string): Slots;
}
