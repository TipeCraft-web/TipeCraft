/** Server-autoritatives TNT: Zündung, Zündzeit, Explosion, Kettenreaktion. */
import { BlockType } from "#blocks";
import { chainFuseMs, computeExplosion, MAX_PRIMED, TNT_FUSE_MS } from "#explosion";
import { worldManager } from "#worldgen";

export interface TntWorld {
  active: number;
  /** vom Spieler geänderter Block, sonst undefined */
  blockOverride: (x: number, y: number, z: number) => number | undefined;
  setBlock: (x: number, y: number, z: number, type: number) => void;
  broadcast: (data: Record<string, unknown>) => void;
}

function blockAt(world: TntWorld, x: number, y: number, z: number): number {
  const changed = world.blockOverride(x, y, z);
  if (changed !== undefined) return changed;
  worldManager.getOrGenerateChunk(Math.floor(x / 16), Math.floor(z / 16));
  return worldManager.getBlock(x, y, z);
}

export function igniteTnt(world: TntWorld, x: number, y: number, z: number, fuse = TNT_FUSE_MS): void {
  if (world.active >= MAX_PRIMED || blockAt(world, x, y, z) !== BlockType.TNT) return;
  world.active++;
  world.setBlock(x, y, z, BlockType.AIR);
  world.broadcast({ type: "block-change", x, y, z, blockType: BlockType.AIR });
  world.broadcast({ type: "tnt-primed", x, y, z, fuse });
  setTimeout(() => {
    world.active--;
    const { destroyed, chain } = computeExplosion(x, y, z, (a, b, c) => blockAt(world, a, b, c));
    for (const p of destroyed) world.setBlock(...p, BlockType.AIR);
    world.broadcast({ type: "explosion", x, y, z, blocks: destroyed });
    for (const p of chain) igniteTnt(world, ...p, chainFuseMs());
  }, fuse);
}
