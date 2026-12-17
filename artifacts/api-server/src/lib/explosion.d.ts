declare module "#tnt-physics" {
  export interface TntBody {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
  }
  export function createTntBody(x: number, y: number, z: number): TntBody;
  export function stepTntPhysics(
    body: TntBody,
    dt: number,
    getBlock: (x: number, y: number, z: number) => number,
    airBlock: number,
  ): void;
}

