/** Server-autoritatives TNT: Zündung, Schwerkraft, Zündzeit, Explosion, Kettenreaktion. */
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

const GRAVITY = -22; // Identisch zum Frontend (Blöcke/s²)
const TICK_MS = 50;  // 20 Ticks pro Sekunde

function blockAt(world: TntWorld, x: number, y: number, z: number): number {
  const changed = world.blockOverride(x, y, z);
  if (changed !== undefined) return changed;
  worldManager.getOrGenerateChunk(Math.floor(x / 16), Math.floor(z / 16));
  return worldManager.getBlock(x, y, z);
}

export function igniteTnt(world: TntWorld, x: number, y: number, z: number, fuse = TNT_FUSE_MS): void {
  if (world.active >= MAX_PRIMED || blockAt(world, x, y, z) !== BlockType.TNT) return;
  world.active++;

  // Deterministischer Start-Impuls (wie im Frontend)
  const angle = Math.random() * Math.PI * 2;
  const body = {
    x,
    y,
    z,
    vx: Math.cos(angle) * 1.5,
    vy: 4.5,
    vz: Math.sin(angle) * 1.5,
  };

  world.setBlock(x, y, z, BlockType.AIR);
  world.broadcast({ type: "block-change", x, y, z, blockType: BlockType.AIR });
  world.broadcast({ type: "tnt-primed", ...body, fuse });

  // Server-Physik-Loop für die Schwerkraft
  const dt = TICK_MS / 1000;
  const interval = setInterval(() => {
    body.vy += GRAVITY * dt;
    body.x += body.vx * dt;
    body.y += body.vy * dt;
    body.z += body.vz * dt;

    // Bodenkollision
    if (body.vy < 0 && blockAt(world, Math.floor(body.x), Math.floor(body.y), Math.floor(body.z)) !== BlockType.AIR) {
      body.y = Math.floor(body.y) + 1;
      body.vy = 0;
      body.vx *= 0.7;
      body.vz *= 0.7;
    }
  }, TICK_MS);

  // Detonation nach Ablauf der Zündschnur
  setTimeout(() => {
    clearInterval(interval);
    world.active--;

    const ex = Math.round(body.x);
    const ey = Math.round(body.y);
    const ez = Math.round(body.z);

    const { destroyed, chain } = computeExplosion(ex, ey, ez, (a, b, c) => blockAt(world, a, b, c));
    for (const p of destroyed) world.setBlock(...p, BlockType.AIR);
    world.broadcast({ type: "explosion", x: ex, y: ey, z: ez, blocks: destroyed });
    for (const p of chain) igniteTnt(world, ...p, chainFuseMs());
  }, fuse);
}
