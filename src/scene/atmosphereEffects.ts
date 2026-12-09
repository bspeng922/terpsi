import * as THREE from 'three';
import type { Atmosphere } from './backdrops';

const TAU = Math.PI * 2;
const TEXTURE_SIZE = 96;

function drawButterflyWing(ctx: CanvasRenderingContext2D) {
  ctx.translate(0, 48);
  ctx.scale(2, 1);
  const wing = ctx.createLinearGradient(1, 12, 42, -28);
  wing.addColorStop(0, '#719bb5');
  wing.addColorStop(0.5, '#bab0fa');
  wing.addColorStop(1, '#c7fff1');
  ctx.fillStyle = wing;
  ctx.strokeStyle = '#6a5c96';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 7);
  ctx.bezierCurveTo(5, -18, 20, -37, 39, -37);
  ctx.bezierCurveTo(49, -34, 46, -5, 25, 5);
  ctx.bezierCurveTo(43, 10, 29, 34, 12, 28);
  ctx.quadraticCurveTo(2, 25, 0, 7);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#e8fff3';
  ctx.beginPath();
  ctx.moveTo(6, 9);
  ctx.quadraticCurveTo(18, -4, 33, -24);
  ctx.moveTo(8, 10);
  ctx.quadraticCurveTo(15, 13, 23, 20);
  ctx.stroke();
}

function drawButterflyBody(ctx: CanvasRenderingContext2D) {
  ctx.translate(48, 48);
  ctx.strokeStyle = '#57486f';
  ctx.lineCap = 'round';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.lineTo(0, 22);
  ctx.stroke();
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-7, -21);
  ctx.quadraticCurveTo(-5, -20, 0, -10);
  ctx.quadraticCurveTo(5, -20, 7, -21);
  ctx.stroke();
}

function drawPetal(ctx: CanvasRenderingContext2D) {
  const petal = ctx.createLinearGradient(28, 16, 64, 80);
  petal.addColorStop(0, '#fff0ef');
  petal.addColorStop(0.5, '#f6b1cc');
  petal.addColorStop(1, '#c96b98');
  ctx.fillStyle = petal;
  ctx.strokeStyle = '#bf7298';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(47, 82);
  ctx.bezierCurveTo(22, 69, 12, 40, 23, 20);
  ctx.quadraticCurveTo(34, 6, 48, 20);
  ctx.quadraticCurveTo(60, 7, 73, 21);
  ctx.bezierCurveTo(85, 44, 70, 73, 47, 82);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 255, 255, .6)';
  ctx.beginPath();
  ctx.moveTo(48, 76);
  ctx.quadraticCurveTo(39, 56, 45, 34);
  ctx.stroke();
}

function drawStar(ctx: CanvasRenderingContext2D) {
  const glow = ctx.createRadialGradient(48, 48, 4, 48, 48, 46);
  glow.addColorStop(0, '#fff8ce');
  glow.addColorStop(0.43, 'rgba(245, 187, 91, .38)');
  glow.addColorStop(1, 'rgba(245, 187, 91, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);

  ctx.beginPath();
  ctx.moveTo(48, 12);
  ctx.quadraticCurveTo(52, 43, 80, 48);
  ctx.quadraticCurveTo(53, 51, 48, 85);
  ctx.quadraticCurveTo(43, 52, 16, 48);
  ctx.quadraticCurveTo(44, 44, 48, 12);
  ctx.fillStyle = '#fff6d0';
  ctx.strokeStyle = '#e3ae64';
  ctx.lineWidth = 2;
  ctx.fill();
  ctx.stroke();
}

function drawSnowflake(ctx: CanvasRenderingContext2D) {
  ctx.translate(48, 48);
  ctx.beginPath();
  for (let branch = 0; branch < 6; branch++) {
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -40);
    ctx.moveTo(-9, -28);
    ctx.lineTo(0, -20);
    ctx.lineTo(9, -28);
    ctx.moveTo(-7, -36);
    ctx.lineTo(0, -30);
    ctx.lineTo(7, -36);
    ctx.rotate(TAU / 6);
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#699dcd';
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.strokeStyle = '#eefaff';
  ctx.lineWidth = 3;
  ctx.stroke();
}

const PARTICLE_STYLES = {
  butterflies: { draw: drawButterflyBody, count: 7, size: 0.16, fall: 0 },
  petals: { draw: drawPetal, count: 12, size: 0.12, fall: 0.13 },
  stars: { draw: drawStar, count: 14, size: 0.14, fall: 0 },
  snow: { draw: drawSnowflake, count: 14, size: 0.13, fall: 0.095 },
} satisfies Record<Atmosphere, { draw: (ctx: CanvasRenderingContext2D) => void; count: number; size: number; fall: number }>;

const MAX_PARTICLES = 28;

function makeTexture(draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TEXTURE_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  draw(ctx);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createAtmosphereEffects(parent: THREE.Group) {
  const geometry = new THREE.PlaneGeometry(1, 1);
  const material = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.86, depthWrite: false, toneMapped: false });
  const sprites = new THREE.InstancedMesh(geometry, material, MAX_PARTICLES);
  sprites.visible = false;
  sprites.frustumCulled = false;
  sprites.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  // Each wing is hinged at x=0 in its geometry. Two instances share the same texture.
  const wingGeometry = new THREE.PlaneGeometry(0.5, 1).translate(0.25, 0, 0);
  const wingMaterial = material.clone();
  wingMaterial.side = THREE.DoubleSide;
  wingMaterial.forceSinglePass = true;
  const wings = new THREE.InstancedMesh(wingGeometry, wingMaterial, PARTICLE_STYLES.butterflies.count * 4);
  wings.visible = false;
  wings.frustumCulled = false;
  wings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  parent.add(wings, sprites);

  const textures = new Map<Atmosphere, THREE.CanvasTexture>();
  const dummy = new THREE.Object3D();
  const wingRotation = new THREE.Matrix4();
  const particles = Array.from({ length: MAX_PARTICLES }, (_, index) => ({
    phase: index * 2.399963,
    height: ((index + 0.45) * 0.618034) % 1,
    lateral: (((index + 0.5) * 0.754878) % 1) * 2 - 1,
    size: 0.62 + (index % 5) * 0.13,
  }));
  let atmosphere: Atmosphere | undefined;
  let elapsed = 0;
  let placedForConcert: boolean | undefined;

  return {
    get visible() { return sprites.visible; },
    setAtmosphere(next: Atmosphere | undefined) {
      if (atmosphere === next) return;
      atmosphere = next;
      elapsed = 0;
      placedForConcert = undefined;
      sprites.visible = false;
      wings.visible = false;
      if (!next) return;

      let texture = textures.get(next);
      if (!texture) {
        texture = makeTexture(PARTICLE_STYLES[next].draw);
        if (!texture) return;
        textures.set(next, texture);
      }
      material.map = texture;
      material.needsUpdate = true;
      sprites.visible = true;
      if (next === 'butterflies') {
        wingMaterial.map ??= makeTexture(drawButterflyWing) ?? null;
        wingMaterial.needsUpdate = true;
        wings.visible = Boolean(wingMaterial.map);
      }
    },
    update(dt: number, concert: boolean, animate: boolean) {
      if (!atmosphere || !sprites.visible || (!animate && placedForConcert === concert)) return;
      placedForConcert = concert;
      if (animate) elapsed += dt;

      const { count, size, fall } = PARTICLE_STYLES[atmosphere];
      const butterfly = atmosphere === 'butterflies';
      const wide = concert ? 2.25 : 0.74;
      sprites.count = concert ? count * 2 : count;
      for (let index = 0; index < sprites.count; index++) {
        const particle = particles[index];
        const phase = particle.phase + elapsed * (butterfly ? 0.65 : 0.22);
        const height = fall ? THREE.MathUtils.euclideanModulo(particle.height - elapsed * fall, 1) : particle.height;
        const x = fall ? particle.lateral * wide + Math.sin(phase) * 0.12 : Math.cos(phase) * wide;
        const y = 0.15 + height * (concert ? 1.9 : 1.55) + (butterfly ? Math.sin(phase * 2) * 0.11 : 0);
        const z = Math.sin(phase) * 0.48;
        const fade = fall ? Math.min(1, height * 9, (1 - height) * 9) : 1;
        const twinkle = atmosphere === 'stars' ? 0.8 + Math.sin(particle.phase + elapsed * 2) * 0.2 : 1;
        const scale = size * particle.size * fade * twinkle * (concert ? 1.35 : 1);
        const roll = butterfly ? Math.sin(phase) * 0.4 : phase + (fall ? elapsed * 0.45 : 0);
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, fall ? Math.sin(phase) * 0.45 : 0, roll);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();
        sprites.setMatrixAt(index, dummy.matrix);
        if (wings.visible) {
          const fold = 0.48 + Math.sin(elapsed * 12 + particle.phase) * 0.72;
          wings.setMatrixAt(index * 2, wingRotation.makeRotationY(-fold).premultiply(dummy.matrix));
          wings.setMatrixAt(index * 2 + 1, wingRotation.makeRotationY(fold - Math.PI).premultiply(dummy.matrix));
        }
      }
      sprites.instanceMatrix.needsUpdate = true;
      if (wings.visible) {
        wings.count = sprites.count * 2;
        wings.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      parent.remove(wings, sprites);
      wings.dispose();
      wingGeometry.dispose();
      wingMaterial.map?.dispose();
      wingMaterial.dispose();
      sprites.dispose();
      geometry.dispose();
      material.dispose();
      for (const texture of textures.values()) texture.dispose();
    },
  };
}
