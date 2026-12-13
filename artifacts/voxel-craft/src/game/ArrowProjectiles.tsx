import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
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

const FORWARD = new THREE.Vector3(0, 0, -1);
const _prev = new THREE.Vector3();
const _next = new THREE.Vector3();
const _segment = new THREE.Vector3();
const _blockPoint = new THREE.Vector3();
const _playerCenter = new THREE.Vector3();
const _playerOffset = new THREE.Vector3();
const _playerPoint = new THREE.Vector3();

function hitBlock(from: THREE.Vector3, to: THREE.Vector3): { point: THREE.Vector3; distance: number } | null {
  const distance = from.distanceTo(to);
  const steps = Math.max(1, Math.ceil(distance * 8));
  for (let step = 1; step <= steps; step++) {
    const t = step / steps;
    _blockPoint.lerpVectors(from, to, t);
    if (isSolid(worldManager.getBlock(Math.floor(_blockPoint.x), Math.floor(_blockPoint.y), Math.floor(_blockPoint.z)))) {
      return { point: _blockPoint.clone(), distance: distance * t };
    }
  }
  return null;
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

    // Kapsel-ähnliche Hitbox von Füßen bis Kopf (ca. 1.8 Blöcke hoch)
    const targetY = THREE.MathUtils.clamp(from.y, player.y + 0.35, player.y + 1.45);
    _playerCenter.set(player.x, targetY, player.z);
    _playerOffset.subVectors(_playerCenter, from);

    const along = THREE.MathUtils.clamp(_playerOffset.dot(direction), 0, distance);
    _playerPoint.copy(from).addScaledVector(direction, along);

    if (_playerPoint.distanceTo(_playerCenter) <= 0.42 && (!closest || along < closest.distance)) {
      closest = { playerId: player.playerId, distance: along };
    }
  }
  return closest;
}

export default function ArrowProjectile({
  shot, players, pvpEnabled, onMobHit, onPlayerHit, onExpire,
}: Props) {
  const groupRef = useRef<THREE.Group>(null);
  const originVec = useMemo(() => new THREE.Vector3(...shot.origin), [shot.origin]);
  const position = useRef(originVec.clone());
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

    _prev.copy(position.current);
    velocity.current.y -= 9.8 * delta;
    _next.copy(_prev).addScaledVector(velocity.current, delta);
    _segment.subVectors(_next, _prev);

    const segmentLength = _segment.length();
    if (segmentLength > 0) {
      direction.current.copy(_segment).divideScalar(segmentLength);

      const mob = raycastMobs(
        _prev.x, _prev.y, _prev.z,
        direction.current.x, direction.current.y, direction.current.z,
        segmentLength,
      );
      const player = pvpEnabled
        ? hitPlayer(_prev, direction.current, segmentLength, players, shot.ownerId)
        : null;
      const block = hitBlock(_prev, _next);

      const mobDist = mob ? mob.dist : Infinity;
      const playerDist = player ? player.distance : Infinity;
      const blockDist = block ? block.distance : Infinity;
      const minDist = Math.min(mobDist, playerDist, blockDist);

      if (minDist === Infinity) {
        position.current.copy(_next);
      } else if (minDist === blockDist && block) {
        position.current.copy(block.point);
        stuckTimer.current = 2;
      } else if (minDist === mobDist && mob) {
        position.current.copy(_prev).addScaledVector(direction.current, mob.dist);
        onMobHit(mob.id, damage, [direction.current.x, direction.current.y, direction.current.z]);
        stuckTimer.current = 0.45;
      } else if (player) {
        position.current.copy(_prev).addScaledVector(direction.current, player.distance);
        onPlayerHit(player.playerId, damage, [direction.current.x, direction.current.y, direction.current.z]);
        stuckTimer.current = 0.45;
      }
    }

    if (position.current.y < -64 || position.current.distanceTo(originVec) > 96) {
      expired.current = true;
      onExpire(shot.id);
      return;
    }

    group.position.copy(position.current);
    orientation.current.setFromUnitVectors(FORWARD, direction.current);
    group.quaternion.copy(orientation.current);
  });

  return (
    <group ref={groupRef} position={shot.origin}>
      {/* Schaft */}
      <mesh position={[0, 0, 0.12]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.018, 0.018, 0.52, 5]} />
        <meshStandardMaterial color="#80542e" />
      </mesh>
      {/* Pfeilspitze (zeigt nach -Z / vorne) */}
      <mesh position={[0, 0, -0.22]} rotation={[-Math.PI / 2, 0, 0]} castShadow>
        <coneGeometry args={[0.055, 0.18, 5]} />
        <meshStandardMaterial color="#b9c0c2" metalness={0.45} roughness={0.55} />
      </mesh>
      {/* Befiederung (hinten bei +Z, Kegel öffnet sich nach hinten) */}
      <mesh position={[0, 0, 0.34]} rotation={[-Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.07, 0.16, 4]} />
        <meshStandardMaterial color="#eee8d8" />
      </mesh>
    </group>
  );
}
