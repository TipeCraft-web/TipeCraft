declare module "#explosion" {
  type Pos = [number, number, number];
  export const TNT_FUSE_MS: number;
  export const MAX_PRIMED: number;
  export function chainFuseMs(): number;
  export function computeExplosion(
    x: number,
    y: number,
    z: number,
    getBlock: (x: number, y: number, z: number) => number,
  ): { destroyed: Pos[]; chain: Pos[] };
}
