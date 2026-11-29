import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { worldManager } from './worldGen';
import { isWaterBlock } from './blocks';

interface DayNightProps {
  playerPosRef: React.MutableRefObject<THREE.Vector3>;
  dayTimeRef?: React.MutableRefObject<number>;
  isUnderwater?: boolean;
}

const CYCLE_DURATION = 600;
const ORBIT_RADIUS = 135;

export default function DayNight({ playerPosRef, dayTimeRef, isUnderwater }: DayNightProps) {
  const { scene, camera } = useThree();
  const sunLightRef = useRef<THREE.DirectionalLight>(null);
  const ambientRef = useRef<THREE.AmbientLight>(null);
  const hemiRef = useRef<THREE.HemisphereLight>(null);
  const sunMeshRef = useRef<THREE.Mesh>(null);
  const moonMeshRef = useRef<THREE.Mesh>(null);

  const timeRef = useRef(0.28);
  const shadowConfigured = useRef(false);
  const skyColor = useRef(new THREE.Color('#8ec8e8'));
  const fogColor = useRef(new THREE.Color('#9dcde8'));
  const underwaterColor = useRef(new THREE.Color('#164ca8'));

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);

    if (dayTimeRef && Math.abs(dayTimeRef.current - timeRef.current) > 0.015) {
      timeRef.current = ((dayTimeRef.current % 1) + 1) % 1;
    } else {
      timeRef.current = (timeRef.current + dt / CYCLE_DURATION) % 1;
      if (dayTimeRef) dayTimeRef.current = timeRef.current;
    }

    const t = timeRef.current;
    const angle = (t - 0.25) * Math.PI * 2;
    const sunHeight = Math.sin(angle);
    const sunHorizontal = Math.cos(angle);

    const px = playerPosRef.current.x;
    const py = playerPosRef.current.y;
    const pz = playerPosRef.current.z;

    // Eigenständige Kamera-Prüfung, falls isUnderwater nicht explizit übergeben wird
    const camUnderwater = isUnderwater ?? isWaterBlock(
      worldManager.getBlock(
        Math.floor(camera.position.x),
        Math.floor(camera.position.y),
        Math.floor(camera.position.z),
      ),
    );

    const sunIntensity = Math.max(0, sunHeight);
    const twilight = Math.max(0, 1 - Math.abs(sunHeight) * 4);

    if (sunLightRef.current) {
      const sun = sunLightRef.current;
      sun.position.set(
        px + sunHorizontal * ORBIT_RADIUS,
        py + sunHeight * ORBIT_RADIUS,
        pz + 38,
      );
      sun.target.position.set(px, py, pz);
      sun.target.updateMatrixWorld();

      sun.intensity = camUnderwater
        ? sunIntensity * 0.45
        : sunIntensity * 1.15;

      // Nachts und unter Wasser Schatten deaktivieren (massiver FPS-Gewinn auf Mobile/iPad)
      sun.castShadow = !camUnderwater && sunIntensity > 0.06;

      if (twilight > 0.05) {
        sun.color.setRGB(1.0, 0.72 + sunIntensity * 0.28, 0.55 + sunIntensity * 0.42);
      } else {
        sun.color.setRGB(1.0, 0.98, 0.92);
      }

      if (!shadowConfigured.current && sun.shadow) {
        sun.shadow.mapSize.width = 1024;
        sun.shadow.mapSize.height = 1024;
        sun.shadow.camera.near = 10;
        sun.shadow.camera.far = 280;
        sun.shadow.camera.left = -44;
        sun.shadow.camera.right = 44;
        sun.shadow.camera.top = 44;
        sun.shadow.camera.bottom = -44;
        sun.shadow.bias = -0.0006;
        sun.shadow.camera.updateProjectionMatrix();
        shadowConfigured.current = true;
      }
    }

    if (ambientRef.current) {
      ambientRef.current.intensity = camUnderwater
        ? 0.65
        : 0.22 + sunIntensity * 0.48;
      if (camUnderwater) {
        ambientRef.current.color.set('#4c88e8');
      } else {
        ambientRef.current.color.set('#ffffff');
      }
    }

    if (hemiRef.current) {
      hemiRef.current.intensity = camUnderwater
        ? 0.45
        : 0.16 + sunIntensity * 0.34;
    }

    if (sunMeshRef.current) {
      sunMeshRef.current.visible = !camUnderwater && sunHeight > -0.15;
      sunMeshRef.current.position.set(
        px + sunHorizontal * (ORBIT_RADIUS + 20),
        py + sunHeight * (ORBIT_RADIUS + 20),
        pz + 38,
      );
      sunMeshRef.current.lookAt(px, py, pz);
    }

    if (moonMeshRef.current) {
      moonMeshRef.current.visible = !camUnderwater && sunHeight < 0.15;
      moonMeshRef.current.position.set(
        px - sunHorizontal * (ORBIT_RADIUS + 20),
        py - sunHeight * (ORBIT_RADIUS + 20),
        pz - 38,
      );
      moonMeshRef.current.lookAt(px, py, pz);
    }

    if (camUnderwater) {
      scene.background = underwaterColor.current;
      if (scene.fog instanceof THREE.Fog) {
        scene.fog.color.copy(underwaterColor.current);
        scene.fog.near = 1.5;
        scene.fog.far = 26;
      }
    } else {
      const dayFactor = Math.max(0, Math.min(1, (sunHeight + 0.15) / 0.45));
      skyColor.current.setRGB(
        0.04 + dayFactor * 0.51 + twilight * 0.28,
        0.06 + dayFactor * 0.72 + twilight * 0.10,
        0.14 + dayFactor * 0.77,
      );
      fogColor.current.copy(skyColor.current);
      scene.background = skyColor.current;

      if (scene.fog instanceof THREE.Fog) {
        scene.fog.color.copy(fogColor.current);
        const maxDist = Math.max(220, camera.far - 64);
        scene.fog.near = Math.max(16, maxDist - 64);
        scene.fog.far = maxDist + 16;
      }
    }
  });

  return (
    <>
      <ambientLight ref={ambientRef} intensity={0.65} />
      <hemisphereLight ref={hemiRef} args={['#9fd4f5', '#4b5d3b', 0.42]} />
      <directionalLight ref={sunLightRef} intensity={1.15} castShadow />

      <mesh ref={sunMeshRef} frustumCulled={false}>
        <planeGeometry args={[18, 18]} />
        <meshBasicMaterial color="#fff3b0" fog={false} />
      </mesh>

      <mesh ref={moonMeshRef} frustumCulled={false}>
        <planeGeometry args={[14, 14]} />
        <meshBasicMaterial color="#dbe8ff" fog={false} />
      </mesh>
    </>
  );
}

