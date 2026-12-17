import { isShapedBlock } from './blocks';
import { useEffect, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { BlockType } from './blocks';
import type { ArmorSlots } from './inventoryModel';
import { ItemSprite } from './ItemSprite';
import { getBlockDropTextures } from './textures';
import { isPlaceableBlock } from './blocks';

interface Props {
  groupRef?: MutableRefObject<THREE.Group | null>;
  visible?: boolean;
  armorSlots?: ArmorSlots;
  /** true = fremder Spieler: keine lokale Maus-/Kamera-Steuerung, Werte kommen per Props */
  remote?: boolean;
  pitch?: number;
  swingSignal?: number;
  heldType?: number;
}

const skin = '#b88360';
const skinDark = '#9e6b4b';
const hair = '#2b1b10';
const shirt = '#2d7a36';
const shirtDark = '#215c28';
const pants = '#284a34';
const pantsDark = '#1e3827';
const shoes = '#595959';
const eyeWhite = '#ffffff';
const eyeBlue = '#494696';
const beardMouth = '#6e4730';

interface CubeProps {
  position: [number, number, number];
  size: [number, number, number];
  color: string;
  metalness?: number;
  roughness?: number;
}

function Cube({
  position,
  size,
  color,
  metalness = 0.05,
  roughness = 0.9,
}: CubeProps) {
  return (
    <mesh position={position} castShadow receiveShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial
        color={color}
        metalness={metalness}
        roughness={roughness}
      />
    </mesh>
  );
}

function getArmorStyle(type: BlockType) {
  if (type >= BlockType.DIAMOND_HELMET && type <= BlockType.DIAMOND_BOOTS) {
    return {
      main: '#39d1d1',
      trim: '#87f7f7',
      metalness: 0.35,
      roughness: 0.3,
    };
  }
  if (type >= BlockType.IRON_HELMET && type <= BlockType.IRON_BOOTS) {
    return {
      main: '#c7cfd1',
      trim: '#edf2f4',
      metalness: 0.55,
      roughness: 0.35,
    };
  }
  return {
    main: '#965a34',
    trim: '#b37146',
    metalness: 0.05,
    roughness: 0.9,
  };
}

function AvatarHeldItem({ type }: { type: BlockType }) {
  if (isPlaceableBlock(type) && !isShapedBlock(type)) {
    const t = getBlockDropTextures(type);
    return (
      <mesh rotation={[0, 0.6, 0]}>
        <boxGeometry args={[0.28, 0.28, 0.28]} />
        <meshLambertMaterial attach="material-0" map={t[0]} />
        <meshLambertMaterial attach="material-1" map={t[0]} />
        <meshLambertMaterial attach="material-2" map={t[1]} />
        <meshLambertMaterial attach="material-3" map={t[2]} />
        <meshLambertMaterial attach="material-4" map={t[0]} />
        <meshLambertMaterial attach="material-5" map={t[0]} />
      </mesh>
    );
  }
  return (
    <group rotation={[0, Math.PI / 2, -0.8]}>
      <ItemSprite type={type} size={0.62} />
    </group>
  );
}

export default function PlayerAvatar({
  groupRef, visible = false, armorSlots, remote = false, pitch, swingSignal, heldType,
}: Props) {
  const internalGroupRef = useRef<THREE.Group | null>(null);
  const rootRef = groupRef ?? internalGroupRef;

  const headPivotRef = useRef<THREE.Group | null>(null);
  const leftArmPivotRef = useRef<THREE.Group | null>(null);
  const rightArmPivotRef = useRef<THREE.Group | null>(null);
  const leftLegPivotRef = useRef<THREE.Group | null>(null);
  const rightLegPivotRef = useRef<THREE.Group | null>(null);

  const prevPosRef = useRef<THREE.Vector3 | null>(null);
  const walkPhaseRef = useRef(0);
  const moveBlendRef = useRef(0);
  const swingStartRef = useRef(-Infinity);
  const mouseDownRef = useRef(false);

  // Lauscht selbstständig auf Klicks (Abbauen / Platzieren / Angreifen)
  const pitchPropRef = useRef(pitch ?? 0);
  pitchPropRef.current = pitch ?? 0;
  const lastSwingSignal = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!remote || swingSignal === undefined) return;
    if (lastSwingSignal.current !== undefined && swingSignal !== lastSwingSignal.current) {
      swingStartRef.current = performance.now();
    }
    lastSwingSignal.current = swingSignal;
  }, [remote, swingSignal]);

  useEffect(() => {
    if (remote) return; // fremde Avatare reagieren nicht auf meine Klicks
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 0 || e.button === 2) {
        mouseDownRef.current = true;
        swingStartRef.current = performance.now();
      }
    };
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0 || e.button === 2) {
        mouseDownRef.current = false;
      }
    };

    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [remote]);

  const helmet = armorSlots?.[0]?.type;
  const chestplate = armorSlots?.[1]?.type;
  const leggings = armorSlots?.[2]?.type;
  const bootsArmor = armorSlots?.[3]?.type;

  const helmetStyle = helmet !== undefined ? getArmorStyle(helmet) : null;
  const chestStyle = chestplate !== undefined ? getArmorStyle(chestplate) : null;
  const legsStyle = leggings !== undefined ? getArmorStyle(leggings) : null;
  const bootsStyle = bootsArmor !== undefined ? getArmorStyle(bootsArmor) : null;

  useFrame((state, delta) => {
    const root = rootRef.current;
    if (!root || !root.visible) {
      prevPosRef.current = null;
      return;
    }

    const dt = Math.min(delta, 0.05);
    const currentPos = root.position;

    if (!prevPosRef.current) {
      prevPosRef.current = currentPos.clone();
    }

    // Horizontale Geschwindigkeit selbst berechnen
    const dx = currentPos.x - prevPosRef.current.x;
    const dz = currentPos.z - prevPosRef.current.z;
    const horizSpeed = Math.hypot(dx, dz) / Math.max(dt, 0.0001);
    prevPosRef.current.copy(currentPos);

    const isMoving = horizSpeed > 0.15;
    const targetBlend = isMoving ? Math.min(1, horizSpeed / 5) : 0;
    moveBlendRef.current = THREE.MathUtils.lerp(
      moveBlendRef.current,
      targetBlend,
      Math.min(1, dt * 12),
    );

    if (isMoving) {
      walkPhaseRef.current += dt * Math.min(14, horizSpeed * 2.4);
    }

    // Bei gedrückter Maustaste (Dauer-Abbau) Schlag-Zyklus automatisch wiederholen
    const now = performance.now();
    if (mouseDownRef.current && now - swingStartRef.current > 280) {
      swingStartRef.current = now;
    }

    const swingElapsed = (now - swingStartRef.current) / 260;
    const swingProgress = swingElapsed >= 0 && swingElapsed <= 1 ? swingElapsed : 0;
    const swingSin = swingProgress > 0 ? Math.sin(swingProgress * Math.PI) : 0;

    const walkSin = Math.sin(walkPhaseRef.current) * moveBlendRef.current;
    const idleBreath = Math.sin(state.clock.elapsedTime * 2.2) * 0.035;

    // Beine schwingen im Lauftakt
    if (leftLegPivotRef.current) {
      leftLegPivotRef.current.rotation.x = walkSin * 0.75;
    }
    if (rightLegPivotRef.current) {
      rightLegPivotRef.current.rotation.x = -walkSin * 0.75;
    }

    // Linker Arm
    if (leftArmPivotRef.current) {
      leftArmPivotRef.current.rotation.x = -walkSin * 0.65;
      leftArmPivotRef.current.rotation.z = -0.03 - idleBreath;
    }

    // Rechter Arm (Laufen + Schlagen)
    if (rightArmPivotRef.current) {
      const walkArmX = walkSin * 0.65;
      const swingArmX = swingSin * 1.45;
      rightArmPivotRef.current.rotation.x = walkArmX * (1 - swingSin * 0.8) + swingArmX;
      rightArmPivotRef.current.rotation.z = 0.03 + idleBreath - swingSin * 0.25;
      rightArmPivotRef.current.rotation.y = swingSin * 0.25;
    }

    // Kopf folgt dem Pitch der Kamera
    if (headPivotRef.current) {
      headPivotRef.current.rotation.x = THREE.MathUtils.clamp(
        remote ? -pitchPropRef.current : state.camera.rotation.x, -1.2, 1.2,
      );
    }
  });

  return (
    <group ref={rootRef} visible={visible}>
      {/* === LINKES BEIN (Hüft-Gelenk bei y = 0.72) === */}
      <group ref={leftLegPivotRef} position={[-0.12, 0.72, 0]}>
        <Cube position={[0, -0.3, 0]} size={[0.24, 0.6, 0.24]} color={pants} />
        <Cube position={[0, -0.03, -0.122]} size={[0.12, 0.06, 0.008]} color={shirt} />
        <Cube position={[0, -0.66, 0]} size={[0.242, 0.12, 0.242]} color={shoes} />

        {legsStyle && (
          <Cube position={[0, -0.27, 0]} size={[0.27, 0.54, 0.27]} color={legsStyle.main} metalness={legsStyle.metalness} roughness={legsStyle.roughness} />
        )}
        {bootsStyle && (
          <Cube position={[0, -0.6, 0]} size={[0.28, 0.24, 0.28]} color={bootsStyle.main} metalness={bootsStyle.metalness} roughness={bootsStyle.roughness} />
        )}
      </group>

      {/* === RECHTES BEIN (Hüft-Gelenk bei y = 0.72) === */}
      <group ref={rightLegPivotRef} position={[0.12, 0.72, 0]}>
        <Cube position={[0, -0.3, 0]} size={[0.24, 0.6, 0.24]} color={pantsDark} />
        <Cube position={[0, -0.66, 0]} size={[0.242, 0.12, 0.242]} color={shoes} />

        {legsStyle && (
          <Cube position={[0, -0.27, 0]} size={[0.27, 0.54, 0.27]} color={legsStyle.main} metalness={legsStyle.metalness} roughness={legsStyle.roughness} />
        )}
        {bootsStyle && (
          <Cube position={[0, -0.6, 0]} size={[0.28, 0.24, 0.28]} color={bootsStyle.main} metalness={bootsStyle.metalness} roughness={bootsStyle.roughness} />
        )}
      </group>

      {/* === OBERKÖRPER (Steve-Proportionen: 8x12x4) === */}
      <Cube position={[0, 1.08, 0]} size={[0.48, 0.72, 0.24]} color={shirt} />
      <Cube position={[0, 1.41, -0.122]} size={[0.24, 0.06, 0.008]} color={skin} />
      <Cube position={[0, 1.35, -0.122]} size={[0.12, 0.06, 0.008]} color={skinDark} />
      <Cube position={[0, 0.75, 0]} size={[0.484, 0.06, 0.244]} color={shirtDark} />

      {chestStyle && (
        <Cube position={[0, 1.08, 0]} size={[0.53, 0.75, 0.29]} color={chestStyle.main} metalness={chestStyle.metalness} roughness={chestStyle.roughness} />
      )}
      {legsStyle && (
        <Cube position={[0, 0.72, 0]} size={[0.51, 0.14, 0.27]} color={legsStyle.trim} metalness={legsStyle.metalness} roughness={legsStyle.roughness} />
      )}

      {/* === LINKER ARM (Schulter-Gelenk bei y = 1.44) === */}
      <group ref={leftArmPivotRef} position={[-0.36, 1.44, 0]}>
        <Cube position={[0, -0.12, 0]} size={[0.24, 0.24, 0.24]} color={shirt} />
        <Cube position={[0, -0.48, 0]} size={[0.24, 0.48, 0.24]} color={skin} />
        {chestStyle && (
          <Cube position={[0, -0.12, 0]} size={[0.28, 0.28, 0.28]} color={chestStyle.trim} metalness={chestStyle.metalness} roughness={chestStyle.roughness} />
        )}
      </group>

      {/* === RECHTER ARM (Schulter-Gelenk bei y = 1.44) === */}
      <group ref={rightArmPivotRef} position={[0.36, 1.44, 0]}>
        <Cube position={[0, -0.12, 0]} size={[0.24, 0.24, 0.24]} color={shirtDark} />
        <Cube position={[0, -0.48, 0]} size={[0.24, 0.48, 0.24]} color={skin} />
        {chestStyle && (
          <Cube position={[0, -0.12, 0]} size={[0.28, 0.28, 0.28]} color={chestStyle.trim} metalness={chestStyle.metalness} roughness={chestStyle.roughness} />
        )}
        {heldType !== undefined && heldType > BlockType.AIR && (
          <group position={[0, -0.72, -0.18]}>
            <AvatarHeldItem type={heldType as BlockType} />
          </group>
        )}
      </group>
      {/* === KOPF & STEVE-GESICHT (Nacken-Gelenk bei y = 1.44) === */}
      <group ref={headPivotRef} position={[0, 1.44, 0]}>
        <Cube position={[0, 0.24, 0]} size={[0.48, 0.48, 0.48]} color={skin} />

        {/* Steve-Haare */}
        <Cube position={[0, 0.45, 0]} size={[0.486, 0.12, 0.486]} color={hair} />
        <Cube position={[0, 0.24, 0.215]} size={[0.486, 0.48, 0.06]} color={hair} />
        <Cube position={[-0.215, 0.33, 0.06]} size={[0.06, 0.12, 0.36]} color={hair} />
        <Cube position={[0.215, 0.33, 0.06]} size={[0.06, 0.12, 0.36]} color={hair} />
        <Cube position={[-0.215, 0.21, 0.15]} size={[0.06, 0.12, 0.18]} color={hair} />
        <Cube position={[0.215, 0.21, 0.15]} size={[0.06, 0.12, 0.18]} color={hair} />
        <Cube position={[-0.21, 0.36, -0.242]} size={[0.06, 0.06, 0.008]} color={hair} />
        <Cube position={[0.21, 0.36, -0.242]} size={[0.06, 0.06, 0.008]} color={hair} />

        {/* Steve-Augen */}
        <Cube position={[-0.15, 0.24, -0.242]} size={[0.06, 0.06, 0.008]} color={eyeWhite} />
        <Cube position={[-0.09, 0.24, -0.242]} size={[0.06, 0.06, 0.008]} color={eyeBlue} />
        <Cube position={[0.09, 0.24, -0.242]} size={[0.06, 0.06, 0.008]} color={eyeBlue} />
        <Cube position={[0.15, 0.24, -0.242]} size={[0.06, 0.06, 0.008]} color={eyeWhite} />

        {/* Nase & Mund / Bart-Ansatz */}
        <Cube position={[0, 0.18, -0.242]} size={[0.12, 0.06, 0.008]} color={skinDark} />
        <Cube position={[0, 0.09, -0.242]} size={[0.24, 0.06, 0.008]} color={beardMouth} />
        <Cube position={[-0.09, 0.15, -0.242]} size={[0.06, 0.06, 0.008]} color={beardMouth} />
        <Cube position={[0.09, 0.15, -0.242]} size={[0.06, 0.06, 0.008]} color={beardMouth} />

        {/* Helm */}
        {helmetStyle && (
          <group>
            <Cube position={[0, 0.47, 0]} size={[0.54, 0.14, 0.54]} color={helmetStyle.main} metalness={helmetStyle.metalness} roughness={helmetStyle.roughness} />
            <Cube position={[-0.25, 0.28, 0.03]} size={[0.06, 0.26, 0.48]} color={helmetStyle.main} metalness={helmetStyle.metalness} roughness={helmetStyle.roughness} />
            <Cube position={[0.25, 0.28, 0.03]} size={[0.06, 0.26, 0.48]} color={helmetStyle.main} metalness={helmetStyle.metalness} roughness={helmetStyle.roughness} />
            <Cube position={[0, 0.24, 0.25]} size={[0.54, 0.34, 0.06]} color={helmetStyle.main} metalness={helmetStyle.metalness} roughness={helmetStyle.roughness} />
            <Cube position={[0, 0.37, -0.25]} size={[0.54, 0.06, 0.06]} color={helmetStyle.trim} metalness={helmetStyle.metalness} roughness={helmetStyle.roughness} />
            <Cube position={[0, 0.31, -0.25]} size={[0.12, 0.06, 0.06]} color={helmetStyle.main} metalness={helmetStyle.metalness} roughness={helmetStyle.roughness} />
          </group>
        )}
      </group>
    </group>
  );
}

      
