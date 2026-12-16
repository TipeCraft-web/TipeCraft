import { useEffect, useMemo, useRef } from 'react';
import { getMasterGain } from './blockSounds';
import { useSettings } from './settings';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { isWaterBlock } from './blocks';
import { Biome } from './biomes';
import { getBiomeAt, SEA_LEVEL, worldManager } from './worldGen';
import { activeMultiplayerSession, type TimeSyncMessage } from './multiplayer';

export interface DayNightProps {
  playerPosRef: React.MutableRefObject<{ x: number; y: number; z: number }>;
  dayTimeRef: React.MutableRefObject<number>;
  isUnderwater?: boolean;
  viewDistance?: number;
}

type WeatherType = 'clear' | 'rain';

let sharedAudioCtx: AudioContext | null = null;
let rainGainNode: GainNode | null = null;
let rainFilterNode: BiquadFilterNode | null = null;
let rainNoiseStarted = false;

function updateRainAudio(volume: number, muffled: boolean): void {
  if (typeof window === 'undefined') return;
  if (volume <= 0.002) {
    if (rainGainNode && sharedAudioCtx) {
      rainGainNode.gain.setTargetAtTime(0, sharedAudioCtx.currentTime, 0.15);
    }
    return;
  }

  try {
    const BrowserAudio =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!BrowserAudio) return;

    if (!sharedAudioCtx) {
      sharedAudioCtx = new BrowserAudio();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    if (sharedAudioCtx.state !== 'running') return;

    if (!rainNoiseStarted) {
      const sampleRate = sharedAudioCtx.sampleRate;
      const bufferSize = sampleRate * 2;
      const buffer = sharedAudioCtx.createBuffer(1, bufferSize, sampleRate);
      const output = buffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        output[i] = (lastOut + 0.04 * white) / 1.04;
        lastOut = output[i];
        output[i] *= 2.8;
      }

      const source = sharedAudioCtx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      rainFilterNode = sharedAudioCtx.createBiquadFilter();
      rainFilterNode.type = 'lowpass';
      rainFilterNode.frequency.value = 680;

      rainGainNode = sharedAudioCtx.createGain();
      rainGainNode.gain.value = 0;

      source.connect(rainFilterNode);
      rainFilterNode.connect(rainGainNode);
      rainGainNode.connect(getMasterGain(sharedAudioCtx));
      source.start();
      rainNoiseStarted = true;
    }

    if (rainFilterNode && rainGainNode) {
      const targetFreq = muffled ? 260 : 680;
      rainFilterNode.frequency.setTargetAtTime(targetFreq, sharedAudioCtx.currentTime, 0.2);
      rainGainNode.gain.setTargetAtTime(volume * 0.14, sharedAudioCtx.currentTime, 0.2);
    }
  } catch {
    // Audio blockiert oder nicht verfügbar
  }
}

function createRainStreakTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 8, 32);
    for (let y = 0; y < 32; y += 4) {
      const alpha = y < 4 || y >= 28 ? 0.55 : 0.92;
      ctx.fillStyle = y % 8 === 0 ? `rgba(110, 175, 255, ${alpha})` : `rgba(75, 145, 245, ${alpha})`;
      ctx.fillRect(2, y, 4, 4);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  return tex;
}

function createSnowPixelTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = 8;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 8, 8);
    ctx.fillStyle = 'rgba(245, 250, 255, 0.95)';
    ctx.fillRect(2, 1, 4, 6);
    ctx.fillRect(1, 2, 6, 4);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(2, 2, 4, 4);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  return tex;
}

function resolveChunkRenderDistance(propDistance?: number): number {
  if (typeof propDistance === 'number' && Number.isFinite(propDistance) && propDistance >= 4) {
    return propDistance;
  }
  const loadedCount = worldManager.chunks.size;
  if (loadedCount > 16) {
    const estimatedRadius = Math.round((Math.sqrt(loadedCount) - 1) * 0.5);
    if (estimatedRadius >= 5 && estimatedRadius <= 32) {
      return estimatedRadius;
    }
  }
  return 12;
}

export function DayNight({
  playerPosRef,
  dayTimeRef,
  isUnderwater = false,
  viewDistance,
}: DayNightProps) {
  const { scene, camera } = useThree();
  const { shadows, particles, fogEnabled } = useSettings();

  const dirLightRef = useRef<THREE.DirectionalLight>(null);
  const ambientLightRef = useRef<THREE.AmbientLight>(null);
  const sunMeshRef = useRef<THREE.Mesh>(null);
  const moonMeshRef = useRef<THREE.Mesh>(null);
  const rainMeshRef = useRef<THREE.InstancedMesh>(null);
  const snowMeshRef = useRef<THREE.InstancedMesh>(null);
  const starsRef = useRef<THREE.Points>(null);

  const lastSeedRef = useRef<number | null>(null);
  const hasSpawnedRef = useRef(false);
  const lastObservedTimeRef = useRef<number>(0.28);
  const syncTimerRef = useRef<number>(0);

  const weatherRef = useRef<WeatherType>('clear');
  const weatherTimerRef = useRef<number>(260 + Math.random() * 240);
  const rainBlendRef = useRef<number>(0);
  const rainHeightCacheRef = useRef(new Map<string, number>());
  const rainHeightCacheTimerRef = useRef(0);

  const skyColor = useMemo(() => new THREE.Color('#78a7ff'), []);
  const nightSkyColor = useMemo(() => new THREE.Color('#02040c'), []);
  const duskSkyColor = useMemo(() => new THREE.Color('#d96b43'), []);
  const rainSkyColor = useMemo(() => new THREE.Color('#4c586b'), []);
  const rainNightSkyColor = useMemo(() => new THREE.Color('#040710'), []);
  const snowSkyColor = useMemo(() => new THREE.Color('#bcc7d6'), []);
  const underwaterColor = useMemo(() => new THREE.Color('#1346a0'), []);
  const tempColor = useMemo(() => new THREE.Color(), []);
  const dummyObj = useMemo(() => new THREE.Object3D(), []);

  const rainTexture = useMemo(() => createRainStreakTexture(), []);
  const snowTexture = useMemo(() => createSnowPixelTexture(), []);

  const PARTICLE_COUNT = 850;
  const particleOffsets = useMemo(() => {
    const arr = new Float32Array(PARTICLE_COUNT * 4);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      arr[i * 4] = (Math.random() - 0.5) * 44;
      arr[i * 4 + 1] = Math.random() * 26;
      arr[i * 4 + 2] = (Math.random() - 0.5) * 44;
      arr[i * 4 + 3] = 0.75 + Math.random() * 0.5;
    }
    return arr;
  }, []);

  const starsGeometry = useMemo(() => {
    const starCount = 1400;
    const positions = new Float32Array(starCount * 3);
    const colors = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = u * 2.0 * Math.PI;
      const phi = Math.acos(2.0 * v - 1.0);
      const r = 340;
      const y = Math.abs(r * Math.cos(phi));
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = y - 10;
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const brightness = 0.65 + Math.random() * 0.35;
      const tint = Math.random();
      colors[i * 3] = brightness * (tint > 0.85 ? 0.85 : 1.0);
      colors[i * 3 + 1] = brightness * (tint > 0.9 ? 0.92 : 1.0);
      colors[i * 3 + 2] = brightness * (tint < 0.15 ? 0.82 : 1.0);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo;
  }, []);

  // Zeit- und Wetter-Synchronisation empfangen & bei Beitritt senden
  useEffect(() => {
    const onTimeSync = (e: Event) => {
      const msg = (e as CustomEvent<TimeSyncMessage>).detail;
      if (typeof msg.dayTime === 'number' && Number.isFinite(msg.dayTime)) {
        const normalized = (((msg.dayTime % 1) + 1) % 1);
        dayTimeRef.current = normalized;
        lastObservedTimeRef.current = normalized;
        hasSpawnedRef.current = true;
      }
      if (msg.weather === 'clear' || msg.weather === 'rain') {
        weatherRef.current = msg.weather;
        weatherTimerRef.current = msg.weather === 'rain' ? 180 : 360;
      }
    };

    const onPeerConnected = (e: Event) => {
      const peerId = (e as CustomEvent<string>).detail;
      if (activeMultiplayerSession?.getRole() === 'host' && peerId) {
        activeMultiplayerSession.sendToPlayer(peerId, {
          type: 'time-sync',
          dayTime: dayTimeRef.current,
          weather: weatherRef.current,
        });
      }
    };

    window.addEventListener('tipecraft-time-sync', onTimeSync);
    window.addEventListener('tipecraft-peer-connected', onPeerConnected);
    return () => {
      window.removeEventListener('tipecraft-time-sync', onTimeSync);
      window.removeEventListener('tipecraft-peer-connected', onPeerConnected);
    };
  }, [dayTimeRef]);

  useEffect(() => {
    const w = window as unknown as {
      __setWeather?: (mode: WeatherType) => void;
      __toggleWeather?: () => WeatherType;
      __getWeather?: () => WeatherType;
    };
    w.__getWeather = () => weatherRef.current;
    w.__setWeather = (mode: WeatherType) => {
      weatherRef.current = mode;
      weatherTimerRef.current = mode === 'rain' ? 180 : 360;
      activeMultiplayerSession?.sendTimeSync(dayTimeRef.current, mode);
    };
    w.__toggleWeather = () => {
      const next: WeatherType = weatherRef.current === 'clear' ? 'rain' : 'clear';
      weatherRef.current = next;
      weatherTimerRef.current = next === 'rain' ? 180 : 360;
      activeMultiplayerSession?.sendTimeSync(dayTimeRef.current, next);
      return next;
    };
    return () => {
      updateRainAudio(0, false);
      delete w.__setWeather;
      delete w.__toggleWeather;
      delete w.__getWeather;
    };
  }, [dayTimeRef]);

  useEffect(() => {
    if (!scene.background) {
      scene.background = new THREE.Color('#78a7ff');
    }
  }, [scene]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.1);

    const currentSeed = worldManager.getWorldSeed();
    if (lastSeedRef.current !== currentSeed) {
      lastSeedRef.current = currentSeed;
      dayTimeRef.current = 0.28;
      lastObservedTimeRef.current = 0.28;
      hasSpawnedRef.current = false;
      weatherRef.current = 'clear';
      weatherTimerRef.current = 260 + Math.random() * 240;
      rainBlendRef.current = 0;
    }

    const px = playerPosRef.current?.x ?? 0;
    const py = playerPosRef.current?.y ?? 80;
    const pz = playerPosRef.current?.z ?? 0;

    const isWorldActive =
      worldManager.chunks.size > 0 &&
      (Math.abs(px) > 0.001 || Math.abs(pz) > 0.001 || py !== 80);

    const session = activeMultiplayerSession;
    const isGuest = session?.getRole() === 'guest';
    const isHost = session?.getRole() === 'host';

    if (!isWorldActive) {
      if (!isGuest) {
        dayTimeRef.current = 0.28;
        lastObservedTimeRef.current = 0.28;
        hasSpawnedRef.current = false;
      }
      updateRainAudio(0, false);
      if (rainMeshRef.current) rainMeshRef.current.visible = false;
      if (snowMeshRef.current) snowMeshRef.current.visible = false;
      if (starsRef.current) starsRef.current.visible = false;
    } else {
      if (!hasSpawnedRef.current) {
        hasSpawnedRef.current = true;
        if (!isGuest) {
          dayTimeRef.current = 0.28;
          lastObservedTimeRef.current = 0.28;
        }
      }

      // Prüfen, ob /time day oder /time night ausgeführt wurde
      const timeJump = Math.abs(dayTimeRef.current - lastObservedTimeRef.current);
      if (session && timeJump > 0.02 && timeJump < 0.98) {
        session.sendTimeSync(dayTimeRef.current, weatherRef.current);
      }

      dayTimeRef.current = (dayTimeRef.current + dt / 1200) % 1;
      lastObservedTimeRef.current = dayTimeRef.current;

      // Nur Host oder Einzelspieler steuert automatische Wetterwechsel
      if (!isGuest) {
        weatherTimerRef.current -= dt;
        if (weatherTimerRef.current <= 0) {
          if (weatherRef.current === 'clear') {
            weatherRef.current = 'rain';
            weatherTimerRef.current = 110 + Math.random() * 110;
          } else {
            weatherRef.current = 'clear';
            weatherTimerRef.current = 300 + Math.random() * 300;
          }
          if (isHost) {
            session.sendTimeSync(dayTimeRef.current, weatherRef.current);
          }
        }
      }

      // Host gleicht alle 10 Sekunden die exakte Tageszeit mit allen Spielern ab
      if (isHost) {
        syncTimerRef.current += dt;
        if (syncTimerRef.current >= 10) {
          syncTimerRef.current = 0;
          session.sendTimeSync(dayTimeRef.current, weatherRef.current);
        }
      }
    }

    const targetRain = weatherRef.current === 'rain' ? 1 : 0;
    rainBlendRef.current += (targetRain - rainBlendRef.current) * Math.min(1, dt * 0.45);
    const rainBlend = rainBlendRef.current;

    const time = dayTimeRef.current;
    const angle = (time - 0.25) * Math.PI * 2;
    const sunHeight = Math.sin(angle);
    const dayFactor = THREE.MathUtils.clamp((sunHeight + 0.15) / 0.45, 0, 1);
    const duskFactor = Math.max(0, 1 - Math.abs(sunHeight) * 4.5) * (1 - rainBlend * 0.85);

    const camBlock = worldManager.getBlock(
      Math.floor(camera.position.x),
      Math.floor(camera.position.y),
      Math.floor(camera.position.z),
    );
    const underwaterNow = isUnderwater || isWaterBlock(camBlock);

    const wx = Math.floor(camera.position.x);
    const wy = Math.floor(camera.position.y);
    const wz = Math.floor(camera.position.z);
    const currentBiome = getBiomeAt(wx, wz);

    const isDryBiome =
      currentBiome === Biome.DESERT ||
      currentBiome === Biome.SAVANNA ||
      currentBiome === Biome.MESA;
    const isSnowBiome =
      !isDryBiome &&
      (currentBiome === Biome.TAIGA ||
        (currentBiome === Biome.MOUNTAINS && wy >= 118));

    if (dirLightRef.current) {
      const sunRadius = 160;
      dirLightRef.current.position.set(
        px + Math.cos(angle) * sunRadius,
        py + Math.max(25, Math.sin(angle) * sunRadius),
        pz + 45,
      );
      dirLightRef.current.target.position.set(px, py, pz);
      dirLightRef.current.target.updateMatrixWorld();

      const clearIntensity = THREE.MathUtils.lerp(0.22, 1.80, dayFactor);
      const wetIntensity = THREE.MathUtils.lerp(0.18, 0.72, dayFactor);
      dirLightRef.current.intensity = underwaterNow
        ? 0.42
        : THREE.MathUtils.lerp(clearIntensity, wetIntensity, rainBlend);
    }

    if (ambientLightRef.current) {
      const clearAmbient = THREE.MathUtils.lerp(0.62, 1.05, dayFactor);
      const wetAmbient = THREE.MathUtils.lerp(0.45, 0.62, dayFactor);
      ambientLightRef.current.intensity = underwaterNow
        ? 0.65
        : THREE.MathUtils.lerp(clearAmbient, wetAmbient, rainBlend);
    }

    if (sunMeshRef.current && moonMeshRef.current) {
      const skyDist = 360;
      sunMeshRef.current.position.set(
        camera.position.x + Math.cos(angle) * skyDist,
        camera.position.y + Math.sin(angle) * skyDist,
        camera.position.z,
      );
      sunMeshRef.current.lookAt(camera.position);
      sunMeshRef.current.visible = !underwaterNow && sunHeight > -0.15 && rainBlend < 0.75;

      moonMeshRef.current.position.set(
        camera.position.x - Math.cos(angle) * skyDist,
        camera.position.y - Math.sin(angle) * skyDist,
        camera.position.z,
      );
      moonMeshRef.current.lookAt(camera.position);
      moonMeshRef.current.visible = !underwaterNow && sunHeight < 0.15 && rainBlend < 0.75;
    }

    if (starsRef.current) {
      const starVisibility = (1 - dayFactor) * (1 - rainBlend * 0.95);
      starsRef.current.position.copy(camera.position);
      starsRef.current.rotation.z = time * Math.PI * 2;
      starsRef.current.visible = !underwaterNow && isWorldActive && starVisibility > 0.05;
      const starMat = starsRef.current.material as THREE.PointsMaterial;
      if (starMat) {
        starMat.opacity = THREE.MathUtils.clamp(starVisibility * 0.95, 0, 0.95);
      }
    }

    if (underwaterNow) {
      tempColor.copy(underwaterColor);
    } else {
      tempColor.copy(nightSkyColor).lerp(skyColor, dayFactor);
      if (duskFactor > 0.01) {
        tempColor.lerp(duskSkyColor, duskFactor * 0.55);
      }
      if (rainBlend > 0.01) {
        const targetWeatherSky = isSnowBiome ? snowSkyColor : rainSkyColor;
        const wetSky = rainNightSkyColor.clone().lerp(targetWeatherSky, dayFactor);
        tempColor.lerp(wetSky, rainBlend * 0.85);
      }
    }

    if (scene.background instanceof THREE.Color) {
      scene.background.copy(tempColor);
    }

    // Nebel nur, wenn in den Optionen aktiviert (unter Wasser immer)
    const wantFog = fogEnabled || underwaterNow;
    if (wantFog && !scene.fog) {
      scene.fog = new THREE.Fog(tempColor.clone(), 140, 210);
    } else if (!wantFog && scene.fog) {
      scene.fog = null;
    }

    if (scene.fog instanceof THREE.Fog) {
      scene.fog.color.copy(tempColor);
      if (underwaterNow) {
        scene.fog.near = 1.5;
        scene.fog.far = 26;
      } else {
        const chunkRadius = resolveChunkRenderDistance(viewDistance);
        const renderBlocks = chunkRadius * 16;
        const clearNear = Math.max(80, renderBlocks * 0.78);
        const clearFar = Math.max(120, renderBlocks * 1.05);
        const wetNear = Math.min(clearNear, 28);
        const wetFar = Math.min(clearFar, 118);
        scene.fog.near = THREE.MathUtils.lerp(clearNear, wetNear, rainBlend);
        scene.fog.far = THREE.MathUtils.lerp(clearFar, wetFar, rainBlend);
      }
    }

    rainHeightCacheTimerRef.current += dt;
    if (rainHeightCacheTimerRef.current >= 0.75) {
      rainHeightCacheTimerRef.current = 0;
      rainHeightCacheRef.current.clear();
    }

    const showPrecipitation = particles && isWorldActive && !underwaterNow && !isDryBiome && rainBlend > 0.06;
    const showRain = showPrecipitation && !isSnowBiome;
    const showSnow = showPrecipitation && isSnowBiome;

    if (rainMeshRef.current) rainMeshRef.current.visible = showRain;
    if (snowMeshRef.current) snowMeshRef.current.visible = showSnow;

    if (showPrecipitation) {
      const activeMesh = showSnow ? snowMeshRef.current : rainMeshRef.current;
      const fallSpeed = showSnow ? 3.4 : 29.0;
      const activeCount = Math.floor(PARTICLE_COUNT * Math.min(1, rainBlend * 1.25));

      let hasRoofAbove = false;
      for (let checkY = wy + 1; checkY <= Math.min(wy + 20, SEA_LEVEL + 90); checkY++) {
        const bAbove = worldManager.getBlock(wx, checkY, wz);
        if (bAbove !== 0 && !isWaterBlock(bAbove)) {
          hasRoofAbove = true;
          break;
        }
      }

      if (activeMesh) {
        for (let i = 0; i < PARTICLE_COUNT; i++) {
          if (i >= activeCount) {
            dummyObj.position.set(0, -9999, 0);
            dummyObj.scale.set(0, 0, 0);
            dummyObj.updateMatrix();
            activeMesh.setMatrixAt(i, dummyObj.matrix);
            continue;
          }

          const idx = i * 4;
          const speedMult = particleOffsets[idx + 3];
          particleOffsets[idx + 1] -= fallSpeed * speedMult * dt;
          if (particleOffsets[idx + 1] < -8) {
            particleOffsets[idx + 1] = 18 + Math.random() * 4;
          }

          const driftX = showSnow
            ? Math.sin(dayTimeRef.current * 900 + i) * 0.45
            : 0;
          const driftZ = showSnow
            ? Math.cos(dayTimeRef.current * 820 + i * 1.3) * 0.45
            : 0;
          const particleX = camera.position.x + particleOffsets[idx] + driftX;
          const particleZ = camera.position.z + particleOffsets[idx + 2] + driftZ;
          const blockX = Math.floor(particleX);
          const blockZ = Math.floor(particleZ);
          const heightKey = `${blockX},${blockZ}`;
          let highestBlockY = rainHeightCacheRef.current.get(heightKey);
          if (highestBlockY === undefined) {
            highestBlockY = worldManager.getTerrainHeight(blockX, blockZ);
            rainHeightCacheRef.current.set(heightKey, highestBlockY);
          }

          if (camera.position.y + particleOffsets[idx + 1] <= highestBlockY + 1) {
            particleOffsets[idx + 1] = Math.max(18, highestBlockY + 2 - camera.position.y) + Math.random() * 4;
          }

          dummyObj.position.set(
            particleX,
            camera.position.y + particleOffsets[idx + 1],
            particleZ,
          );

          if (showSnow) {
            dummyObj.rotation.set(0, camera.rotation.y, 0);
          } else {
            const dx = camera.position.x - dummyObj.position.x;
            const dz = camera.position.z - dummyObj.position.z;
            dummyObj.rotation.set(0, Math.atan2(dx, dz), 0);
          }
          dummyObj.scale.set(1, 1, 1);
          dummyObj.updateMatrix();
          activeMesh.setMatrixAt(i, dummyObj.matrix);
        }
        activeMesh.instanceMatrix.needsUpdate = true;
      }

      updateRainAudio(showRain ? rainBlend : 0, hasRoofAbove);
    } else {
      updateRainAudio(0, false);
    }
  });

  return (
    <group>
      <ambientLight ref={ambientLightRef} intensity={1.05} />
      <directionalLight
        ref={dirLightRef}
        position={[80, 140, 45]}
        intensity={1.80}
        castShadow={shadows}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-near={10}
        shadow-camera-far={320}
        shadow-camera-left={-75}
        shadow-camera-right={75}
        shadow-camera-top={75}
        shadow-camera-bottom={-75}
        shadow-bias={-0.0005}
      />

      <mesh ref={sunMeshRef}>
        <planeGeometry args={[38, 38]} />
        <meshBasicMaterial color="#fff6cc" fog={false} side={THREE.DoubleSide} />
      </mesh>

      <mesh ref={moonMeshRef}>
        <planeGeometry args={[28, 28]} />
        <meshBasicMaterial color="#dce6ff" fog={false} side={THREE.DoubleSide} />
      </mesh>

      <points ref={starsRef} geometry={starsGeometry} frustumCulled={false} visible={false}>
        <pointsMaterial
          size={2.4}
          sizeAttenuation={false}
          vertexColors
          transparent
          opacity={0.9}
          fog={false}
          depthWrite={false}
        />
      </points>

      <instancedMesh
        ref={rainMeshRef}
        args={[undefined, undefined, PARTICLE_COUNT]}
        frustumCulled={false}
        visible={false}
      >
        <planeGeometry args={[0.045, 0.78]} />
        <meshBasicMaterial
          map={rainTexture}
          transparent
          opacity={0.82}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </instancedMesh>

      <instancedMesh
        ref={snowMeshRef}
        args={[undefined, undefined, PARTICLE_COUNT]}
        frustumCulled={false}
        visible={false}
      >
        <planeGeometry args={[0.13, 0.13]} />
        <meshBasicMaterial
          map={snowTexture}
          transparent
          opacity={0.92}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </instancedMesh>
    </group>
  );
}

export default DayNight;
