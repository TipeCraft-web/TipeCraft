import { useEffect, useState } from 'react';
import * as THREE from 'three';
import type { BlockType } from './blocks';
// `FALLBACK_ITEM_ICONS` muss in itemIcons.ts mit `export` versehen sein.
import { itemTextureUrl, generatedItemArtUrl, FALLBACK_ITEM_ICONS } from './itemIcons';

const textureCache = new Map<BlockType, THREE.Texture>();
const geometryCache = new Map<BlockType, THREE.BufferGeometry>();
const materialCache = new Map<string, THREE.Material>();
const listeners = new Map<BlockType, Set<() => void>>();

const ITEM_DEPTH = 1 / 16; // Minecraft: Items sind 1 Pixel dick (bei 16 px Breite)

function getSources(type: BlockType): string[] {
  const out: string[] = [];
  const png = itemTextureUrl(type);
  if (png) out.push(png);
  const art = generatedItemArtUrl(type);
  if (art) out.push(art);
  const fallback = FALLBACK_ITEM_ICONS.get(type);
  if (fallback) out.push(fallback.slice(5, -2)); // url("...") entfernen
  return out;
}

/**
 * Baut wie Minecraft ein extrudiertes Item: jedes nicht-transparente Pixel
 * bekommt Vorder-/Rückseite, Seitenflächen nur an transparenten Nachbarn.
 * Einheitsgröße 1×1, zentriert – Skalierung über mesh.scale.
 */
function buildExtrudedGeometry(img: HTMLImageElement): THREE.BufferGeometry | null {
  const natural = img.naturalWidth || img.width || 16;
  const n = THREE.MathUtils.clamp(natural, 8, 32);
  const canvas = document.createElement('canvas');
  canvas.width = n; canvas.height = n;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, n, n);
  let alpha: Uint8ClampedArray;
  try { alpha = ctx.getImageData(0, 0, n, n).data; } catch { return null; }

  const solid = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < n && y < n && alpha[(y * n + x) * 4 + 3] > 127;

  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  const h = ITEM_DEPTH / 2;
  const quad = (
    a: [number, number, number], b: [number, number, number],
    c: [number, number, number], d: [number, number, number],
    normal: [number, number, number], u: number, v: number,
  ) => {
    // zwei Dreiecke a-b-c, a-c-d
    for (const p of [a, b, c, a, c, d]) {
      pos.push(p[0], p[1], p[2]);
      nor.push(normal[0], normal[1], normal[2]);
      uv.push(u, v);
    }
  };

  for (let py = 0; py < n; py++) {
    for (let px = 0; px < n; px++) {
      if (!solid(px, py)) continue;
      const x0 = px / n - 0.5, x1 = (px + 1) / n - 0.5;
      const y1 = 0.5 - py / n, y0 = 0.5 - (py + 1) / n;
      const u = (px + 0.5) / n, v = 1 - (py + 0.5) / n;
      quad([x0, y0, h], [x1, y0, h], [x1, y1, h], [x0, y1, h], [0, 0, 1], u, v);
      quad([x1, y0, -h], [x0, y0, -h], [x0, y1, -h], [x1, y1, -h], [0, 0, -1], u, v);
      if (!solid(px - 1, py)) quad([x0, y0, -h], [x0, y0, h], [x0, y1, h], [x0, y1, -h], [-1, 0, 0], u, v);
      if (!solid(px + 1, py)) quad([x1, y0, h], [x1, y0, -h], [x1, y1, -h], [x1, y1, h], [1, 0, 0], u, v);
      if (!solid(px, py - 1)) quad([x0, y1, h], [x1, y1, h], [x1, y1, -h], [x0, y1, -h], [0, 1, 0], u, v);
      if (!solid(px, py + 1)) quad([x0, y0, -h], [x1, y0, -h], [x1, y0, h], [x0, y0, h], [0, -1, 0], u, v);
    }
  }
  if (pos.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeBoundingSphere();
  return geo;
}

export function getItemSpriteTexture(type: BlockType): THREE.Texture {
  const hit = textureCache.get(type);
  if (hit) return hit;
  const tex = new THREE.Texture();
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  const sources = getSources(type);
  const tryLoad = (i: number) => {
    if (i >= sources.length) return;
    const img = new Image();
    img.width = 64; img.height = 64; // SVGs ohne width/height
    img.onload = () => {
      tex.image = img;
      tex.needsUpdate = true;
      const geo = buildExtrudedGeometry(img);
      if (geo) geometryCache.set(type, geo);
      listeners.get(type)?.forEach(fn => fn());
    };
    img.onerror = () => tryLoad(i + 1);
    img.src = sources[i];
  };
  tryLoad(0);
  textureCache.set(type, tex);
  return tex;
}

/** Geteiltes Material pro Item – wird bewusst nie disposed (Cache). */
export function getItemMaterial(type: BlockType, unlit = false): THREE.Material {
  const key = `${type}:${unlit ? 1 : 0}`;
  const hit = materialCache.get(key);
  if (hit) return hit;
  const opts = { map: getItemSpriteTexture(type), transparent: false, alphaTest: 0.5, side: THREE.FrontSide };
  const mat = unlit ? new THREE.MeshBasicMaterial(opts) : new THREE.MeshLambertMaterial(opts);
  materialCache.set(key, mat);
  return mat;
}

/** Liefert die extrudierte Geometrie; rendert neu, sobald die Textur geladen ist. */
export function useItemGeometry(type: BlockType): THREE.BufferGeometry | null {
  const [, force] = useState(0);
  useEffect(() => {
    getItemSpriteTexture(type); // Laden anstoßen
    let set = listeners.get(type);
    if (!set) { set = new Set(); listeners.set(type, set); }
    const fn = () => force(v => v + 1);
    set.add(fn);
    if (geometryCache.has(type)) fn();
    return () => { set!.delete(fn); };
  }, [type]);
  return geometryCache.get(type) ?? null;
}

interface ItemSpriteProps {
  type: BlockType;
  size?: number;
  unlit?: boolean;
  /** nur aus Kompatibilitätsgründen vorhanden */
  layers?: number;
  thickness?: number;
}

/** Extrudiertes Item (1 Pixel dick) wie in Minecraft – für Drops und die Hand. */
export function ItemSprite({ type, size = 0.4, unlit = false }: ItemSpriteProps) {
  const geometry = useItemGeometry(type);
  if (!geometry) return null;
  return (
    <mesh geometry={geometry} material={getItemMaterial(type, unlit)} scale={size} />
  );
}
