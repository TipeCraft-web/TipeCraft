import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { BlockType } from './blocks';
// In der Icon-Datei muss `FALLBACK_ITEM_ICONS` mit `export` versehen werden. Pfad ggf. anpassen.
import { itemTextureUrl, FALLBACK_ITEM_ICONS } from './itemIcons';

const cache = new Map<BlockType, THREE.Texture>();

function getSources(type: BlockType): string[] {
  const out: string[] = [];
  const png = itemTextureUrl(type);
  if (png) out.push(png);
  const fallback = FALLBACK_ITEM_ICONS.get(type);
  if (fallback) out.push(fallback.slice(5, -2)); // url("...") entfernen
  return out;
}

export function getItemSpriteTexture(type: BlockType): THREE.Texture {
  const hit = cache.get(type);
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
    img.onload = () => { tex.image = img; tex.needsUpdate = true; };
    img.onerror = () => tryLoad(i + 1);
    img.src = sources[i];
  };
  tryLoad(0);
  cache.set(type, tex);
  return tex;
}

interface ItemSpriteProps {
  type: BlockType;
  size?: number;
  layers?: number;
  thickness?: number;
  unlit?: boolean;
}

/** Flaches Item mit Dicke (gestapelte Ebenen), wie Items in Minecraft. */
export function ItemSprite({ type, size = 0.4, layers = 5, thickness = 0.05, unlit = false }: ItemSpriteProps) {
  const map = useMemo(() => getItemSpriteTexture(type), [type]);
  const geo = useMemo(() => new THREE.PlaneGeometry(size, size), [size]);
  const mat = useMemo(() => {
    const opts = { map, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide };
    return unlit ? new THREE.MeshBasicMaterial(opts) : new THREE.MeshLambertMaterial(opts);
  }, [map, unlit]);
  useEffect(() => () => { geo.dispose(); mat.dispose(); }, [geo, mat]);
  return (
    <group>
      {Array.from({ length: layers }, (_, i) => (
        <mesh
          key={i}
          geometry={geo}
          material={mat}
          position={[0, 0, (i / (layers - 1) - 0.5) * thickness]}
        />
      ))}
    </group>
  );
}
