/** Server-autoritatives TNT: Zündung, Schwerkraft, Zündzeit, Explosion, Kettenreaktion. */
import { BlockType } from "#blocks";
import { chainFuseMs, computeExplosion, MAX_PRIMED, stepTntPhysics, TNT_FUSE_MS } from "#explosion";
import { worldManager } from "#worldgen";

export interface TntWorld {
  active: number;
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

  // Deterministischer Start-Impuls vom Server
  const angle = Math.random() * Math.PI * 2;
  const state = {
    x,
    y,
    z,
    vx: Math.cos(angle) * 1.5,
    vy: 4.5,
    vz: Math.sin(angle) * 1.5,
  };

  world.setBlock(x, y, z, BlockType.AIR);
  world.broadcast({ type: "block-change", x, y, z, blockType: BlockType.AIR });
  // Impuls (vx, vy, vz) mitsenden, damit Clients exakt dieselbe Kurve animieren
  world.broadcast({ type: "tnt-primed", ...state, fuse });

  // Server-Physik-Tick (20 TPS = alle 50ms)
  const tickMs = 50;
  const interval = setInterval(() => {
    stepTntPhysics(state, tickMs / 1000, (a, b, c) => blockAt(world, a, b, c), BlockType.AIR);
  }, tickMs);

  setTimeout(() => {
    clearInterval(interval);
    world.active--;

    // Explosion an der neuen (gefallenen) Position berechnen
    const ex = Math.round(state.x);
    const ey = Math.round(state.y);
    const ez = Math.round(state.z);

    const { destroyed, chain } = computeExplosion(ex, ey, ez, (a, b, c) => blockAt(world, a, b, c));
    for (const p of destroyed) world.setBlock(...p, BlockType.AIR);
    world.broadcast({ type: "explosion", x: ex, y: ey, z: ez, blocks: destroyed });
    for (const p of chain) igniteTnt(world, ...p, chainFuseMs());
  }, fuse);
}
