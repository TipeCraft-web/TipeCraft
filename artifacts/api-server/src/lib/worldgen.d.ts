declare module "#worldgen" {
  export const worldManager: {
    resetWorld(worldType: "normal" | "superflat", seed: number): void;
    getOrGenerateChunk(cx: number, cz: number): unknown;
    getBlock(x: number, y: number, z: number): number;
  };
  export function getStructureChestAt(x: number, y: number, z: number): string | null;
}
