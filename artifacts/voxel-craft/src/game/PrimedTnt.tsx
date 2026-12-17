import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import { usePrimedTnt, type Primed } from './tnt';

/** Blinkender, anschwellender Würfel während der Zündzeit */
function TntEntity({ tnt }: { tnt: Primed }) {
  const mesh = useRef<THREE.Mesh>(null);
  const material = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(() => {
    const left = Math.max(0, tnt.until - performance.now());
    material.current?.color.set(Math.floor(left / 200) % 2 ? '#ffffff' : '#c0392b');
    mesh.current?.scale.setScalar(left < 400 ? 1 + (400 - left) / 1600 : 1);
  });
  return (
    <mesh ref={mesh} position={[tnt.x + 0.5, tnt.y + 0.5, tnt.z + 0.5]}>
      <boxGeometry args={[0.98, 0.98, 0.98]} />
      <meshBasicMaterial ref={material} />
    </mesh>
  );
}

export default function PrimedTntLayer() {
  return <>{usePrimedTnt().map(t => <TntEntity key={t.id} tnt={t} />)}</>;
}
