import type { MutableRefObject } from 'react';
import * as THREE from 'three';
import { BlockType } from './blocks';
import type { ArmorSlots } from './inventoryModel';

interface Props {
  groupRef?: MutableRefObject<THREE.Group | null>;
  visible?: boolean;
  armorSlots?: ArmorSlots;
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

export default function PlayerAvatar({ groupRef, visible = false, armorSlots }: Props) {
  const helmet = armorSlots?.[0]?.type;
  const chestplate = armorSlots?.[1]?.type;
  const leggings = armorSlots?.[2]?.type;
  const bootsArmor = armorSlots?.[3]?.type;

  const helmetStyle = helmet !== undefined ? getArmorStyle(helmet) : null;
  const chestStyle = chestplate !== undefined ? getArmorStyle(chestplate) : null;
  const legsStyle = leggings !== undefined ? getArmorStyle(leggings) : null;
  const bootsStyle = bootsArmor !== undefined ? getArmorStyle(bootsArmor) : null;

  return (
    <group ref={groupRef} visible={visible}>
      {/* === BEINE & SCHUHE (Steve-Proportionen: 4x12x4) === */}
      {/* Linkes & Rechtes Bein */}
      <Cube position={[-0.12, 0.42, 0]} size={[0.24, 0.6, 0.24]} color={pants} />
      <Cube position={[0.12, 0.42, 0]} size={[0.24, 0.6, 0.24]} color={pantsDark} />
      {/* Typischer Steve Shirt-Zipfel über der Hose */}
      <Cube position={[-0.12, 0.69, -0.122]} size={[0.12, 0.06, 0.008]} color={shirt} />

      {/* Kantige Schuhe (untere 2 Pixel der Beine) */}
      <Cube position={[-0.12, 0.06, 0]} size={[0.242, 0.12, 0.242]} color={shoes} />
      <Cube position={[0.12, 0.06, 0]} size={[0.242, 0.12, 0.242]} color={shoes} />

      {/* === OBERKÖRPER (Steve-Proportionen: 8x12x4) === */}
      <Cube position={[0, 1.08, 0]} size={[0.48, 0.72, 0.24]} color={shirt} />
      {/* Klassischer Steve V-Ausschnitt am Hals */}
      <Cube position={[0, 1.41, -0.122]} size={[0.24, 0.06, 0.008]} color={skin} />
      <Cube position={[0, 1.35, -0.122]} size={[0.12, 0.06, 0.008]} color={skinDark} />
      {/* Leichte Schattierung am Saum */}
      <Cube position={[0, 0.75, 0]} size={[0.484, 0.06, 0.244]} color={shirtDark} />

      {/* === ARME (Steve-Proportionen: 4x12x4, bündig am Torso) === */}
      {/* Kurze grüne Ärmel (obere 4 Pixel) */}
      <Cube position={[-0.36, 1.32, 0]} size={[0.24, 0.24, 0.24]} color={shirt} />
      <Cube position={[0.36, 1.32, 0]} size={[0.24, 0.24, 0.24]} color={shirtDark} />
      {/* Hautfarbene Arme (untere 8 Pixel) */}
      <Cube position={[-0.36, 0.96, 0]} size={[0.24, 0.48, 0.24]} color={skin} />
      <Cube position={[0.36, 0.96, 0]} size={[0.24, 0.48, 0.24]} color={skin} />

      {/* === KOPF & STEVE-GESICHT (Kubisch: 8x8x8, -Z ist vorne) === */}
      <Cube position={[0, 1.68, 0]} size={[0.48, 0.48, 0.48]} color={skin} />

      {/* Steve-Haare (Oben, Hinten & markante Stufen an den Seiten/Stirn) */}
      <Cube position={[0, 1.89, 0]} size={[0.486, 0.12, 0.486]} color={hair} />
      {/* Hinterkopf komplett bedeckt */}
      <Cube position={[0, 1.68, 0.215]} size={[0.486, 0.48, 0.06]} color={hair} />
      {/* Seiten-Stufen (Koteletten) */}
      <Cube position={[-0.215, 1.77, 0.06]} size={[0.06, 0.12, 0.36]} color={hair} />
      <Cube position={[0.215, 1.77, 0.06]} size={[0.06, 0.12, 0.36]} color={hair} />
      <Cube position={[-0.215, 1.65, 0.15]} size={[0.06, 0.12, 0.18]} color={hair} />
      <Cube position={[0.215, 1.65, 0.15]} size={[0.06, 0.12, 0.18]} color={hair} />
      {/* Charakteristischer Haar-Zacken an der Stirn */}
      <Cube position={[-0.21, 1.8, -0.242]} size={[0.06, 0.06, 0.008]} color={hair} />
      <Cube position={[0.21, 1.8, -0.242]} size={[0.06, 0.06, 0.008]} color={hair} />

      {/* Steve-Augen (Flach auf der Vorderseite, Weiß außen, Blau innen) */}
      <Cube position={[-0.15, 1.68, -0.242]} size={[0.06, 0.06, 0.008]} color={eyeWhite} />
      <Cube position={[-0.09, 1.68, -0.242]} size={[0.06, 0.06, 0.008]} color={eyeBlue} />
      <Cube position={[0.09, 1.68, -0.242]} size={[0.06, 0.06, 0.008]} color={eyeBlue} />
      <Cube position={[0.15, 1.68, -0.242]} size={[0.06, 0.06, 0.008]} color={eyeWhite} />

      {/* Steves Nase (flaches Pixel-Quadrat) */}
      <Cube position={[0, 1.62, -0.242]} size={[0.12, 0.06, 0.008]} color={skinDark} />

      {/* Steves klassischer Mund / Bart-Ansatz */}
      <Cube position={[0, 1.53, -0.242]} size={[0.24, 0.06, 0.008]} color={beardMouth} />
      <Cube position={[-0.09, 1.59, -0.242]} size={[0.06, 0.06, 0.008]} color={beardMouth} />
      <Cube position={[0.09, 1.59, -0.242]} size={[0.06, 0.06, 0.008]} color={beardMouth} />

      {/* === MINECRAFT-RÜSTUNG === */}
      {helmetStyle && (
        <group>
          <Cube position={[0, 1.91, 0]} size={[0.54, 0.14, 0.54]} color={helmetStyle.main} metalness={helmetStyle.metalness} roughness={helmetStyle.roughness} />
          <Cube position={[-0.25, 1.72, 0.03]} size={[0.06, 0.26, 0.48]} color={helmetStyle.main} metalness={helmetStyle.metalness} roughness={helmetStyle.roughness} />
          <Cube position={[0.25, 1.72, 0.03]} size={[0.06, 0.26, 0.48]} color={helmetStyle.main} metalness={helmetStyle.metalness} roughness={helmetStyle.roughness} />
          <Cube position={[0, 1.68, 0.25]} size={[0.54, 0.34, 0.06]} color={helmetStyle.main} metalness={helmetStyle.metalness} roughness={helmetStyle.roughness} />
          {/* Nasenschutz */}
          <Cube position={[0, 1.81, -0.25]} size={[0.54, 0.06, 0.06]} color={helmetStyle.trim} metalness={helmetStyle.metalness} roughness={helmetStyle.roughness} />
          <Cube position={[0, 1.75, -0.25]} size={[0.12, 0.06, 0.06]} color={helmetStyle.main} metalness={helmetStyle.metalness} roughness={helmetStyle.roughness} />
        </group>
      )}

      {chestStyle && (
        <group>
          <Cube position={[0, 1.08, 0]} size={[0.53, 0.75, 0.29]} color={chestStyle.main} metalness={chestStyle.metalness} roughness={chestStyle.roughness} />
          <Cube position={[-0.36, 1.32, 0]} size={[0.28, 0.28, 0.28]} color={chestStyle.trim} metalness={chestStyle.metalness} roughness={chestStyle.roughness} />
          <Cube position={[0.36, 1.32, 0]} size={[0.28, 0.28, 0.28]} color={chestStyle.trim} metalness={chestStyle.metalness} roughness={chestStyle.roughness} />
        </group>
      )}

      {legsStyle && (
        <group>
          <Cube position={[0, 0.72, 0]} size={[0.51, 0.14, 0.27]} color={legsStyle.trim} metalness={legsStyle.metalness} roughness={legsStyle.roughness} />
          <Cube position={[-0.12, 0.45, 0]} size={[0.27, 0.54, 0.27]} color={legsStyle.main} metalness={legsStyle.metalness} roughness={legsStyle.roughness} />
          <Cube position={[0.12, 0.45, 0]} size={[0.27, 0.54, 0.27]} color={legsStyle.main} metalness={legsStyle.metalness} roughness={legsStyle.roughness} />
        </group>
      )}

      {bootsStyle && (
        <group>
          <Cube position={[-0.12, 0.12, 0]} size={[0.28, 0.24, 0.28]} color={bootsStyle.main} metalness={bootsStyle.metalness} roughness={bootsStyle.roughness} />
          <Cube position={[0.12, 0.12, 0]} size={[0.28, 0.24, 0.28]} color={bootsStyle.main} metalness={bootsStyle.metalness} roughness={bootsStyle.roughness} />
        </group>
      )}
    </group>
  );
}
