import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import PlayerAvatar from './PlayerAvatar';

export interface RemotePlayerSnapshot {
  playerId: string;
  username: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export default function RemotePlayerAvatar({ player }: { player: RemotePlayerSnapshot }) {
  const groupRef = useRef<THREE.Group>(null);
  const target = useRef(new THREE.Vector3(player.x, player.y, player.z));
  const targetYaw = useRef(player.yaw);
  const initialized = useRef(false);
  const initialPosition = useMemo(
    () => [player.x, player.y, player.z] as [number, number, number],
    [],
  );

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
      <PlayerAvatar visible />
      <Html position={[0, 2.2, 0]} center distanceFactor={12} style={{ pointerEvents: 'none' }}>
        <span style={{
          display: 'block', padding: '3px 7px', borderRadius: 4,
          color: '#fff', background: 'rgba(0,0,0,0.72)',
          border: '1px solid rgba(255,255,255,0.55)',
          font: 'bold 12px "Courier New", monospace', whiteSpace: 'nowrap',
          textShadow: '1px 1px 2px #000',
        }}>{player.username}</span>
      </Html>
    </group>
  );
}
