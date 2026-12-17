/** /locate: nächstes Biom oder nächste Struktur suchen (Weltgenerator läuft im Client). */
import { BIOME_DEFS, Biome } from './biomes';
import { CHUNK_SIZE, getBiomeAt, getStructurePlan } from './worldGen';

const norm = (s: string) => s.toLowerCase().replace(/[\s_-]/g, '');
const MAX_RING = 200; // Chunks (Strukturen) bzw. Schritte zu 32 Blöcken (Biome)

/** Ringförmige Suche von innen nach außen */
function spiral<T>(probe: (dx: number, dz: number) => T | null): T | null {
  for (let r = 0; r <= MAX_RING; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz += Math.abs(dx) === r ? 1 : Math.max(1, 2 * r)) {
        const hit = probe(dx, dz);
        if (hit !== null) return hit;
      }
    }
  }
  return null;
}

export function locate(query: string, px: number, pz: number): string {
  const wanted = norm(query);
  if (!wanted) return 'Nutzung: /locate <Struktur|Biom>';

  const biome = (Object.values(Biome).filter(v => typeof v === 'number') as Biome[])
    .find(b => norm(BIOME_DEFS[b].name) === wanted || norm(Biome[b]) === wanted);

  if (biome !== undefined) {
    const hit = spiral((dx, dz) => {
      const x = Math.floor(px) + dx * 32, z = Math.floor(pz) + dz * 32;
      return getBiomeAt(x, z) === biome ? `${BIOME_DEFS[biome].name}: x=${x}, z=${z}` : null;
    });
    return hit ?? 'Nichts in der Nähe gefunden.';
  }

  const cx = Math.floor(px / CHUNK_SIZE), cz = Math.floor(pz / CHUNK_SIZE);
  const hit = spiral((dx, dz) => {
    const plan = getStructurePlan(cx + dx, cz + dz);
    return plan && norm(plan.key).includes(wanted)
      ? `${plan.key}: x=${plan.x}, y=${plan.y}, z=${plan.z}` : null;
  });
  return hit ?? `'${query}' nicht gefunden.`;
}
