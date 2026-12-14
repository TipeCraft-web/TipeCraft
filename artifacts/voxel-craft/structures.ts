import { BlockType } from './blocks';

export type BP = [number, number, number, BlockType]; // wx, wy, wz, type

// Kurzschreibweise für alle verwendeten Blöcke (nur Blöcke aus der Block-Liste)
const T = {
  AIR: BlockType.AIR, WATER: BlockType.WATER, LAVA: BlockType.LAVA,
  GRASS: BlockType.GRASS, DIRT: BlockType.DIRT, COARSE_DIRT: BlockType.COARSE_DIRT,
  GRAVEL: BlockType.GRAVEL, PODZOL: BlockType.PODZOL, MOSS_BLOCK: BlockType.MOSS_BLOCK,
  COBBLESTONE: BlockType.COBBLESTONE, MOSSY_COBBLESTONE: BlockType.MOSSY_COBBLESTONE,
  STONE_BRICKS: BlockType.STONE_BRICKS, MOSSY_STONE_BRICKS: BlockType.MOSSY_STONE_BRICKS,
  CRACKED_STONE_BRICKS: BlockType.CRACKED_STONE_BRICKS, CHISELED_STONE_BRICKS: BlockType.CHISELED_STONE_BRICKS,
  COBBLE_WALL: BlockType.COBBLE_WALL, IRON_BARS: BlockType.IRON_BARS,
  PLANKS: BlockType.PLANKS, SPRUCE_PLANKS: BlockType.SPRUCE_PLANKS, DARK_OAK_PLANKS: BlockType.DARK_OAK_PLANKS,
  JUNGLE_PLANKS: BlockType.JUNGLE_PLANKS,
  OAK_LOG: BlockType.OAK_LOG, SPRUCE_LOG: BlockType.SPRUCE_LOG, DARK_OAK_LOG: BlockType.DARK_OAK_LOG,
  JUNGLE_LOG: BlockType.JUNGLE_LOG, OAK_FENCE_BLOCK: BlockType.OAK_FENCE_BLOCK,
  GLASS: BlockType.GLASS, LANTERN: BlockType.LANTERN, CHEST: BlockType.CHEST,
  CRAFTING_TABLE: BlockType.CRAFTING_TABLE, FURNACE: BlockType.FURNACE, BOOKSHELF: BlockType.BOOKSHELF,
  ENCHANTING_TABLE: BlockType.ENCHANTING_TABLE, WHITE_WOOL: BlockType.WHITE_WOOL, RED_WOOL: BlockType.RED_WOOL,
  SNOW_BLOCK: BlockType.SNOW_BLOCK, ICE: BlockType.ICE, PACKED_ICE: BlockType.PACKED_ICE,
  SANDSTONE: BlockType.SANDSTONE, SANDSTONE_SMOOTH: BlockType.SANDSTONE_SMOOTH,
  SANDSTONE_CHISELED: BlockType.SANDSTONE_CHISELED,
  TERRACOTTA: BlockType.TERRACOTTA, ORANGE_TERRACOTTA: BlockType.ORANGE_TERRACOTTA,
  RED_TERRACOTTA: BlockType.RED_TERRACOTTA, CYAN_TERRACOTTA: BlockType.CYAN_TERRACOTTA,
  RED_SAND: BlockType.RED_SAND, TNT: BlockType.TNT,
  PRISMARINE: BlockType.PRISMARINE, DARK_PRISMARINE: BlockType.DARK_PRISMARINE,
  PRISMARINE_BRICKS: BlockType.PRISMARINE_BRICKS, SEA_LANTERN: BlockType.SEA_LANTERN,
  SPONGE_WET: BlockType.SPONGE_WET, GOLD_BLOCK: BlockType.GOLD_BLOCK, IRON_BLOCK: BlockType.IRON_BLOCK,
  DIAMOND_BLOCK: BlockType.DIAMOND_BLOCK, EMERALD_BLOCK: BlockType.EMERALD_BLOCK, BEACON: BlockType.BEACON,
  OBSIDIAN: BlockType.OBSIDIAN, CRYING_OBSIDIAN: BlockType.CRYING_OBSIDIAN,
  BLACKSTONE: BlockType.BLACKSTONE, POLISHED_BLACKSTONE: BlockType.POLISHED_BLACKSTONE,
  GILDED_BLACKSTONE: BlockType.GILDED_BLACKSTONE,
  NETHER_BRICKS: BlockType.NETHER_BRICKS, RED_NETHER_BRICKS: BlockType.RED_NETHER_BRICKS,
  NETHER_BRICK_FENCE: BlockType.NETHER_BRICK_FENCE, NETHERRACK: BlockType.NETHERRACK,
  SOUL_FIRE: BlockType.SOUL_FIRE, MAGMA: BlockType.MAGMA, GLOWSTONE: BlockType.GLOWSTONE,
  RESPAWN_ANCHOR: BlockType.RESPAWN_ANCHOR, END_STONE_BRICKS: BlockType.END_STONE_BRICKS,
  JUNGLE_LEAF: BlockType.JUNGLE_LEAF, RED_MUSHROOM_BLOCK: BlockType.RED_MUSHROOM_BLOCK,
  MUSHROOM_STEM: BlockType.MUSHROOM_STEM, AMETHYST_CLUSTER: BlockType.AMETHYST_CLUSTER,
};

// ───────────────────────── Hilfsfunktionen ─────────────────────────

function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, t: BlockType, hollow = false): BP[] {
  const r: BP[] = [];
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        if (!hollow || x === x0 || x === x1 || y === y0 || y === y1 || z === z0 || z === z1) {
          r.push([x, y, z, t]);
        }
      }
    }
  }
  return r;
}

function clearBox(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): BP[] {
  return box(x0, y0, z0, x1, y1, z1, T.AIR, false);
}

function layer(y: number, x0: number, z0: number, x1: number, z1: number, t: BlockType): BP[] {
  const r: BP[] = [];
  for (let x = x0; x <= x1; x++) {
    for (let z = z0; z <= z1; z++) {
      r.push([x, y, z, t]);
    }
  }
  return r;
}

function wall(y0: number, y1: number, x0: number, z0: number, x1: number, z1: number, t: BlockType): BP[] {
  const r: BP[] = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      r.push([x, y, z0, t]);
      r.push([x, y, z1, t]);
    }
    for (let z = z0 + 1; z < z1; z++) {
      r.push([x0, y, z, t]);
      r.push([x1, y, z, t]);
    }
  }
  return r;
}

// Deterministischer Pseudo-Zufall (0..1) aus der Position -> gleiche Struktur sieht immer gleich aus
function rnd(x: number, y: number, z: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function pick(x: number, y: number, z: number, types: BlockType[]): BlockType {
  return types[Math.floor(rnd(x, y, z) * types.length) % types.length];
}

// Wie box/layer/wall, aber mit zufälliger Block-Mischung (Moos, Risse usw.)
function boxMix(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, types: BlockType[], hollow = false): BP[] {
  return box(x0, y0, z0, x1, y1, z1, T.AIR, hollow).map(([x, y, z]) => [x, y, z, pick(x, y, z, types)] as BP);
}

function layerMix(y: number, x0: number, z0: number, x1: number, z1: number, types: BlockType[]): BP[] {
  return layer(y, x0, z0, x1, z1, T.AIR).map(([x, yy, z]) => [x, yy, z, pick(x, yy, z, types)] as BP);
}

function wallMix(y0: number, y1: number, x0: number, z0: number, x1: number, z1: number, types: BlockType[]): BP[] {
  return wall(y0, y1, x0, z0, x1, z1, T.AIR).map(([x, y, z]) => [x, y, z, pick(x, y, z, types)] as BP);
}

function column(x: number, y0: number, y1: number, z: number, t: BlockType): BP[] {
  const r: BP[] = [];
  for (let y = y0; y <= y1; y++) r.push([x, y, z, t]);
  return r;
}

function disc(y: number, cx: number, cz: number, r: number, types: BlockType[]): BP[] {
  const out: BP[] = [];
  const R = Math.ceil(r);
  for (let x = Math.floor(cx) - R; x <= Math.ceil(cx) + R; x++) {
    for (let z = Math.floor(cz) - R; z <= Math.ceil(cz) + R; z++) {
      if ((x - cx) * (x - cx) + (z - cz) * (z - cz) <= r * r) out.push([x, y, z, pick(x, y, z, types)]);
    }
  }
  return out;
}

function line(x0: number, y: number, z0: number, x1: number, z1: number, t: BlockType): BP[] {
  const out: BP[] = [];
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0), 1);
  for (let s = 0; s <= steps; s++) {
    out.push([Math.round(x0 + ((x1 - x0) * s) / steps), y, Math.round(z0 + ((z1 - z0) * s) / steps), t]);
  }
  return out;
}

// Deterministische Rotation (0°, 90°, 180°, 270°) + optionales Fundament nach unten gegen Schweben am Hang.
// Doppelte Positionen werden zusammengeführt: der LETZTE Block gewinnt (so kann man mit clearBox/Water
// erst grob füllen und danach Details drüberlegen). Explizite Blöcke unter y=0 überschreiben das Fundament.
function finalizeStructure(
  blocks: BP[],
  bx: number,
  by: number,
  bz: number,
  foundationBlock: BlockType | null = null,
  foundationDepth = 5,
): BP[] {
  if (blocks.length === 0) return [];
  const hash = Math.abs((bx * 73856093) ^ (bz * 19349663));
  const rot = hash % 4;

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b[0] < minX) minX = b[0];
    if (b[0] > maxX) maxX = b[0];
    if (b[2] < minZ) minZ = b[2];
    if (b[2] > maxZ) maxZ = b[2];
  }

  const placed = new Map<string, BP>();
  for (let i = 0; i < blocks.length; i++) {
    const [dx, dy, dz, t] = blocks[i];
    let rx = dx;
    let rz = dz;
    if (rot === 1) {
      rx = minX + (maxZ - dz);
      rz = minZ + (dx - minX);
    } else if (rot === 2) {
      rx = minX + maxX - dx;
      rz = minZ + maxZ - dz;
    } else if (rot === 3) {
      rx = minX + (dz - minZ);
      rz = minZ + (maxX - dx);
    }
    placed.set(`${rx},${dy},${rz}`, [bx + rx, by + dy, bz + rz, t]);
  }

  const out: BP[] = [];
  if (foundationBlock !== null && foundationDepth > 0) {
    placed.forEach((b) => {
      if (b[1] === by && b[3] !== T.AIR) {
        const rx = b[0] - bx;
        const rz = b[2] - bz;
        for (let fy = 1; fy <= foundationDepth; fy++) {
          if (!placed.has(`${rx},${-fy},${rz}`)) out.push([b[0], by - fy, b[2], foundationBlock]);
        }
      }
    });
  }
  placed.forEach((b) => out.push(b));
  return out;
}

// ───────────────────────── Strukturen ─────────────────────────

// 1. Dorfhaus (9x7) - Bruchsteinsockel, Eichenpfosten, Satteldach, Vordach, Schornstein, Einrichtung
export function oakHouse(bx: number, by: number, bz: number): BP[] {
  const p: BP[] = [
    ...clearBox(-1, 1, -1, 9, 10, 7),
    ...layer(0, 0, 0, 8, 6, T.COBBLESTONE),
    ...layer(0, 1, 1, 7, 5, T.PLANKS),
    ...wall(1, 1, 0, 0, 8, 6, T.COBBLESTONE),
    ...wall(2, 3, 0, 0, 8, 6, T.PLANKS),
    ...box(0, 1, 0, 0, 3, 0, T.OAK_LOG),
    ...box(8, 1, 0, 8, 3, 0, T.OAK_LOG),
    ...box(0, 1, 6, 0, 3, 6, T.OAK_LOG),
    ...box(8, 1, 6, 8, 3, 6, T.OAK_LOG),
    // Satteldach (stufenförmig, Firstrichtung entlang x)
    ...layer(4, -1, -1, 9, 7, T.SPRUCE_PLANKS),
    ...wall(4, 4, 0, 0, 8, 6, T.OAK_LOG),
    ...layer(5, -1, 0, 9, 6, T.DARK_OAK_PLANKS),
    ...layer(6, -1, 1, 9, 5, T.DARK_OAK_PLANKS),
    ...layer(7, -1, 2, 9, 4, T.DARK_OAK_PLANKS),
    ...layer(8, -1, 3, 9, 3, T.DARK_OAK_PLANKS),
    // Schornstein
    ...column(7, 2, 9, 5, T.COBBLESTONE),
    // Tür, Vordach, Treppe
    ...clearBox(4, 1, 0, 4, 2, 0),
    ...column(3, 1, 3, -1, T.OAK_FENCE_BLOCK),
    ...column(5, 1, 3, -1, T.OAK_FENCE_BLOCK),
    ...layer(0, 3, -1, 5, -1, T.COBBLESTONE),
    [4, 3, -1, T.LANTERN],
    // Fenster
    [2, 2, 0, T.GLASS], [6, 2, 0, T.GLASS],
    [2, 2, 6, T.GLASS], [6, 2, 6, T.GLASS],
    [0, 2, 2, T.GLASS], [0, 2, 4, T.GLASS],
    [8, 2, 2, T.GLASS], [8, 2, 4, T.GLASS],
    // Einrichtung
    [1, 1, 1, T.WHITE_WOOL], [2, 1, 1, T.RED_WOOL], // Bett
    [6, 1, 1, T.CRAFTING_TABLE],
    [7, 1, 5, T.FURNACE],
    [1, 1, 5, T.CHEST], [2, 1, 5, T.CHEST],
    [3, 1, 5, T.BOOKSHELF],
    [4, 1, 3, T.OAK_FENCE_BLOCK], [4, 2, 3, T.PLANKS], // Tisch
    [4, 3, 3, T.LANTERN],
  ];
  return finalizeStructure(p, bx, by, bz, T.COBBLESTONE, 5);
}

// 2. Steinturm (7x7x20) - gemischte Steinziegel, Eisengitter-Fenster, Zinnen, Eckwarten, 3 Stockwerke
export function stoneTower(bx: number, by: number, bz: number): BP[] {
  const base = [T.COBBLESTONE, T.MOSSY_COBBLESTONE, T.COBBLESTONE];
  const mix = [T.STONE_BRICKS, T.STONE_BRICKS, T.MOSSY_STONE_BRICKS, T.CRACKED_STONE_BRICKS];
  const p: BP[] = [
    ...layerMix(0, -1, -1, 7, 7, base),
    ...clearBox(1, 1, 1, 5, 20, 5),
    ...wallMix(1, 3, 0, 0, 6, 6, base),
    ...wallMix(4, 16, 0, 0, 6, 6, mix),
  ];
  [5, 10, 15].forEach((y) => {
    p.push(...layer(y, 1, 1, 5, 5, T.SPRUCE_PLANKS));
    p.push(...clearBox(1, y, 1, 2, y, 2));
    p.push(...wall(y, y, 0, 0, 6, 6, T.DARK_OAK_LOG));
  });
  // Zinnen
  wall(17, 17, 0, 0, 6, 6, T.AIR).forEach(([x, y, z]) => {
    if ((x + z) % 2 === 0) p.push([x, y, z, T.STONE_BRICKS]);
  });
  // Eckwarten
  [[0, 0], [6, 0], [0, 6], [6, 6]].forEach(([x, z]) => {
    p.push(...column(x, 17, 19, z, T.STONE_BRICKS));
    p.push([x, 20, z, T.COBBLE_WALL]);
  });
  // Eingang
  p.push(...clearBox(3, 1, 0, 3, 2, 0));
  p.push([2, 2, -1, T.LANTERN]);
  // Fenster (Eisengitter) auf allen Seiten
  [3, 8, 13].forEach((y) => {
    p.push([3, y, 0, T.IRON_BARS], [3, y, 6, T.IRON_BARS], [0, y, 3, T.IRON_BARS], [6, y, 3, T.IRON_BARS]);
  });
  // Einrichtung
  p.push([5, 1, 5, T.CHEST], [5, 6, 5, T.CHEST], [5, 11, 5, T.CHEST]);
  p.push([3, 4, 3, T.LANTERN], [3, 9, 3, T.LANTERN], [3, 14, 3, T.LANTERN], [3, 16, 3, T.LANTERN]);
  return finalizeStructure(p, bx, by, bz, T.COBBLESTONE, 6);
}

// 3. Wüstentempel (21x21x12) - echte Stufenpyramide, Ecktürme, Orange/Blau-Muster, Schatzkammer mit TNT
export function desertPyramid(bx: number, by: number, bz: number): BP[] {
  const N = 20;
  const p: BP[] = [];
  p.push(...layer(0, 0, 0, N, N, T.SANDSTONE));
  for (let y = 1; y <= 11; y++) {
    const k = y - 1;
    p.push(...layer(y, k, k, N - k, N - k, T.SANDSTONE));
  }

  // Zierstreifen: glatter Sockel, orange Band, Ziegel-Ring
  p.push(...wall(1, 1, 0, 0, N, N, T.SANDSTONE_SMOOTH));
  p.push(...wall(3, 3, 2, 2, N - 2, N - 2, T.ORANGE_TERRACOTTA));
  p.push(...wall(7, 7, 6, 6, N - 6, N - 6, T.SANDSTONE_CHISELED));
  // orange Mittelstreifen auf jeder Seite
  for (let y = 4; y <= 10; y++) {
    const k = y - 1;
    p.push([k, y, 10, T.ORANGE_TERRACOTTA], [N - k, y, 10, T.ORANGE_TERRACOTTA]);
    p.push([10, y, k, T.ORANGE_TERRACOTTA], [10, y, N - k, T.ORANGE_TERRACOTTA]);
  }
  // blaues "Auge" in der Mitte jeder Seite
  [[2, 10], [N - 2, 10], [10, 2], [10, N - 2]].forEach(([x, z]) => p.push([x, 3, z, T.CYAN_TERRACOTTA]));
  p.push([10, 11, 10, T.SANDSTONE_CHISELED]);

  // Zwei Ecktürme an der Vorderseite
  [0, N - 2].forEach((x0) => {
    p.push(...box(x0, 1, 0, x0 + 2, 9, 2, T.SANDSTONE));
    p.push(...wall(6, 6, x0, 0, x0 + 2, 2, T.ORANGE_TERRACOTTA));
    p.push(...wall(3, 3, x0, 0, x0 + 2, 2, T.SANDSTONE_CHISELED));
    p.push(...layer(10, x0, 0, x0 + 2, 2, T.SANDSTONE_CHISELED));
    p.push([x0 + 1, 11, 1, T.SANDSTONE_SMOOTH]);
  });

  // Haupthalle
  p.push(...clearBox(6, 1, 6, 14, 5, 14));
  const pattern = [T.CYAN_TERRACOTTA, T.ORANGE_TERRACOTTA, T.SANDSTONE_SMOOTH, T.CYAN_TERRACOTTA, T.SANDSTONE_CHISELED];
  for (let x = 6; x <= 14; x++) {
    for (let z = 6; z <= 14; z++) {
      const d = Math.max(Math.abs(x - 10), Math.abs(z - 10));
      p.push([x, 0, z, pattern[d % pattern.length]]);
    }
  }
  [[6, 6], [14, 6], [6, 14], [14, 14]].forEach(([x, z]) => {
    p.push(...column(x, 1, 4, z, T.SANDSTONE_SMOOTH));
    p.push([x, 5, z, T.SANDSTONE_CHISELED]);
  });
  p.push([10, 5, 6, T.LANTERN], [10, 5, 14, T.LANTERN], [6, 5, 10, T.LANTERN], [14, 5, 10, T.LANTERN]);

  // Eingang (Vorderseite, 3 breit) mit Pfeilern
  p.push(...clearBox(9, 1, 0, 11, 3, 5));
  p.push(...column(8, 1, 3, 1, T.SANDSTONE_CHISELED), ...column(12, 1, 3, 1, T.SANDSTONE_CHISELED));

  // Geheime Schatzkammer unter der Halle: 4 Truhen um 3x3 TNT
  p.push(...clearBox(6, -5, 6, 14, -1, 14));
  p.push(...box(9, -5, 9, 11, -5, 11, T.TNT));
  p.push([10, -5, 7, T.CHEST], [10, -5, 13, T.CHEST], [7, -5, 10, T.CHEST], [13, -5, 10, T.CHEST]);

  return finalizeStructure(p, bx, by, bz, T.SANDSTONE, 8);
}

// 4. Wüstenbrunnen (5x6x5)
export function desertWell(bx: number, by: number, bz: number): BP[] {
  const p: BP[] = [
    ...layer(0, 0, 0, 4, 4, T.SANDSTONE_SMOOTH),
    ...wall(0, 0, 0, 0, 4, 4, T.SANDSTONE),
    ...wall(1, 2, 1, 1, 3, 3, T.SANDSTONE),
    [2, 0, 2, T.WATER], [2, 1, 2, T.WATER],
    ...layer(5, 0, 0, 4, 4, T.SANDSTONE_SMOOTH),
    [2, 5, 2, T.SANDSTONE_CHISELED],
  ];
  [[1, 1], [3, 1], [1, 3], [3, 3]].forEach(([x, z]) => {
    p.push(...column(x, 3, 4, z, T.SANDSTONE_SMOOTH));
  });
  return finalizeStructure(p, bx, by, bz, T.SANDSTONE, 5);
}

// 5. Verlies (11x5x11) - bemooste Wände, Truhen, Lichtschacht
export function dungeon(bx: number, by: number, bz: number): BP[] {
  const stone = [T.COBBLESTONE, T.MOSSY_COBBLESTONE, T.COBBLESTONE, T.MOSSY_COBBLESTONE, T.MOSSY_COBBLESTONE];
  const p: BP[] = [
    ...boxMix(0, 0, 0, 10, 4, 10, stone, true),
    ...clearBox(1, 1, 1, 9, 3, 9),
    [5, 1, 5, T.MOSSY_COBBLESTONE],
    [1, 1, 1, T.CHEST], [9, 1, 9, T.CHEST],
    [9, 1, 1, T.LANTERN], [1, 1, 9, T.LANTERN],
  ];
  for (let y = 4; y <= 12; y++) p.push([5, y, 5, T.AIR]);
  return finalizeStructure(p, bx, by, bz, null, 0);
}

// 6. Taiga-Hütte (7x9) - Fichtenholz, Schneedach, Kamin, Holzstapel
export function taigaCabin(bx: number, by: number, bz: number): BP[] {
  const p: BP[] = [
    ...clearBox(-1, 1, -1, 7, 10, 9),
    ...layer(0, 0, 0, 6, 8, T.COBBLESTONE),
    ...layer(0, 1, 1, 5, 7, T.SPRUCE_PLANKS),
    ...wall(1, 1, 0, 0, 6, 8, T.COBBLESTONE),
    ...wall(2, 3, 0, 0, 6, 8, T.SPRUCE_PLANKS),
    ...box(0, 1, 0, 0, 3, 0, T.SPRUCE_LOG),
    ...box(6, 1, 0, 6, 3, 0, T.SPRUCE_LOG),
    ...box(0, 1, 8, 0, 3, 8, T.SPRUCE_LOG),
    ...box(6, 1, 8, 6, 3, 8, T.SPRUCE_LOG),
    // Dach (Firstrichtung entlang z), oben Schnee
    ...layer(4, -1, -1, 7, 9, T.SPRUCE_PLANKS),
    ...wall(4, 4, 0, 0, 6, 8, T.SPRUCE_LOG),
    ...layer(5, -1, -1, 7, 9, T.SPRUCE_PLANKS),
    ...layer(6, 0, -1, 6, 9, T.SPRUCE_PLANKS),
    ...layer(7, 1, -1, 5, 9, T.SNOW_BLOCK),
    ...layer(8, 2, -1, 4, 9, T.SNOW_BLOCK),
    ...layer(9, 3, -1, 3, 9, T.SNOW_BLOCK),
    // Kamin
    [1, 1, 7, T.FURNACE],
    ...column(1, 2, 8, 7, T.COBBLESTONE),
    [1, 9, 7, T.COBBLE_WALL],
    // Tür & Fenster
    ...clearBox(3, 1, 0, 3, 2, 0),
    [3, 3, -1, T.LANTERN],
    [1, 2, 0, T.GLASS], [5, 2, 0, T.GLASS],
    [0, 2, 3, T.GLASS], [0, 2, 5, T.GLASS], [6, 2, 3, T.GLASS], [6, 2, 5, T.GLASS],
    // Einrichtung
    [5, 1, 1, T.WHITE_WOOL], [5, 1, 2, T.RED_WOOL],
    [5, 1, 7, T.CHEST], [4, 1, 7, T.CHEST], [3, 1, 7, T.CRAFTING_TABLE],
    [3, 1, 4, T.OAK_FENCE_BLOCK], [3, 2, 4, T.SPRUCE_PLANKS], [3, 3, 4, T.LANTERN],
    // Holzstapel neben dem Haus
    ...box(-2, 1, 2, -1, 2, 5, T.SPRUCE_LOG),
  ];
  return finalizeStructure(p, bx, by, bz, T.COBBLESTONE, 5);
}

// 7. Dschungeltempel (13x17x15) - dreistufig, bemooste Steine, Truhen & Überwuchs
export function jungleTemple(bx: number, by: number, bz: number): BP[] {
  const stone = [T.MOSSY_COBBLESTONE, T.COBBLESTONE, T.MOSSY_STONE_BRICKS, T.MOSSY_COBBLESTONE];
  const p: BP[] = [];
  // Stufe 1
  p.push(...layerMix(0, 0, 0, 12, 14, stone));
  p.push(...wallMix(1, 5, 0, 0, 12, 14, stone));
  p.push(...layerMix(6, 0, 0, 12, 14, stone));
  // Stufe 2
  p.push(...wallMix(7, 10, 2, 2, 10, 12, stone));
  p.push(...layerMix(11, 2, 2, 10, 12, stone));
  // Stufe 3
  p.push(...wallMix(12, 14, 4, 4, 8, 10, stone));
  p.push(...layerMix(15, 3, 3, 9, 11, stone));
  p.push(...layerMix(16, 5, 5, 7, 9, stone));
  p.push([6, 16, 7, T.CHISELED_STONE_BRICKS]);
  // Verzierte Eckpfeiler
  [[0, 0], [12, 0], [0, 14], [12, 14]].forEach(([x, z]) => {
    p.push(...column(x, 1, 6, z, T.CHISELED_STONE_BRICKS));
  });

  // Innenräume
  p.push(...clearBox(1, 1, 1, 11, 5, 9)); // Haupthalle
  p.push(...clearBox(1, 1, 11, 11, 5, 13)); // geheime Schatzkammer
  p.push(...box(1, 1, 10, 11, 5, 10, T.MOSSY_STONE_BRICKS)); // Trennwand
  p.push(...clearBox(3, 7, 3, 9, 10, 11)); // Obergeschoss
  p.push(...clearBox(5, 12, 5, 7, 14, 9)); // Spitze
  // Pfeiler in der Halle
  [[3, 3], [9, 3], [3, 7], [9, 7]].forEach(([x, z]) => p.push(...column(x, 1, 5, z, T.MOSSY_STONE_BRICKS)));
  // Eingang + Treppenaufgang
  p.push(...clearBox(5, 1, 0, 7, 3, 0));
  p.push(...layer(0, 4, -1, 8, -1, T.MOSSY_COBBLESTONE), ...layer(0, 3, -2, 9, -2, T.COBBLESTONE));
  // Truhen & Licht
  p.push([2, 1, 12, T.CHEST], [10, 1, 12, T.CHEST], [6, 1, 13, T.CHEST]);
  p.push([6, 5, 12, T.LANTERN], [6, 5, 5, T.LANTERN], [6, 7, 7, T.CHEST], [6, 10, 7, T.LANTERN], [6, 12, 7, T.CHEST]);

  // Überwuchs auf Dächern & Boden
  for (let x = 0; x <= 12; x++) {
    for (let z = 0; z <= 14; z++) {
      const inT2 = x >= 2 && x <= 10 && z >= 2 && z <= 12;
      if (!inT2 && rnd(x, 7, z) < 0.35) p.push([x, 7, z, T.JUNGLE_LEAF]);
      if (inT2 && (x === 2 || x === 10 || z === 2 || z === 12) && rnd(x, 12, z) < 0.3) p.push([x, 12, z, T.JUNGLE_LEAF]);
    }
  }
  for (let x = -2; x <= 14; x++) {
    for (let z = -2; z <= 16; z++) {
      const outside = x < 0 || x > 12 || z < 0 || z > 14;
      if (outside && rnd(x, 1, z) < 0.14) p.push([x, 1, z, T.JUNGLE_LEAF]);
    }
  }
  return finalizeStructure(p, bx, by, bz, T.MOSSY_COBBLESTONE, 5);
}

// 8. Sumpfhütte (7x5, auf Stelzen) - Veranda mit Geländer, Stufendach
export function swampHut(bx: number, by: number, bz: number): BP[] {
  const p: BP[] = [];
  [[0, 0], [6, 0], [0, 4], [6, 4]].forEach(([x, z]) => p.push(...column(x, -4, 0, z, T.DARK_OAK_LOG)));
  p.push(...layer(0, 0, 0, 6, 4, T.DARK_OAK_PLANKS));
  p.push(...layer(0, 1, -2, 5, -1, T.DARK_OAK_PLANKS)); // Veranda
  p.push(...clearBox(1, 1, 1, 5, 3, 3));
  p.push(...wall(1, 3, 0, 0, 6, 4, T.SPRUCE_PLANKS));
  [[0, 0], [6, 0], [0, 4], [6, 4]].forEach(([x, z]) => p.push(...column(x, 1, 3, z, T.DARK_OAK_LOG)));
  // Verandageländer
  for (let x = 1; x <= 5; x++) p.push([x, 1, -2, T.OAK_FENCE_BLOCK]);
  p.push([1, 1, -1, T.OAK_FENCE_BLOCK], [5, 1, -1, T.OAK_FENCE_BLOCK]);
  p.push(...clearBox(3, 1, 0, 3, 2, 0), ...clearBox(3, 1, -2, 3, 1, -2));
  p.push([2, 2, 0, T.GLASS], [4, 2, 0, T.GLASS], [0, 2, 2, T.GLASS], [6, 2, 2, T.GLASS]);
  // Dach
  p.push(...layer(4, -1, -1, 7, 5, T.DARK_OAK_PLANKS));
  p.push(...layer(5, 0, 0, 6, 4, T.DARK_OAK_PLANKS));
  p.push(...layer(6, 1, 1, 5, 3, T.SPRUCE_PLANKS));
  p.push(...layer(7, 2, 2, 4, 2, T.SPRUCE_PLANKS));
  // Einrichtung
  p.push([5, 1, 3, T.CHEST], [1, 1, 3, T.FURNACE], [2, 1, 3, T.CRAFTING_TABLE], [3, 3, 2, T.LANTERN]);
  return finalizeStructure(p, bx, by, bz, null, 0);
}

// 9. Dorfbrunnen (3x6x3)
export function villageWell(bx: number, by: number, bz: number): BP[] {
  const p: BP[] = [
    ...layer(0, 0, 0, 2, 2, T.COBBLESTONE),
    ...wall(1, 2, 0, 0, 2, 2, T.COBBLESTONE),
    [0, 3, 0, T.OAK_FENCE_BLOCK], [2, 3, 0, T.OAK_FENCE_BLOCK],
    [0, 3, 2, T.OAK_FENCE_BLOCK], [2, 3, 2, T.OAK_FENCE_BLOCK],
    [0, 4, 0, T.OAK_LOG], [2, 4, 0, T.OAK_LOG],
    [0, 4, 2, T.OAK_LOG], [2, 4, 2, T.OAK_LOG],
    ...layer(5, 0, 0, 2, 2, T.PLANKS),
    [1, 1, 1, T.WATER], [1, 2, 1, T.WATER],
    [1, 5, 1, T.OAK_LOG],
  ];
  return finalizeStructure(p, bx, by, bz, T.COBBLESTONE, 4);
}

// 10. Steinkreis (Radius 6) - 10 Menhire, teils mit Sturz, zentraler Altar
export function stoneCircle(bx: number, by: number, bz: number): BP[] {
  const stone = [T.STONE_BRICKS, T.MOSSY_STONE_BRICKS, T.CRACKED_STONE_BRICKS, T.MOSSY_COBBLESTONE];
  const c = 7;
  const p: BP[] = [...disc(0, c, c, 8, [T.COARSE_DIRT, T.MOSS_BLOCK, T.PODZOL, T.COARSE_DIRT])];
  const n = 10;
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    pts.push([Math.round(c + 6 * Math.cos(a)), Math.round(c + 6 * Math.sin(a))]);
  }
  pts.forEach(([x, z], i) => {
    const h = i === 3 ? 2 : i === 7 ? 3 : 4; // zwei beschädigte Steine
    for (let y = 1; y <= h; y++) p.push([x, y, z, pick(x, y, z, stone)]);
    p.push([x, 0, z, T.MOSSY_COBBLESTONE]);
    p.push(...[[x - 1, z], [x + 1, z], [x, z - 1], [x, z + 1]]
      .filter(([sx, sz]) => rnd(sx, 0, sz) < 0.35)
      .map(([sx, sz]) => [sx, 1, sz, T.MOSSY_COBBLESTONE] as BP));
  });
  // Stürze zwischen den Steinpaaren
  [0, 4, 8].forEach((i) => {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    p.push(...line(a[0], 5, a[1], b[0], b[1], T.STONE_BRICKS));
  });
  // Altar
  p.push(...layer(0, 6, 6, 8, 8, T.CHISELED_STONE_BRICKS));
  p.push([7, 1, 7, T.STONE_BRICKS], [7, 2, 7, T.GLOWSTONE]);
  return finalizeStructure(p, bx, by, bz, T.COBBLESTONE, 3);
}

// 11. Turmruine (9x13x9) - zerfallene Wände, bemoost, Schutt
export function ruinedTower(bx: number, by: number, bz: number): BP[] {
  const stone = [T.MOSSY_COBBLESTONE, T.COBBLESTONE, T.MOSSY_STONE_BRICKS, T.CRACKED_STONE_BRICKS, T.STONE_BRICKS];
  const p: BP[] = [
    ...layerMix(0, -1, -1, 7, 7, [T.MOSSY_COBBLESTONE, T.COBBLESTONE]),
    ...clearBox(1, 1, 1, 5, 14, 5),
  ];
  wall(1, 12, 0, 0, 6, 6, T.AIR).forEach(([x, y, z]) => {
    const corner = (x === 0 || x === 6) && (z === 0 || z === 6);
    const keep = y <= 2 ? 1 : 1 - (y - 2) / (corner ? 12 : 9);
    if (rnd(x, y, z) < keep) p.push([x, y, z, pick(x, y, z, stone)]);
  });
  // teilweise erhaltene Zwischendecke
  for (let x = 1; x <= 5; x++) {
    for (let z = 1; z <= 5; z++) {
      if (rnd(x, 6, z) < 0.5) p.push([x, 6, z, T.SPRUCE_PLANKS]);
    }
  }
  p.push(...clearBox(3, 1, 0, 3, 2, 0));
  p.push([3, 1, 4, T.CHEST], [1, 1, 1, T.LANTERN]);
  // Schutt rundherum
  for (let x = -2; x <= 8; x++) {
    for (let z = -2; z <= 8; z++) {
      const outside = x < 0 || x > 6 || z < 0 || z > 6;
      if (outside && rnd(x, 1, z) < 0.12) p.push([x, 1, z, pick(x, 2, z, stone)]);
    }
  }
  return finalizeStructure(p, bx, by, bz, T.COBBLESTONE, 5);
}

// 12. Iglu (9x5x9 Kuppel) - runde Schneekuppel mit Eingangstunnel
export function igloo(bx: number, by: number, bz: number): BP[] {
  const p: BP[] = [];
  for (let y = 0; y <= 4; y++) {
    for (let x = 0; x <= 8; x++) {
      for (let z = 0; z <= 8; z++) {
        const d = Math.sqrt((x - 4) * (x - 4) + y * y + (z - 4) * (z - 4));
        if (y === 0) {
          if (d <= 4.4) p.push([x, y, z, d < 2 ? T.PACKED_ICE : T.SNOW_BLOCK]);
        } else if (d <= 4.4) {
          p.push([x, y, z, d > 3.4 ? T.SNOW_BLOCK : T.AIR]);
        }
      }
    }
  }
  // Eingangstunnel (Richtung -z)
  for (let z = -3; z <= 0; z++) {
    p.push([3, 0, z, T.SNOW_BLOCK], [4, 0, z, T.SNOW_BLOCK], [5, 0, z, T.SNOW_BLOCK]);
    p.push(...column(3, 1, 3, z, T.SNOW_BLOCK), ...column(5, 1, 3, z, T.SNOW_BLOCK));
    p.push([4, 3, z, T.SNOW_BLOCK]);
    p.push([4, 1, z, T.AIR], [4, 2, z, T.AIR]);
  }
  p.push([4, 1, 1, T.AIR], [4, 2, 1, T.AIR]);
  // Fenster aus Eis
  p.push([4, 2, 8, T.ICE], [8, 2, 4, T.ICE], [0, 2, 4, T.ICE]);
  // Einrichtung
  p.push([2, 1, 6, T.WHITE_WOOL], [3, 1, 6, T.RED_WOOL]);
  p.push([6, 1, 6, T.CHEST], [6, 1, 5, T.FURNACE], [5, 1, 7, T.CRAFTING_TABLE], [4, 3, 4, T.LANTERN]);
  return finalizeStructure(p, bx, by, bz, T.SNOW_BLOCK, 4);
}

// 13. Bastion-Festung (13x13x13) - Schwarzstein, Eckpfeiler, Lavabecken, Goldadern
export function blackstonefort(bx: number, by: number, bz: number): BP[] {
  const stone = [T.BLACKSTONE, T.POLISHED_BLACKSTONE, T.POLISHED_BLACKSTONE, T.BLACKSTONE];
  const p: BP[] = [
    ...layerMix(0, 0, 0, 12, 12, stone),
    ...clearBox(1, 1, 1, 11, 10, 11),
    ...wallMix(1, 8, 0, 0, 12, 12, stone),
    ...wall(4, 4, 0, 0, 12, 12, T.NETHER_BRICKS),
    ...wall(8, 8, 0, 0, 12, 12, T.RED_NETHER_BRICKS),
  ];
  // Zinnen
  wall(9, 9, 0, 0, 12, 12, T.AIR).forEach(([x, y, z]) => {
    if ((x + z) % 2 === 0) p.push([x, y, z, T.POLISHED_BLACKSTONE]);
  });
  // Ecktürme
  [[0, 0], [10, 0], [0, 10], [10, 10]].forEach(([x0, z0]) => {
    p.push(...boxMix(x0, 1, z0, x0 + 2, 11, z0 + 2, stone));
    p.push(...layer(12, x0, z0, x0 + 2, z0 + 2, T.NETHER_BRICKS));
    p.push([x0 + 1, 13, z0 + 1, T.GLOWSTONE]);
  });
  // Goldadern
  for (let x = 0; x <= 12; x++) {
    for (let z = 0; z <= 12; z++) {
      for (let y = 1; y <= 8; y++) {
        const onWall = x === 0 || x === 12 || z === 0 || z === 12;
        if (onWall && rnd(x, y, z) < 0.05) p.push([x, y, z, T.GILDED_BLACKSTONE]);
      }
    }
  }
  // Tor (3 breit) mit Sturz
  p.push(...clearBox(5, 1, 0, 7, 4, 0), ...box(4, 5, 0, 8, 5, 0, T.NETHER_BRICKS));
  // Lavabecken im Hof
  p.push(...layer(0, 5, 5, 7, 7, T.LAVA));
  p.push(...wall(0, 0, 4, 4, 8, 8, T.MAGMA));
  p.push(...wall(1, 1, 4, 4, 8, 8, T.NETHER_BRICK_FENCE));
  // Schatz
  p.push([6, 1, 11, T.CHEST], [5, 1, 11, T.CHEST], [4, 3, 11, T.LANTERN], [8, 3, 11, T.LANTERN]);
  p.push([11, 1, 6, T.RESPAWN_ANCHOR]);
  return finalizeStructure(p, bx, by, bz, T.BLACKSTONE, 6);
}

// 14. Minen-Eingang (7x5) - Holzrahmen, Treppenschacht tief in den Berg
export function mineEntrance(bx: number, by: number, bz: number): BP[] {
  const stone = [T.COBBLESTONE, T.MOSSY_COBBLESTONE, T.COBBLESTONE, T.GRAVEL];
  const p: BP[] = [
    ...layerMix(0, 0, 0, 6, 4, stone),
    ...clearBox(1, 1, 1, 5, 3, 3),
    ...wallMix(1, 3, 0, 0, 6, 4, stone),
    ...layerMix(4, 0, 0, 6, 4, stone),
    // Türöffnung + Holzrahmen
    ...clearBox(2, 1, 0, 4, 3, 0),
    ...column(1, 1, 3, 0, T.OAK_LOG), ...column(5, 1, 3, 0, T.OAK_LOG),
    ...box(1, 4, 0, 5, 4, 0, T.OAK_LOG),
    [3, 3, -1, T.LANTERN],
  ];
  // Treppe nach unten: pro Schritt 1 nach vorne, 1 nach unten
  for (let k = 0; k <= 9; k++) {
    p.push(...clearBox(2, -k + 1, 1 + k, 3, -k + 3, 1 + k));
    if (k % 3 === 1) {
      p.push(...column(1, -k + 1, -k + 3, 1 + k, T.OAK_LOG), ...column(4, -k + 1, -k + 3, 1 + k, T.OAK_LOG));
      p.push(...box(1, -k + 4, 1 + k, 4, -k + 4, 1 + k, T.PLANKS));
    }
  }
  // Raum am Ende
  p.push(...clearBox(1, -8, 10, 4, -6, 13));
  p.push([2, -8, 13, T.CHEST], [3, -8, 13, T.CHEST], [1, -7, 11, T.LANTERN], [4, -7, 11, T.LANTERN]);
  return finalizeStructure(p, bx, by, bz, T.COBBLESTONE, 3);
}

// 15. Mesa-Ruine (11x10x11) - gestreifte Terrakotta-Säulen und Bögen
export function mesaRuin(bx: number, by: number, bz: number): BP[] {
  const stripe = [T.TERRACOTTA, T.ORANGE_TERRACOTTA, T.RED_TERRACOTTA, T.ORANGE_TERRACOTTA];
  const p: BP[] = [
    ...layer(0, 0, 0, 10, 10, T.TERRACOTTA),
    ...layer(0, 1, 1, 9, 9, T.RED_SAND),
  ];
  // Bogenreihe (z=1)
  [1, 5, 9].forEach((x) => {
    for (let y = 1; y <= 6; y++) p.push([x, y, 1, stripe[y % 4]]);
    p.push([x, 7, 1, T.RED_TERRACOTTA]);
  });
  p.push(...line(1, 7, 1, 9, 1, T.RED_TERRACOTTA));
  // Weitere Säulen verschieden hoch
  [[1, 9], [9, 9], [5, 5], [1, 5], [9, 5]].forEach(([x, z]) => {
    const h = 3 + Math.floor(rnd(x, 3, z) * 5);
    for (let y = 1; y <= h; y++) p.push([x, y, z, stripe[y % 4]]);
    p.push([x, h + 1, z, T.RED_TERRACOTTA]);
  });
  p.push([5, 1, 7, T.CHEST], [3, 1, 3, T.TERRACOTTA], [7, 1, 3, T.TERRACOTTA]);
  return finalizeStructure(p, bx, by, bz, T.TERRACOTTA, 5);
}

// 16. Festungs-Portalraum (11x8x11) - Steinziegel, Portalrahmen über Lava
export function endPortalFragment(bx: number, by: number, bz: number): BP[] {
  const stone = [T.STONE_BRICKS, T.STONE_BRICKS, T.MOSSY_STONE_BRICKS, T.CRACKED_STONE_BRICKS];
  const p: BP[] = [
    ...layerMix(0, 0, 0, 10, 10, stone),
    ...clearBox(1, 1, 1, 9, 6, 9),
    ...wallMix(1, 6, 0, 0, 10, 10, stone),
    ...layerMix(7, 0, 0, 10, 10, stone),
    ...clearBox(5, 1, 0, 5, 2, 0),
  ];
  // Portalrahmen 5x5 (ohne Ecken) auf erhöhter Plattform
  p.push(...layer(0, 3, 3, 7, 7, T.CHISELED_STONE_BRICKS));
  for (let i = 4; i <= 6; i++) {
    p.push([i, 1, 3, T.END_STONE_BRICKS], [i, 1, 7, T.END_STONE_BRICKS], [3, 1, i, T.END_STONE_BRICKS], [7, 1, i, T.END_STONE_BRICKS]);
  }
  // Lava unter dem Portal
  p.push(...layer(0, 4, 4, 6, 6, T.LAVA));
  p.push(...layer(-1, 4, 4, 6, 6, T.OBSIDIAN));
  p.push([5, 1, 5, T.CRYING_OBSIDIAN]);
  // Licht
  p.push([1, 4, 1, T.LANTERN], [9, 4, 1, T.LANTERN], [1, 4, 9, T.LANTERN], [9, 4, 9, T.LANTERN]);
  p.push([0, 3, 5, T.IRON_BARS], [10, 3, 5, T.IRON_BARS], [5, 3, 10, T.IRON_BARS]);
  return finalizeStructure(p, bx, by, bz, T.STONE_BRICKS, 3);
}

// 17. Riesenpilz-Haus (11x12x11) - hohler Stiel mit Tür, rote Kappe mit weissen Flecken
export function mushroomHollow(bx: number, by: number, bz: number): BP[] {
  const p: BP[] = [
    ...layer(0, 3, 3, 7, 7, T.MOSS_BLOCK),
    ...clearBox(4, 1, 4, 6, 7, 6),
    ...wall(1, 7, 3, 3, 7, 7, T.MUSHROOM_STEM),
  ];
  // Kappe: vier übereinander liegende Scheiben
  const caps: [number, number][] = [[8, 5.4], [9, 4.6], [10, 3.4], [11, 1.8]];
  caps.forEach(([y, r]) => {
    disc(y, 5, 5, r, [T.RED_MUSHROOM_BLOCK]).forEach(([x, yy, z]) => {
      p.push([x, yy, z, yy >= 9 && rnd(x, yy, z) < 0.13 ? T.WHITE_WOOL : T.RED_MUSHROOM_BLOCK]);
    });
  });
  // Tür, Fenster, Einrichtung
  p.push(...clearBox(5, 1, 3, 5, 2, 3));
  p.push([3, 3, 5, T.GLASS], [7, 3, 5, T.GLASS], [5, 3, 7, T.GLASS]);
  p.push([4, 1, 4, T.CHEST], [6, 1, 6, T.CRAFTING_TABLE], [5, 6, 5, T.LANTERN]);
  return finalizeStructure(p, bx, by, bz, T.MOSS_BLOCK, 3);
}

// 18. Friedhof (13x9) - Eisengitterzaun, Tor, Grabsteine, toter Baum
export function graveyard(bx: number, by: number, bz: number): BP[] {
  const p: BP[] = [
    ...layerMix(0, 0, 0, 12, 8, [T.GRASS, T.GRASS, T.COARSE_DIRT, T.PODZOL]),
    ...clearBox(0, 1, 0, 12, 7, 8),
  ];
  // Zaun
  wall(1, 2, 0, 0, 12, 8, T.AIR).forEach(([x, y, z]) => p.push([x, y, z, T.IRON_BARS]));
  [[0, 0], [12, 0], [0, 8], [12, 8], [4, 0], [8, 0]].forEach(([x, z]) => {
    p.push(...column(x, 1, 3, z, T.COBBLE_WALL), [x, 4, z, T.LANTERN]);
  });
  // Tor
  p.push(...clearBox(5, 1, 0, 7, 3, 0));
  // Gräber
  [2, 4, 6, 8, 10].forEach((x) => {
    [3, 6].forEach((z) => {
      const h = 1 + Math.floor(rnd(x, 1, z) * 3);
      for (let y = 1; y <= h; y++) p.push([x, y, z, y === h ? T.CRACKED_STONE_BRICKS : T.MOSSY_COBBLESTONE]);
      p.push([x, 0, z + 1, T.COARSE_DIRT], [x, 0, z + 2, T.COARSE_DIRT], [x, 1, z + 1, T.COARSE_DIRT]);
    });
  });
  // Toter Baum
  p.push(...column(11, 1, 6, 1, T.DARK_OAK_LOG), [10, 5, 1, T.DARK_OAK_LOG], [10, 6, 1, T.DARK_OAK_LOG], [9, 6, 1, T.DARK_OAK_LOG]);
  p.push([12, 4, 1, T.DARK_OAK_LOG]);
  return finalizeStructure(p, bx, by, bz, T.DIRT, 4);
}

// 19. Ozean-Ruine (11x9x11) - bemooste Steinziegel, zerfallen, unter Wasser
export function underwaterRuin(bx: number, by: number, bz: number): BP[] {
  const stone = [T.MOSSY_STONE_BRICKS, T.CRACKED_STONE_BRICKS, T.STONE_BRICKS, T.CHISELED_STONE_BRICKS, T.MOSSY_STONE_BRICKS];
  const p: BP[] = [
    ...box(0, 1, 0, 10, 8, 10, T.WATER),
    ...layerMix(0, 0, 0, 10, 10, stone),
  ];
  wall(1, 6, 0, 0, 10, 10, T.AIR).forEach(([x, y, z]) => {
    const keep = 1 - (y - 1) / 7;
    if (rnd(x, y, z) < keep) p.push([x, y, z, pick(x, y, z, stone)]);
  });
  // Säulen innen
  [[3, 3], [7, 3], [3, 7], [7, 7]].forEach(([x, z]) => {
    const h = 3 + Math.floor(rnd(x, 2, z) * 4);
    p.push(...column(x, 1, h, z, T.STONE_BRICKS));
  });
  // Eingang, Truhe, Innenmauer
  p.push(...box(4, 1, 0, 6, 3, 0, T.WATER));
  p.push([5, 1, 5, T.CHEST], [5, 1, 4, T.CHISELED_STONE_BRICKS]);
  p.push(...wall(1, 2, 4, 4, 6, 6, T.MOSSY_STONE_BRICKS), [5, 1, 5, T.CHEST]);
  return finalizeStructure(p, bx, by, bz, T.MOSSY_STONE_BRICKS, 4);
}

// 20. Monolith (5x15x5) - verjüngter Obelisk mit leuchtenden Runen & Amethyst
export function monolith(bx: number, by: number, bz: number): BP[] {
  const stone = [T.STONE_BRICKS, T.STONE_BRICKS, T.MOSSY_STONE_BRICKS, T.CRACKED_STONE_BRICKS];
  const p: BP[] = [
    ...layer(0, 0, 0, 4, 4, T.MOSSY_COBBLESTONE),
    ...layer(1, 0, 0, 4, 4, T.STONE_BRICKS),
    ...layerMix(2, 1, 1, 3, 3, stone),
  ];
  for (let y = 2; y <= 10; y++) {
    p.push(...boxMix(1, y, 1, 3, y, 3, y % 4 === 0 ? [T.CHISELED_STONE_BRICKS] : stone));
  }
  p.push(...layer(11, 1, 1, 3, 3, T.CHISELED_STONE_BRICKS));
  p.push(...column(2, 12, 13, 2, T.STONE_BRICKS));
  p.push([2, 14, 2, T.AMETHYST_CLUSTER]);
  // Leuchtrunen
  p.push([2, 6, 1, T.GLOWSTONE], [2, 6, 3, T.GLOWSTONE], [1, 6, 2, T.GLOWSTONE], [3, 6, 2, T.GLOWSTONE]);
  p.push([0, 2, 0, T.MOSSY_COBBLESTONE], [4, 2, 0, T.MOSSY_COBBLESTONE], [0, 2, 4, T.MOSSY_COBBLESTONE], [4, 2, 4, T.MOSSY_COBBLESTONE]);
  return finalizeStructure(p, bx, by, bz, T.STONE_BRICKS, 5);
}

// 21. Nether-Schrein (9x7x9) - Plattform, Seelenfeuer-Altar, Ruinen-Portal
export function netherShrine(bx: number, by: number, bz: number): BP[] {
  const brick = [T.NETHER_BRICKS, T.RED_NETHER_BRICKS, T.NETHER_BRICKS, T.BLACKSTONE];
  const p: BP[] = [
    ...layerMix(0, 0, 0, 8, 8, brick),
    // Altar
    ...layer(1, 3, 3, 5, 5, T.BLACKSTONE),
    [4, 1, 4, T.MAGMA], [4, 2, 4, T.SOUL_FIRE],
    ...clearBox(0, 1, 0, 8, 6, 7),
    ...layer(1, 3, 3, 5, 5, T.BLACKSTONE),
    [4, 1, 4, T.MAGMA], [4, 2, 4, T.SOUL_FIRE],
  ];
  // Eckpfeiler + Zaun
  [[0, 0], [8, 0], [0, 7], [8, 7]].forEach(([x, z]) => {
    p.push(...column(x, 1, 5, z, T.BLACKSTONE), [x, 6, z, T.GLOWSTONE]);
  });
  for (let x = 1; x <= 7; x++) p.push([x, 1, 0, T.NETHER_BRICK_FENCE]);
  for (let z = 1; z <= 6; z++) p.push([0, 1, z, T.NETHER_BRICK_FENCE], [8, 1, z, T.NETHER_BRICK_FENCE]);
  p.push([4, 1, 0, T.AIR]);
  // Ruinen-Portal (4x5) auf der Rückseite
  for (let y = 1; y <= 5; y++) {
    p.push([3, y, 8, rnd(3, y, 8) < 0.3 ? T.CRYING_OBSIDIAN : T.OBSIDIAN]);
    p.push([6, y, 8, rnd(6, y, 8) < 0.3 ? T.CRYING_OBSIDIAN : T.OBSIDIAN]);
  }
  p.push([4, 1, 8, T.OBSIDIAN], [5, 1, 8, T.OBSIDIAN], [4, 5, 8, T.OBSIDIAN], [5, 5, 8, T.CRYING_OBSIDIAN]);
  p.push([4, 1, 7, T.NETHERRACK], [5, 1, 7, T.MAGMA], [3, 1, 7, T.NETHERRACK]);
  return finalizeStructure(p, bx, by, bz, T.NETHER_BRICKS, 4);
}

// 22. Leuchtfeuer-Schrein (9x5x9) - klassische Beacon-Pyramide, freier Himmel
export function beaconShrine(bx: number, by: number, bz: number): BP[] {
  const p: BP[] = [
    ...clearBox(3, 5, 3, 5, 35, 5),
    ...layer(0, 0, 0, 8, 8, T.IRON_BLOCK),
    ...layer(1, 1, 1, 7, 7, T.GOLD_BLOCK),
    ...layer(2, 2, 2, 6, 6, T.DIAMOND_BLOCK),
    ...layer(3, 3, 3, 5, 5, T.EMERALD_BLOCK),
    [4, 4, 4, T.BEACON],
  ];
  // Obsidian-Wächter an den Ecken
  [[-1, -1], [9, -1], [-1, 9], [9, 9]].forEach(([x, z]) => {
    p.push(...column(x, 0, 3, z, T.OBSIDIAN), [x, 4, z, T.CRYING_OBSIDIAN], [x, 5, z, T.LANTERN]);
  });
  return finalizeStructure(p, bx, by, bz, T.STONE_BRICKS, 5);
}

// 23. Alte Bibliothek (13x12x9) - Regalreihen, Enchanting-Table mit Bücherring, Satteldach
export function ancientLibrary(bx: number, by: number, bz: number): BP[] {
  const wallStone = [T.STONE_BRICKS, T.MOSSY_STONE_BRICKS, T.STONE_BRICKS];
  const p: BP[] = [
    ...clearBox(-1, 1, -1, 13, 12, 9),
    ...layerMix(0, 0, 0, 12, 8, [T.PLANKS, T.DARK_OAK_PLANKS]),
    ...wallMix(1, 5, 0, 0, 12, 8, wallStone),
  ];
  // Holzpfeiler
  [0, 6, 12].forEach((x) => {
    p.push(...column(x, 1, 5, 0, T.OAK_LOG), ...column(x, 1, 5, 8, T.OAK_LOG));
  });
  p.push(...column(0, 1, 5, 4, T.OAK_LOG), ...column(12, 1, 5, 4, T.OAK_LOG));
  // Dach (Firstrichtung entlang x)
  p.push(...layer(6, -1, -1, 13, 9, T.DARK_OAK_PLANKS));
  p.push(...layer(7, -1, 0, 13, 8, T.SPRUCE_PLANKS));
  p.push(...layer(8, -1, 1, 13, 7, T.SPRUCE_PLANKS));
  p.push(...layer(9, -1, 2, 13, 6, T.DARK_OAK_PLANKS));
  p.push(...layer(10, -1, 3, 13, 5, T.DARK_OAK_PLANKS));
  p.push(...layer(11, -1, 4, 13, 4, T.DARK_OAK_PLANKS));
  // Eingang & Fenster
  p.push(...clearBox(6, 1, 0, 6, 2, 0), [6, 3, -1, T.LANTERN]);
  [3, 9].forEach((x) => p.push([x, 3, 0, T.GLASS], [x, 3, 8, T.GLASS]));
  p.push([0, 3, 2, T.GLASS], [0, 3, 6, T.GLASS], [12, 3, 2, T.GLASS], [12, 3, 6, T.GLASS]);
  // Wandregale (Lücke am Eingang)
  for (let x = 1; x <= 11; x++) {
    for (let y = 1; y <= 3; y++) {
      if (x < 5 || x > 7) p.push([x, y, 1, T.BOOKSHELF]);
      p.push([x, y, 7, T.BOOKSHELF]);
    }
  }
  // Freistehende Regalblöcke
  [2, 3, 9, 10].forEach((x) => {
    for (let y = 1; y <= 3; y++) p.push([x, y, 4, T.BOOKSHELF]);
  });
  // Zaubertisch mit Bücherring im Abstand 2
  p.push([6, 1, 4, T.ENCHANTING_TABLE]);
  p.push([4, 1, 4, T.BOOKSHELF], [8, 1, 4, T.BOOKSHELF], [4, 2, 4, T.BOOKSHELF], [8, 2, 4, T.BOOKSHELF]);
  p.push([6, 1, 2, T.BOOKSHELF], [6, 1, 6, T.BOOKSHELF], [5, 1, 2, T.BOOKSHELF], [7, 1, 2, T.BOOKSHELF]);
  // Truhen, Werkbank, Licht
  p.push([1, 1, 4, T.CHEST], [11, 1, 4, T.CHEST], [1, 1, 2, T.CRAFTING_TABLE]);
  [[3, 2], [9, 2], [3, 6], [9, 6], [6, 4]].forEach(([x, z]) => p.push([x, 5, z, T.LANTERN]));
  return finalizeStructure(p, bx, by, bz, T.COBBLESTONE, 5);
}

// 24. Ozean-Monument (33x33x27) - Ecktürme, Torbögen, Haupthalle, Turmspitze, Wächter-Kammer mit Gold
export function oceanMonument(bx: number, by: number, bz: number): BP[] {
  const S = 32;
  const bricks = [T.PRISMARINE_BRICKS, T.PRISMARINE_BRICKS, T.PRISMARINE_BRICKS, T.PRISMARINE];
  const p: BP[] = [];

  // ── Ebene 1: Sockel (y 1..8), innen geflutet ──
  p.push(...box(1, 1, 1, S - 1, 8, S - 1, T.WATER));
  p.push(...layer(0, 0, 0, S, S, T.PRISMARINE));
  p.push(...layer(0, 10, 10, 22, 22, T.DARK_PRISMARINE));
  p.push(...wall(0, 0, 0, 0, S, S, T.DARK_PRISMARINE));
  p.push(...wallMix(1, 8, 0, 0, S, S, bricks));
  p.push(...wall(1, 1, 0, 0, S, S, T.DARK_PRISMARINE), ...wall(8, 8, 0, 0, S, S, T.DARK_PRISMARINE));
  // Dach von Ebene 1 mit Hof-Öffnung
  p.push(...layer(9, 0, 0, S, S, T.PRISMARINE));
  p.push(...box(10, 9, 10, 22, 9, 22, T.WATER));
  p.push(...wall(10, 10, 0, 0, S, S, T.PRISMARINE_BRICKS)); // Brüstung

  // Wandpfeiler mit Seelaternen
  [4, 10, 22, 28].forEach((t) => {
    for (let y = 1; y <= 8; y++) {
      p.push([t, y, 0, T.DARK_PRISMARINE], [t, y, S, T.DARK_PRISMARINE], [0, y, t, T.DARK_PRISMARINE], [S, y, t, T.DARK_PRISMARINE]);
    }
    p.push([t, 5, 0, T.SEA_LANTERN], [t, 5, S, T.SEA_LANTERN], [0, 5, t, T.SEA_LANTERN], [S, 5, t, T.SEA_LANTERN]);
  });

  // Tore (5 breit, 5 hoch) in der Mitte jeder Seite
  p.push(...box(14, 1, 0, 18, 5, 0, T.WATER), ...box(14, 1, S, 18, 5, S, T.WATER));
  p.push(...box(0, 1, 14, 0, 5, 18, T.WATER), ...box(S, 1, 14, S, 5, 18, T.WATER));
  p.push(...box(13, 6, 0, 19, 6, 0, T.DARK_PRISMARINE), ...box(13, 6, S, 19, 6, S, T.DARK_PRISMARINE));
  p.push(...box(0, 6, 13, 0, 6, 19, T.DARK_PRISMARINE), ...box(S, 6, 13, S, 6, 19, T.DARK_PRISMARINE));
  [[13, 0], [19, 0], [13, S], [19, S], [0, 13], [0, 19], [S, 13], [S, 19]].forEach(([x, z]) => {
    p.push([x, 3, z, T.SEA_LANTERN]);
  });

  // Ecktürme (7x7, bis y=13) mit leuchtender Spitze
  [[0, 0], [S - 6, 0], [0, S - 6], [S - 6, S - 6]].forEach(([x0, z0]) => {
    p.push(...wallMix(9, 13, x0, z0, x0 + 6, z0 + 6, bricks));
    [[x0, z0], [x0 + 6, z0], [x0, z0 + 6], [x0 + 6, z0 + 6]].forEach(([x, z]) => {
      p.push(...column(x, 1, 13, z, T.DARK_PRISMARINE));
    });
    p.push(...layer(14, x0, z0, x0 + 6, z0 + 6, T.DARK_PRISMARINE));
    p.push(...layer(15, x0 + 2, z0 + 2, x0 + 4, z0 + 4, T.PRISMARINE_BRICKS));
    p.push([x0 + 3, 16, z0 + 3, T.SEA_LANTERN]);
    p.push([x0 + 3, 11, z0, T.SEA_LANTERN], [x0 + 3, 11, z0 + 6, T.SEA_LANTERN], [x0, 11, z0 + 3, T.SEA_LANTERN], [x0 + 6, 11, z0 + 3, T.SEA_LANTERN]);
  });

  // ── Wächter-Kammer im Hof (dunkler Kern mit Goldschatz) ──
  p.push(...box(12, 1, 12, 19, 8, 19, T.DARK_PRISMARINE, true));
  p.push(...box(15, 2, 12, 16, 4, 12, T.WATER)); // Eingang
  p.push(...layer(2, 13, 13, 18, 18, T.SPONGE_WET));
  p.push(...box(15, 2, 15, 16, 3, 16, T.GOLD_BLOCK));
  [[13, 13], [18, 13], [13, 18], [18, 18]].forEach(([x, z]) => p.push([x, 3, z, T.SEA_LANTERN], [x, 7, z, T.SEA_LANTERN]));
  [[12, 12], [19, 12], [12, 19], [19, 19]].forEach(([x, z]) => p.push([x, 4, z, T.SEA_LANTERN]));

  // ── Ebene 2: Haupthalle (17x17, y 10..17) ──
  p.push(...wallMix(10, 17, 8, 8, 24, 24, bricks));
  p.push(...wall(10, 10, 8, 8, 24, 24, T.DARK_PRISMARINE), ...wall(17, 17, 8, 8, 24, 24, T.DARK_PRISMARINE));
  p.push(...layer(18, 7, 7, 25, 25, T.PRISMARINE_BRICKS));
  p.push(...box(13, 18, 13, 19, 18, 19, T.WATER)); // Öffnung zur Spitze
  // Eingänge der Halle (3 breit)
  p.push(...box(15, 10, 8, 17, 13, 8, T.WATER), ...box(15, 10, 24, 17, 13, 24, T.WATER));
  p.push(...box(8, 10, 15, 8, 13, 17, T.WATER), ...box(24, 10, 15, 24, 13, 17, T.WATER));
  // Seelaternen-Fenster
  [12, 20].forEach((t) => {
    p.push([t, 14, 8, T.SEA_LANTERN], [t, 14, 24, T.SEA_LANTERN], [8, 14, t, T.SEA_LANTERN], [24, 14, t, T.SEA_LANTERN]);
  });
  // Eckpfeiler der Halle
  [[8, 8], [24, 8], [8, 24], [24, 24]].forEach(([x, z]) => {
    p.push(...column(x, 10, 17, z, T.DARK_PRISMARINE), [x, 18, z, T.SEA_LANTERN]);
  });

  // ── Ebene 3: Turmspitze (9x9, y 19..26) ──
  p.push(...wallMix(19, 22, 12, 12, 20, 20, bricks));
  p.push(...wall(19, 19, 12, 12, 20, 20, T.DARK_PRISMARINE));
  p.push(...layer(23, 11, 11, 21, 21, T.DARK_PRISMARINE));
  p.push(...layer(24, 13, 13, 19, 19, T.PRISMARINE_BRICKS));
  p.push(...layer(25, 15, 15, 17, 17, T.DARK_PRISMARINE));
  p.push([16, 26, 16, T.SEA_LANTERN]);
  [[12, 12], [20, 12], [12, 20], [20, 20]].forEach(([x, z]) => p.push(...column(x, 19, 22, z, T.DARK_PRISMARINE), [x, 24, z, T.SEA_LANTERN]));
  p.push([16, 21, 12, T.SEA_LANTERN], [16, 21, 20, T.SEA_LANTERN], [12, 21, 16, T.SEA_LANTERN], [20, 21, 16, T.SEA_LANTERN]);
  p.push([16, 20, 16, T.CHEST]);

  return finalizeStructure(p, bx, by, bz, T.PRISMARINE, 4);
}

// 25. Außenposten-Wachturm (7x24x7) - Holzgerüst, Aussichtsplattform mit Geländer
export function outpostTower(bx: number, by: number, bz: number): BP[] {
  const p: BP[] = [
    ...layerMix(0, -1, -1, 6, 6, [T.COBBLESTONE, T.MOSSY_COBBLESTONE, T.COBBLESTONE]),
    ...clearBox(1, 1, 1, 4, 23, 4),
  ];
  // Eckpfeiler (Eichenstämme, alle 4 Blöcke dunkel abgesetzt)
  [[0, 0], [5, 0], [0, 5], [5, 5]].forEach(([x, z]) => {
    for (let y = 1; y <= 18; y++) p.push([x, y, z, y % 4 === 0 ? T.DARK_OAK_LOG : T.OAK_LOG]);
  });
  // Unterer Raum (geschlossen)
  p.push(...wall(1, 5, 0, 0, 5, 5, T.SPRUCE_PLANKS));
  [[0, 0], [5, 0], [0, 5], [5, 5]].forEach(([x, z]) => p.push(...column(x, 1, 5, z, T.OAK_LOG)));
  p.push(...clearBox(2, 1, 0, 2, 2, 0), [2, 3, -1, T.LANTERN]);
  p.push([0, 3, 2, T.GLASS], [5, 3, 3, T.GLASS], [3, 3, 5, T.GLASS]);
  // Zwischenböden
  [6, 12].forEach((y) => {
    p.push(...layer(y, 0, 0, 5, 5, T.PLANKS));
    p.push(...clearBox(1, y, 1, 2, y, 2));
    p.push(...wall(y, y, 0, 0, 5, 5, T.DARK_OAK_LOG));
  });
  // Mittelteil offen mit Querstreben und Zaun
  for (let y = 7; y <= 11; y++) {
    [[1, 0], [4, 0], [1, 5], [4, 5], [0, 1], [0, 4], [5, 1], [5, 4]].forEach(([x, z]) => {
      if (y % 2 === 1) p.push([x, y, z, T.OAK_FENCE_BLOCK]);
    });
  }
  for (let y = 13; y <= 17; y++) {
    [[2, 0], [3, 0], [2, 5], [3, 5], [0, 2], [0, 3], [5, 2], [5, 3]].forEach(([x, z]) => p.push([x, y, z, T.OAK_FENCE_BLOCK]));
  }
  // Aussichtsplattform (größer)
  p.push(...layer(18, -2, -2, 7, 7, T.DARK_OAK_PLANKS));
  p.push(...clearBox(1, 18, 1, 2, 18, 2));
  wall(19, 19, -2, -2, 7, 7, T.AIR).forEach(([x, y, z]) => p.push([x, y, z, T.OAK_FENCE_BLOCK]));
  [[-2, -2], [7, -2], [-2, 7], [7, 7]].forEach(([x, z]) => p.push(...column(x, 19, 22, z, T.DARK_OAK_LOG)));
  // Dach
  p.push(...layer(23, -3, -3, 8, 8, T.DARK_OAK_PLANKS));
  p.push(...layer(24, -1, -1, 6, 6, T.SPRUCE_PLANKS));
  p.push([2, 22, 2, T.LANTERN], [3, 22, 3, T.LANTERN], [3, 19, 3, T.CHEST]);
  return finalizeStructure(p, bx, by, bz, T.COBBLESTONE, 6);
}

export type StructureKey =
  | 'OAK_HOUSE' | 'STONE_TOWER' | 'DESERT_PYRAMID' | 'DESERT_WELL' | 'DUNGEON'
  | 'TAIGA_CABIN' | 'JUNGLE_TEMPLE' | 'SWAMP_HUT' | 'VILLAGE_WELL' | 'STONE_CIRCLE'
  | 'RUINED_TOWER' | 'IGLOO' | 'BLACKSTONE_FORT' | 'MINE_ENTRANCE' | 'MESA_RUIN'
  | 'END_PORTAL_FRAG' | 'MUSHROOM_HOLLOW' | 'GRAVEYARD' | 'UNDERWATER_RUIN' | 'MONOLITH'
  | 'NETHER_SHRINE' | 'BEACON_SHRINE' | 'ANCIENT_LIBRARY' | 'OCEAN_MONUMENT' | 'OUTPOST_TOWER';

export const STRUCTURE_GENERATORS: Record<StructureKey, (bx: number, by: number, bz: number) => BP[]> = {
  OAK_HOUSE: oakHouse,
  STONE_TOWER: stoneTower,
  DESERT_PYRAMID: desertPyramid,
  DESERT_WELL: desertWell,
  DUNGEON: dungeon,
  TAIGA_CABIN: taigaCabin,
  JUNGLE_TEMPLE: jungleTemple,
  SWAMP_HUT: swampHut,
  VILLAGE_WELL: villageWell,
  STONE_CIRCLE: stoneCircle,
  RUINED_TOWER: ruinedTower,
  IGLOO: igloo,
  BLACKSTONE_FORT: blackstonefort,
  MINE_ENTRANCE: mineEntrance,
  MESA_RUIN: mesaRuin,
  END_PORTAL_FRAG: endPortalFragment,
  MUSHROOM_HOLLOW: mushroomHollow,
  GRAVEYARD: graveyard,
  UNDERWATER_RUIN: underwaterRuin,
  MONOLITH: monolith,
  NETHER_SHRINE: netherShrine,
  BEACON_SHRINE: beaconShrine,
  ANCIENT_LIBRARY: ancientLibrary,
  OCEAN_MONUMENT: oceanMonument,
  OUTPOST_TOWER: outpostTower,
};
