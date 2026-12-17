declare module "#worldgen" {
  export const worldManager: { resetWorld(worldType: "normal" | "superflat", seed: number): void };
  export function getStructureChestAt(x: number, y: number, z: number): string | null;
}
