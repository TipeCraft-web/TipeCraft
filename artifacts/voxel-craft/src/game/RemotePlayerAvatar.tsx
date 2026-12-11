import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import PlayerAvatar from './PlayerAvatar';

export interface RemotePlayerSnapshot {
  playerId: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  username?: string;
  isAdmin?: boolean;
}

function createNameTagTexture(label: string, isAdmin: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = 'bold 34px "Courier New", monospace';
    const textWidth = ctx.measureText(label).width;
    const boxWidth = Math.min(490, Math.max(140, textWidth + 44));
    const boxX = (canvas.width - boxWidth) / 2;

    ctx.fillStyle = isAdmin ? 'rgba(40, 28, 8, 0.78)' : 'rgba(0, 0, 0, 0.62)';
    ctx.fillRect(boxX, 16, boxWidth, 64);

    if (isAdmin) {
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 3;
      ctx.strokeRect(boxX, 16, boxWidth, 64);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isAdmin ? '#ffd166' : '#ffffff';
    ctx.fillText(label, canvas.width / 2, 49);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export default function RemotePlayerAvatar({ player }: { player: RemotePlayerSnapshot }) {
  const { camera } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const tagRef = useRef<THREE.Mesh>(null);
  const target = useRef(new THREE.Vector3(player.x, player.y, player.z));
  const targetYaw = useRef(player.yaw);
  const initialized = useRef(false);

  const initialPosition = useMemo(
    () => [player.x, player.y, player.z] as [number, number, number],
    [],
  );

  const displayLabel = useMemo(() => {
    const base = player.username?.trim() || `Spieler ${player.playerId.slice(0, 4)}`;
    return player.isAdmin ? `[ADMIN] ${base}` : base;
  }, [player.username, player.playerId, player.isAdmin]);

  const nameTexture = useMemo(
    () => createNameTagTexture(displayLabel, Boolean(player.isAdmin)),
    [displayLabel, player.isAdmin],
  );

  useEffect(() => {
    return () => {
      nameTexture.dispose();
    };
  }, [nameTexture]);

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

    if (tagRef.current) {
      tagRef.current.lookAt(camera.position);
    }
  });

  return (
    <group ref={groupRef} position={initialPosition}>
      <PlayerAvatar visible />
      <mesh ref={tagRef} position={[0, 2.25, 0]}>
        <planeGeometry args={[1.6, 0.3]} />
        <meshBasicMaterial
          map={nameTexture}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}
