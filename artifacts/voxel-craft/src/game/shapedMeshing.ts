/** Geometrie für Cross-Sprites und Box-Modelle. */
import { BlockType, isPlant, isTorch } from './blocks';
import { modelBox, torchLean, type Box } from './blockShapes';

type P = [number, number, number];
export type EmitQuad = (corners: [P, P, P, P], uv: [number, number][], normal: P) => void;

/** corners in Blockkoordinaten, uv in Tile-Koordinaten 0..1, Reihenfolge gegen den Uhrzeigersinn */
export function emitShape(type: BlockType, emit: EmitQuad): void {
  if (isPlant(type)) {
    const uv: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const [ax, az, bx, bz] of [[0.1, 0.1, 0.9, 0.9], [0.1, 0.9, 0.9, 0.1]]) {
      const c: [P, P, P, P] = [[ax, 0, az], [bx, 0, bz], [bx, 1, bz], [ax, 1, az]];
      emit(c, uv, [0, 1, 0]);
      emit([c[1], c[0], c[3], c[2]], uv, [0, 1, 0]); // Rückseite
    }
    return;
  }
  const [x0, y0, z0, x1, y1, z1]: Box = modelBox(type);
  const faces: Array<[[P, P, P, P], P]> = [
    [[[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0]],
    [[[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0]],
    [[[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0]],
    [[[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0]],
    [[[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1]],
    [[[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1]],
  ];
  const torch = isTorch(type);
  for (const [corners, normal] of faces) {
    const uv = corners.map(([x, y, z]): [number, number] => {
      if (normal[1] !== 0) return [x, torch && normal[1] > 0 ? 8 / 16 + (z - z0) : z];
      return [normal[0] !== 0 ? z : x, y];
    });
    const placed = corners.map((c): P => {
      const [dx, dy, dz] = torchLean(type, c[1]);
      return [c[0] + dx, c[1] + dy, c[2] + dz];
    }) as [P, P, P, P];
    emit(placed, uv, normal);
  }
}
