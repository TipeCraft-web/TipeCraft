import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import { isSolid } from './blocks';
import { raycastMobs } from './mobSystem';
import { worldManager } from './worldGen';
import type { RemotePlayerSnapshot } from './RemotePlayerAvatar';

export interface ArrowShot {
  id: number;
  origin: [number, number, number];
  direction: [number, number, number];
  power: number;
  ownerId: string;
}

interface Props {
  shot: ArrowShot;
  players: RemotePlayerSnapshot[];
  pvpEnabled: boolean;
  onMobHit: (mobId: number, damage: number, direction: [number, number, number]) => void;
  onPlayerHit: (playerId: string, damage: number, direction: [number, number, number]) => void;
  onExpire: (id: number) => void;
}

function hitBlock(from: THREE.Vector3, to: THREE.Vector3): boolean {
  const distance = from.distanceTo(to);
  const steps = Math.max(1, Math.ceil(distance * 8));
  for (let step = 1; step <= steps; step++) {
    const point = from.clone().lerp(to, step / steps);
    if (isSolid(worldManager.getBlock(Math.floor(point.x), Math.floor(point.y), Math.floor(point.z)))) return true;
  }
  return false;
}

function hitPlayer(
  from: THREE.Vector3,
  direction: THREE.Vector3,
  distance: number,
  players: RemotePlayerSnapshot[],
  ownerId: string,
): { playerId: string; distance: number } | null {
  let closest: { playerId: string; distance: number } | null = null;
  for (const player of players) {
    if (player.playerId === ownerId || player.mode !== 'SURVIVAL') continue;
    const center = new THREE.Vector3(player.x, player.y + 0.9, player.z);
    const along = THREE.MathUtils.clamp(center.sub(from).dot(direction), 0, distance);
    const point = from.clone().addScaledVector(direction, along);
    if (point.distanceTo(center) <= 0.48 && (!closest || along < closest.distance)) {
      closest = { playerId: player.playerId, distance: along };
    }
  }
  return closest;
}

export default function ArrowProjectile({
  shot, players, pvpEnabled, onMobHit, onPlayerHit, onExpire,
}: Props) {
  const groupRef = useRef<THREE.Group>(null);
  const position = useRef(new THREE.Vector3(...shot.origin));
  const velocity = useRef(new THREE.Vector3(...shot.direction).normalize().multiplyScalar(12 + shot.power * 22));
  const stuckTimer = useRef(-1);
  const expired = useRef(false);
  const direction = useRef(new THREE.Vector3(...shot.direction).normalize());
  const orientation = useRef(new THREE.Quaternion());
  const damage = 2 + shot.power * 6;

  useFrame((_, rawDelta) => {
    const group = groupRef.current;
    if (!group || expired.current) return;
    const delta = Math.min(rawDelta, 0.05);
    if (stuckTimer.current >= 0) {
      stuckTimer.current -= delta;
      if (stuckTimer.current <= 0 && !expired.current) {
        expired.current = true;
        onExpire(shot.id);
      }
      return;
    }

    const previous = position.current.clone();
    velocity.current.y -= 9.8 * delta;
    const next = previous.clone().addScaledVector(velocity.current, delta);
    const segment = next.clone().sub(previous);
    const segmentLength = segment.length();
    if (segmentLength > 0) {
      direction.current.copy(segment).normalize();
      const mob = raycastMobs(
        previous.x, previous.y, previous.z,
        direction.current.x, direction.current.y, direction.current.z,
        segmentLength,
      );
      const player = pvpEnabled
        ? hitPlayer(previous, direction.current, segmentLength, players, shot.ownerId)
        : null;
      if (mob && (!player || mob.dist <= player.distance)) {
        position.current.copy(previous).addScaledVector(direction.current, mob.dist);
        onMobHit(mob.id, damage, [direction.current.x, direction.current.y, direction.current.z]);
        stuckTimer.current = 0.45;
      } else if (player) {
        position.current.copy(previous).addScaledVector(direction.current, player.distance);
        onPlayerHit(player.playerId, damage, [direction.current.x, direction.current.y, direction.current.z]);
        stuckTimer.current = 0.45;
      } else if (hitBlock(previous, next)) {
        position.current.copy(next);
        stuckTimer.current = 2;
      } else {
        position.current.copy(next);
      }
    }
    if (position.current.y < -64 || position.current.distanceTo(new THREE.Vector3(...shot.origin)) > 96) {
      expired.current = true;
      onExpire(shot.id);
      return;
    }
    group.position.copy(position.current);
    orientation.current.setFromUnitVectors(new THREE.Vector3(0, 0, -1), direction.current);
    group.quaternion.copy(orientation.current);
  });

  return (
    <group ref={groupRef} position={shot.origin}>
      <mesh position={[0, 0, 0.18]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.018, 0.018, 0.52, 5]} />
        <meshStandardMaterial color="#80542e" />
      </mesh>
      <mesh position={[0, 0, -0.15]} rotation={[-Math.PI / 2, 0, 0]} castShadow>
        <coneGeometry args={[0.055, 0.18, 5]} />
        <meshStandardMaterial color="#b9c0c2" metalness={0.45} roughness={0.55} />
      </mesh>
      <mesh position={[0, 0, 0.39]} rotation={[Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.07, 0.16, 4]} />
        <meshStandardMaterial color="#eee8d8" />
      </mesh>
    </group>
  );
}
