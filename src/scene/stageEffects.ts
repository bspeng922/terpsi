import * as THREE from 'three';
import type { AudioAnalysisFrame } from '../types/terpsi';
import type { BackdropTheme } from './backdrops';

const TAU = Math.PI * 2;
const BAR_COUNT = 48;
const MOTE_COUNT = 18;
const SPARK_COUNT = 12;
const PULSE_LIFETIME = 620;
const SPARK_LIFETIME = 780;

function starGeometry() {
  const shape = new THREE.Shape();
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    const radius = i % 2 === 0 ? 1 : 0.28;
    const x = Math.sin(angle) * radius;
    const y = Math.cos(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

export function createStageEffects(parent: THREE.Group, theme: BackdropTheme) {
  const group = new THREE.Group();
  group.visible = false;
  parent.add(group);
  const dummy = new THREE.Object3D();

  const barGeo = new THREE.BoxGeometry(0.024, 1, 0.035);
  const barMat = new THREE.MeshLambertMaterial({
    color: theme.accent, emissive: theme.accent,
  });
  const bars = new THREE.InstancedMesh(barGeo, barMat, BAR_COUNT);
  bars.position.y = 0.024;
  bars.frustumCulled = false;
  bars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const moteGeo = new THREE.OctahedronGeometry(0.022);
  const moteMat = new THREE.MeshBasicMaterial({
    color: theme.rim, transparent: true, opacity: 0.7, depthWrite: false,
  });
  const motes = new THREE.InstancedMesh(moteGeo, moteMat, MOTE_COUNT);
  motes.frustumCulled = false;
  motes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const ringGeo = new THREE.RingGeometry(0.94, 1, 64);
  const floorMat = new THREE.MeshBasicMaterial({
    color: theme.rim, side: THREE.DoubleSide, transparent: true, opacity: 0.23, depthWrite: false, forceSinglePass: true,
  });
  const floor = new THREE.Mesh(ringGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.022;
  floor.scale.setScalar(0.48);
  const waves = [0, 1].map((index) => {
    const material = floorMat.clone();
    const mesh = new THREE.Mesh(ringGeo, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.027 + index * 0.002;
    mesh.visible = false;
    group.add(mesh);
    return { mesh, material, startedAt: -Infinity };
  });

  const sparkGeo = starGeometry();
  const sparkMat = new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
  });
  const sparks = new THREE.InstancedMesh(sparkGeo, sparkMat, SPARK_COUNT);
  sparks.frustumCulled = false;
  sparks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(bars, floor, motes, sparks);

  let nextWave = 0;
  let lastSpark = -Infinity;
  let lastPreviewBeat = -1;
  let sparkRotation = 0;
  const accent = new THREE.Color();
  const rim = new THREE.Color();

  function setTheme(next: BackdropTheme) {
    accent.setHex(next.accent);
    rim.setHex(next.rim);
    barMat.color.copy(accent);
    barMat.emissive.copy(accent);
    moteMat.color.copy(rim);
    floorMat.color.copy(rim);
    waves[0].material.color.copy(accent);
    waves[1].material.color.copy(rim);
    for (let i = 0; i < SPARK_COUNT; i++) sparks.setColorAt(i, i % 3 === 0 ? rim : accent);
    if (sparks.instanceColor) sparks.instanceColor.needsUpdate = true;
  }
  setTheme(theme);

  return {
    setTheme,
    update(audio: AudioAnalysisFrame, now: number, enabled: boolean, chorus: boolean, previewBeat: number | null) {
      const preview = previewBeat !== null;
      group.visible = enabled && (audio.isPlaying || preview);
      const beat = preview ? Math.floor(previewBeat) : -1;
      const previewPulse = preview && beat !== lastPreviewBeat;
      lastPreviewBeat = beat;

      if (!group.visible) {
        for (const wave of waves) wave.startedAt = -Infinity;
        lastSpark = -Infinity;
        return;
      }

      const bass = audio.isPlaying ? THREE.MathUtils.clamp(audio.bass, 0, 1) : 0.45;
      const high = audio.isPlaying ? THREE.MathUtils.clamp(audio.high, 0, 1) : 0.28;
      if (audio.isBeat || previewPulse) {
        waves[nextWave].startedAt = now;
        nextWave = (nextWave + 1) % waves.length;
        if ((chorus || preview) && now - lastSpark >= SPARK_LIFETIME) {
          lastSpark = now;
          sparkRotation += 0.37;
        }
      }

      const spin = now * 0.00016;
      const floorRadius = 0.55 + bass * 0.07;
      for (let i = 0; i < BAR_COUNT; i++) {
        const angle = i / BAR_COUNT * TAU + spin;
        const bin = audio.isPlaying ? audio.bins[i] ?? 0 : 0.2 + Math.sin(angle * 3 + now * 0.005) * 0.14;
        const height = 0.025 + bin * 0.24;
        dummy.position.set(Math.cos(angle) * floorRadius, height * 0.5, Math.sin(angle) * floorRadius);
        dummy.rotation.set(0, -angle + Math.PI / 2, 0);
        dummy.scale.set(1, height, 1);
        dummy.updateMatrix();
        bars.setMatrixAt(i, dummy.matrix);
      }
      bars.instanceMatrix.needsUpdate = true;
      barMat.emissiveIntensity = 0.35 + bass * 0.8;

      for (let i = 0; i < MOTE_COUNT; i++) {
        const angle = i / MOTE_COUNT * TAU - spin * (2 + (i % 3) * 0.3);
        const height = (now * 0.00029 + i * 0.17) % 1;
        const radius = 0.58 + (i % 5) * 0.052;
        dummy.position.set(Math.cos(angle) * radius, 0.13 + height * 1.62, Math.sin(angle) * radius);
        dummy.rotation.set(angle, -angle, 0);
        dummy.scale.setScalar((0.52 + high * 0.7) * Math.sin(height * Math.PI));
        dummy.updateMatrix();
        motes.setMatrixAt(i, dummy.matrix);
      }
      motes.instanceMatrix.needsUpdate = true;

      for (const { mesh, material, startedAt } of waves) {
        const age = (now - startedAt) / PULSE_LIFETIME;
        mesh.visible = age < 1;
        if (!mesh.visible) continue;
        mesh.scale.setScalar(0.48 + 0.36 * (1 - (1 - age) ** 2));
        material.opacity = (1 - age) ** 2 * (0.52 + bass * 0.23);
      }

      const sparkAge = (now - lastSpark) / SPARK_LIFETIME;
      sparks.visible = sparkAge < 1;
      if (sparks.visible) {
        sparkMat.opacity = Math.sin(Math.PI * sparkAge) * 0.85;
        for (let i = 0; i < SPARK_COUNT; i++) {
          const angle = i / SPARK_COUNT * TAU + sparkRotation;
          const radius = 0.43 + 0.36 * sparkAge;
          const height = 0.28 + (i % 4) * 0.26 + 0.28 * sparkAge;
          dummy.position.set(Math.cos(angle) * radius, height, Math.sin(angle) * radius);
          dummy.rotation.set(0, 0, angle + sparkAge);
          dummy.scale.setScalar((0.025 + (i % 3) * 0.009) * (1 - sparkAge * 0.35));
          dummy.updateMatrix();
          sparks.setMatrixAt(i, dummy.matrix);
        }
        sparks.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      parent.remove(group);
      for (const mesh of [bars, motes, sparks]) mesh.dispose();
      for (const geometry of [barGeo, moteGeo, ringGeo, sparkGeo]) geometry.dispose();
      for (const material of [barMat, moteMat, floorMat, sparkMat, ...waves.map((wave) => wave.material)]) {
        material.dispose();
      }
    },
  };
}
