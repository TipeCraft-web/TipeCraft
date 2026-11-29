import { useRef, useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { worldManager } from './worldGen';
import { isWaterBlock } from './blocks';

interface DayNightProps {
  playerPosRef: React.MutableRefObject<THREE.Vector3>;
  dayTimeRef: React.MutableRefObject<number>;
  isUnderwater?: boolean;
}

const DAY_DURATION_SECONDS = 600;
const MORNING_START_TIME = 0.28;

const SKY_NIGHT = new THREE.Color('#060a14');
const SKY_DAWN = new THREE.Color('#d97a54');
const SKY_DAY = new THREE.Color('#78b9f2');
const SKY_UNDERWATER = new THREE.Color('#13469e');

const FOG_NIGHT = new THREE.Color('#090f1d');
const FOG_DAWN = new THREE.Color('#c97b5b');
const FOG_DAY = new THREE.Color('#9dcde8');
const FOG_UNDERWATER = new THREE.Color('#164ca8');

export default function DayNight({ playerPosRef, dayTimeRef, isUnderwater = false }: DayNightProps) {
  const { scene, camera } = useThree();
  const dirLightRef = useRef<THREE.DirectionalLight>(null);
  const ambientRef = useRef<THREE.AmbientLight>(null);
  const sunMeshRef = useRef<THREE.Mesh>(null);
  const moonMeshRef = useRef<THREE.Mesh>(null);

  const lastSeedRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number>(performance.now());
  const tmpSky = useMemo(() => new THREE.Color(), []);
  const tmpFog = useMemo(() => new THREE.Color(), []);

  useEffect(() => {
    dayTimeRef.current = MORNING_START_TIME;
    lastSeedRef.current = worldManager.getWorldSeed();
    lastFrameTimeRef.current = performance.now();
  }, [dayTimeRef]);

  useEffect(() => {
    const light = dirLightRef.current;
    if (!light) return;
    light.shadow.mapSize.width = 1024;
    light.shadow.mapSize.height = 1024;
    light.shadow.camera.near = 1;
    light.shadow.camera.far = 220;
    light.shadow.camera.left = -44;
    light.shadow.camera.right = 44;
    light.shadow.camera.top = 44;
    light.shadow.camera.bottom = -44;
    light.shadow.bias = -0.0005;
    light.shadow.camera.updateProjectionMatrix();
  }, []);

  useFrame((_, delta) => {
    const now = performance.now();
    const gap = now - lastFrameTimeRef.current;
    lastFrameTimeRef.current = now;

    const currentSeed = worldManager.getWorldSeed();
    if (lastSeedRef.current !== currentSeed) {
      lastSeedRef.current = currentSeed;
      dayTimeRef.current = MORNING_START_TIME;
    } else if (gap > 250) {
      // Nach Pause oder Rückkehr aus dem Startmenü keinen Zeitsprung zulassen
      const px = playerPosRef.current.x;
      const pz = playerPosRef.current.z;
      if (Math.abs(px - 8) < 0.05 && Math.abs(pz - 8) < 0.05) {
        dayTimeRef.current = MORNING_START_TIME;
      }
    }

    const dt = Math.min(delta, 0.05);
    dayTimeRef.current = (dayTimeRef.current + dt / DAY_DURATION_SECONDS) % 1;
    const t = dayTimeRef.current;

    const angle = (t - 0.25) * Math.PI * 2;
    const sunY = Math.sin(angle);
    const sunX = Math.cos(angle);

    const camBlock = worldManager.getBlock(
      Math.floor(camera.position.x),
      Math.floor(camera.position.y),
      Math.floor(camera.position.z),
    );
    const submerged = isUnderwater || isWaterBlock(camBlock);

    const dayFactor = THREE.MathUtils.clamp((sunY + 0.15) / 0.45, 0, 1);
    const dawnFactor = Math.max(0, 1 - Math.abs(sunY) * 4.5);

    if (submerged) {
      tmpSky.copy(SKY_UNDERWATER);
      tmpFog.copy(FOG_UNDERWATER);
    } else {
      tmpSky.copy(SKY_NIGHT).lerp(SKY_DAY, dayFactor);
      if (dawnFactor > 0) tmpSky.lerp(SKY_DAWN, dawnFactor * 0.55);

      tmpFog.copy(FOG_NIGHT).lerp(FOG_DAY, dayFactor);
      if (dawnFactor > 0) tmpFog.lerp(FOG_DAWN, dawnFactor * 0.5);
    }

    if (scene.background instanceof THREE.Color) {
      scene.background.copy(tmpSky);
    } else {
      scene.background = tmpSky.clone();
    }

    if (scene.fog instanceof THREE.Fog) {
      scene.fog.color.copy(tmpFog);
      if (submerged) {
        scene.fog.near = 1.5;
        scene.fog.far = 26;
      } else {
        const far = Math.max(80, camera.far - 48);
        scene.fog.near = Math.max(16, far - 80);
        scene.fog.far = far;
      }
    }

    const p = playerPosRef.current;
    const light = dirLightRef.current;
    if (light) {
      const sunDist = 90;
      light.position.set(p.x + sunX * sunDist, p.y + Math.max(12, sunY * sunDist), p.z + 24);
      light.target.position.set(p.x, p.y, p.z);
      light.target.updateMatrixWorld();

      const sunIntensity = Math.max(0, sunY) * 1.15;
      light.intensity = submerged ? sunIntensity * 0.45 : sunIntensity;
      light.castShadow = !submerged && sunIntensity > 0.05;
    }

    if (ambientRef.current) {
      const baseAmb = 0.24 + dayFactor * 0.52;
      ambientRef.current.intensity = submerged ? Math.max(0.45, baseAmb * 0.85) : baseAmb;
    }

    if (sunMeshRef.current) {
      sunMeshRef.current.visible = !submerged && sunY > -0.2;
      sunMeshRef.current.position.set(p.x + sunX * 180, p.y + sunY * 180, p.z + 40);
      sunMeshRef.current.lookAt(p.x, p.y, p.z);
    }

    if (moonMeshRef.current) {
      moonMeshRef.current.visible = !submerged && sunY < 0.2;
      moonMeshRef.current.position.set(p.x - sunX * 180, p.y - sunY * 180, p.z - 40);
      moonMeshRef.current.lookAt(p.x, p.y, p.z);
    }
  });

  return (
    <>
      <ambientLight ref={ambientRef} intensity={0.7} />
      <directionalLight ref={dirLightRef} intensity={1.1} castShadow />
      <mesh ref={sunMeshRef}>
        <planeGeometry args={[18, 18]} />
        <meshBasicMaterial color="#fff4b8" fog={false} />
      </mesh>
      <mesh ref={moonMeshRef}>
        <planeGeometry args={[14, 14]} />
        <meshBasicMaterial color="#dce8ff" fog={false} />
      </mesh>
    </>
  );
}

