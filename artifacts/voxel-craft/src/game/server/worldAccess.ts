import type { BlockType } from '../blocks';
import type { WorldAccess } from '../core/blockRules';
import { WORLD_BORDER_LIMIT, WORLD_MAX_Y, WORLD_MIN_Y, getStructureChestAt, worldManager } from '../worldGen';

/** Weltzugriff über den gemeinsamen worldManager (Einzelspieler: Server und Renderer teilen die Welt). */
export const worldManagerAccess: WorldAccess = {
  getBlock: (x, y, z) => worldManager.getBlock(x, y, z),
  setBlock: (x, y, z, type: BlockType) => worldManager.setBlock(x, y, z, type),
  structureChestAt: (x, y, z) => getStructureChestAt(x, y, z),
  isInside: (x, y, z) =>
    y >= WORLD_MIN_Y && y <= WORLD_MAX_Y && Math.abs(x) <= WORLD_BORDER_LIMIT && Math.abs(z) <= WORLD_BORDER_LIMIT,
};
