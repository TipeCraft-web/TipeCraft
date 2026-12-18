import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import PlayerAvatar from './PlayerAvatar';
import type { ArmorSlots } from './inventoryModel';

export interface RemotePlayerSnapshot {
  playerId: string;
  username: string;
  isAdmin: boolean;
  isVip?: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  mode?: 'CREATIVE' | 'SURVIVAL';
  armor?: ArmorSlots;
  pitch?: number;
  swing?: number;
  held?: number;
}

export default function RemotePlayerAvatar({ player }: { player: RemotePlayerSnapshot }) {
  const groupRef = useRef<THREE.Group>(null);
  const target = useRef(new THREE.Vector3(player.x, player.y, player.z));
  const targetYaw = useRef(player.yaw);
  const initialized = useRef(false);
  const hitUntil = useRef(0);
  const flashing = useRef(false);

  // Treffer-Feedback: rotes Aufblitzen + kurzes Wackeln
  useEffect(() => {
    const onHit = (event: Event) => {
      const detail = (event as CustomEvent<{ playerId: string }>).detail;
      if (detail?.playerId === player.playerId) hitUntil.current = performance.now() + 280;
    };
    window.addEventListener('tipecraft-player-hit', onHit);
    return () => window.removeEventListener('tipecraft-player-hit', onHit);
  }, [player.playerId]);

  const initialPosition = useMemo(
    () => [player.x, player.y, player.z] as [number, number, number],
    [],
  );

  const lowerName = player.username.toLocaleLowerCase('en');
  const isAdmin = player.isAdmin || lowerName === 'tipecraft';
  const isTonizeit = lowerName === 'tonizeit';
  const isVip = Boolean(player.isVip);
  const isSpecial = isAdmin || isTonizeit || isVip;

  target.current.set(player.x, player.y, player.z);
  targetYaw.current = player.yaw;

  useFrame((_, delta) => {
    const group = groupRef.current;
    if (!group) return;
    if (!initialized.current) {
      group.position.copy(target.current);
      group.rotation.y = targetYaw.current;
      initialized.current = true;
      return;
    }

    const hitActive = performance.now() < hitUntil.current;
    if (hitActive !== flashing.current) {
      flashing.current = hitActive;
      group.traverse(obj => {
        const mat = (obj as THREE.Mesh).material;
        if (mat instanceof THREE.MeshStandardMaterial) mat.emissive.set(hitActive ? 0xaa0000 : 0x000000);
      });
    }
    group.rotation.z = hitActive ? Math.sin(performance.now() * 0.06) * 0.12 : 0;

    const blend = 1 - Math.exp(-delta * 14);
    group.position.lerp(target.current, blend);
    const yawDelta = Math.atan2(
      Math.sin(targetYaw.current - group.rotation.y),
      Math.cos(targetYaw.current - group.rotation.y),
    );
    group.rotation.y += yawDelta * blend;
  });

  return (
    <group ref={groupRef} position={initialPosition}>
      <PlayerAvatar visible remote armorSlots={player.armor} pitch={player.pitch} swingSignal={player.swing} heldType={player.held} />
      <Html position={[0, 2.2, 0]} center distanceFactor={12} style={{ pointerEvents: 'none' }}>
        <span style={{
          display: 'block', width: 'max-content',
          padding: isSpecial ? '4px 9px' : '3px 7px',
          color: '#fff', background: 'rgba(0, 0, 0, 0.38)',
          font: `${isSpecial ? '700 16px' : 'bold 12px'} "Courier New", monospace`,
          whiteSpace: 'nowrap',
          textShadow: '1px 1px 2px #000',
        }}>
          {isAdmin ? (
            <>
              <span style={{ color: '#FFD700' }}>♚ </span>
              <span style={{ color: '#00AA00' }}>{player.username}</span>
              <span style={{ color: '#FFD700' }}> ♚ ADMIN</span>
            </>
          ) : isTonizeit ? (
            <>
              <span style={{ color: '#3399FF' }}>♚ </span>
              <span style={{ color: '#3399FF' }}>{player.username}</span>
              <span style={{ color: '#3399FF' }}> ♚ </span>
              <span style={{ color: '#FFD700' }}>VIP</span>
            </>
          ) : isVip ? (
            <>
              <span style={{ color: '#FFD700' }}>♚ </span>
              <span style={{ color: '#00AA00' }}>{player.username}</span>
              <span style={{ color: '#FFD700' }}> ♚ </span>
              <span style={{ color: '#FFD700' }}>VIP</span>
            </>
          ) : (
            player.username
          )}
        </span>
      </Html>
    </group>
  );
}
