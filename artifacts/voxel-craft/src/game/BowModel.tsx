import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const HALF = 0.34;        // halbe Bogenlänge
const SEGMENTS = 16;      // Segmente pro Bogenhälfte-Kurve (gesamt)
const BRACE = 0.075;      // Griff liegt so weit vor der Sehne
const DRAW = 0.36;        // maximaler Auszug

interface BowModelProps {
  /** 0 … 1 Spannstärke */
  chargeRef: React.MutableRefObject<number>;
  /** performance.now() des letzten Abschusses */
  releasedAtRef: React.MutableRefObject<number>;
  /** liegt ein Pfeil an? */
  hasArrowRef: React.MutableRefObject<boolean>;
}

function placeSegment(mesh: THREE.Mesh, ay: number, az: number, by: number, bz: number) {
  const dy = by - ay, dz = bz - az;
  const len = Math.hypot(dy, dz);
  mesh.position.set(0, (ay + by) / 2, (az + bz) / 2);
  mesh.scale.set(1, Math.max(0.0001, len), 1);
  mesh.rotation.set(Math.atan2(dz, dy), 0, 0);
}

/**
 * 3D-Bogen: biegbare Wurfarme, Sehne die mit nach hinten wandert, aufgelegter Pfeil,
 * ziehende Hand und Sehnen-Nachschwingen nach dem Abschuss.
 */
export default function BowModel({ chargeRef, releasedAtRef, hasArrowRef }: BowModelProps) {
  const limbRefs = useRef<(THREE.Mesh | null)[]>([]);
  const stringTop = useRef<THREE.Mesh>(null);
  const stringBottom = useRef<THREE.Mesh>(null);
  const arrowRef = useRef<THREE.Group>(null);
  const handRef = useRef<THREE.Group>(null);
  const gripRef = useRef<THREE.Mesh>(null);

  const limbMat = useMemo(() => [
    new THREE.MeshLambertMaterial({ color: '#8a5a2b' }),
    new THREE.MeshLambertMaterial({ color: '#a2713a' }),
  ], []);
  const stringMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#f3eee1' }), []);
  const boxGeo = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);

  useFrame(() => {
    const charge = THREE.MathUtils.clamp(chargeRef.current, 0, 1);
    const ease = charge * charge * (3 - 2 * charge);
    const t = (performance.now() - releasedAtRef.current) / 1000;
    const recoil = t >= 0 && t < 0.35 ? Math.sin(t * 75) * Math.exp(-t * 13) : 0;

    // Wurfarme biegen sich beim Spannen nach hinten
    const tipBack = ease * 0.09 + recoil * 0.035;
    const zAt = (u: number) => -BRACE * (1 - u * u) + tipBack * u * u;
    for (let i = 0; i < SEGMENTS; i++) {
      const mesh = limbRefs.current[i];
      if (!mesh) continue;
      const u0 = -1 + (2 * i) / SEGMENTS, u1 = -1 + (2 * (i + 1)) / SEGMENTS;
      placeSegment(mesh, u0 * HALF, zAt(u0), u1 * HALF, zAt(u1));
      // zur Mitte dicker, zu den Spitzen dünner
      const mid = Math.abs((u0 + u1) / 2);
      const thick = 0.034 - mid * 0.014;
      mesh.scale.x = thick;
      mesh.scale.z = thick * 1.2;
    }
    if (gripRef.current) gripRef.current.position.z = zAt(0);

    // Sehne
    const tipZ = zAt(1);
    const pull = ease * DRAW - recoil * 0.03;
    if (stringTop.current) placeSegment(stringTop.current, HALF, tipZ, 0, pull);
    if (stringBottom.current) placeSegment(stringBottom.current, 0, pull, -HALF, tipZ);
    for (const s of [stringTop.current, stringBottom.current]) {
      if (s) { s.scale.x = 0.008; s.scale.z = 0.008; }
    }

    // Pfeil + ziehende Hand
    const drawing = charge > 0.02;
    if (arrowRef.current) {
      arrowRef.current.visible = drawing && hasArrowRef.current;
      arrowRef.current.position.set(0, 0, pull);
    }
    if (handRef.current) {
      handRef.current.visible = drawing;
      handRef.current.position.set(0.01, -0.01, pull + 0.02);
    }
  });

  return (
    <group>
      {Array.from({ length: SEGMENTS }, (_, i) => (
        <mesh
          key={i}
          ref={el => { limbRefs.current[i] = el; }}
          geometry={boxGeo}
          material={limbMat[i % 2]}
        />
      ))}
      <mesh ref={gripRef} geometry={boxGeo} scale={[0.05, 0.11, 0.055]}>
        <meshLambertMaterial color="#4a2f1a" />
      </mesh>
      <mesh ref={stringTop} geometry={boxGeo} material={stringMat} />
      <mesh ref={stringBottom} geometry={boxGeo} material={stringMat} />

      {/* aufgelegter Pfeil: Spitze zeigt nach vorn (-Z) */}
      <group ref={arrowRef} visible={false}>
        <mesh geometry={boxGeo} position={[0, 0, -0.3]} scale={[0.014, 0.014, 0.62]}>
          <meshLambertMaterial color="#a07a4a" />
        </mesh>
        <mesh geometry={boxGeo} position={[0, 0, -0.63]} scale={[0.03, 0.03, 0.06]}>
          <meshLambertMaterial color="#c4c8cc" />
        </mesh>
        <mesh geometry={boxGeo} position={[0, 0.018, -0.0]} scale={[0.004, 0.04, 0.08]}>
          <meshBasicMaterial color="#f1f1f1" />
        </mesh>
        <mesh geometry={boxGeo} position={[0.018, 0, -0.0]} scale={[0.04, 0.004, 0.08]}>
          <meshBasicMaterial color="#d8392f" />
        </mesh>
      </group>

      {/* ziehende Hand + Unterarm (Richtung Spieler = +Z) */}
      <group ref={handRef} visible={false}>
        <mesh geometry={boxGeo} scale={[0.07, 0.07, 0.07]}>
          <meshLambertMaterial color="#b9855c" />
        </mesh>
        <mesh geometry={boxGeo} position={[-0.015, -0.07, 0.32]} rotation={[0.3, 0, 0.04]} scale={[0.075, 0.075, 0.6]}>
          <meshLambertMaterial color="#b9855c" />
        </mesh>
      </group>
    </group>
  );
}
