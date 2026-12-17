/** Explosionsberechnung, gemeinsam für Client und Server. */
import { BlockType, isFluidBlock } from './blocks';
import { dependentsOf } from './blockShapes';

export const TNT_FUSE_MS = 4000;
export const TNT_RADIUS = 4;
export const MAX_PRIMED = 64;

export type Pos = [number, number, number];
type GetBlock = (x: number, y: number, z: number) => BlockType;

const RESISTANT = new Set<BlockType>([BlockType.AIR, BlockType.BEDROCK, BlockType.OBSIDIAN]);

export const chainFuseMs = (): number => 500 + Math.floor(Math.random() * 1000);

/** destroyed = zu entfernende Blöcke, chain = weitere TNT (werden gezündet) */
export function computeExplosion(cx: number, cy: number, cz: number, getBlock: GetBlock) {
  const destroyed = new Map<string, Pos>();
  const chain: Pos[] = [];
  for (let dx = -TNT_RADIUS; dx <= TNT_RADIUS; dx++) {
    for (let dy = -TNT_RADIUS; dy <= TNT_RADIUS; dy++) {
      for (let dz = -TNT_RADIUS; dz <= TNT_RADIUS; dz++) {
        if (dx * dx + dy * dy + dz * dz > TNT_RADIUS * TNT_RADIUS) continue;
        const pos: Pos = [cx + dx, cy + dy, cz + dz];
        const block = getBlock(...pos);
        if (RESISTANT.has(block) || isFluidBlock(block)) continue;
        if (block === BlockType.TNT) chain.push(pos);
        else destroyed.set(pos.join(), pos);
      }
    }
  }
  // Pflanzen und Fackeln, die ihren Halt verlieren
  for (const pos of [...destroyed.values()]) {
    for (const [x, y, z] of dependentsOf(...pos, getBlock)) destroyed.set(`${x},${y},${z}`, [x, y, z]);
  }
  return { destroyed: [...destroyed.values()], chain };
}

/** Schaden nach Abstand (0 außerhalb) */
export const explosionDamage = (distance: number): number =>
  Math.max(0, Math.round(14 * (1 - distance / (TNT_RADIUS * 2))));
