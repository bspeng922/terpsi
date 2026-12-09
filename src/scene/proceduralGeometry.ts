/**
 * ProceduralGeometry — Pure Three.js texture and geometry builders for Terpsi's
 * fallback procedural avatars (iris, blush, fabric bump, sculpted head, locks, boots).
 *
 * CALLING SPEC:
 *   makeBag() / trackGeo / trackMat / trackTex / shadeColor
 *   createIrisTexture / createBlushTexture / createFabricBumpTexture
 *   createHeadGeometry / createAlmondEyeShape / createCurveTube / createTaperedLockGeometry
 *   createLeafGeometry / createEarGeometry / profileRadiusAt / createBootGeometry
 *   Side effects: Allocates Three.js geometries and CanvasTextures tracked in BuildBag.
 */
import * as THREE from 'three';

export interface BuildBag {
  geometries: Set<THREE.BufferGeometry>;
  materials: Set<THREE.Material>;
  textures: Set<THREE.Texture>;
}

export function makeBag(): BuildBag {
  return { geometries: new Set(), materials: new Set(), textures: new Set() };
}

export function trackGeo<T extends THREE.BufferGeometry>(bag: BuildBag, geometry: T): T {
  bag.geometries.add(geometry);
  return geometry;
}

export function trackMat<T extends THREE.Material>(bag: BuildBag, material: T): T {
  bag.materials.add(material);
  return material;
}

export function trackTex<T extends THREE.Texture>(bag: BuildBag, texture: T): T {
  bag.textures.add(texture);
  return texture;
}

export function shadeColor(hex: string, amount: number): string {
  const color = new THREE.Color(hex);
  if (amount < 0) color.multiplyScalar(1 + amount);
  else color.lerp(new THREE.Color('#ffffff'), amount);
  return `#${color.getHexString()}`;
}

export function createIrisTexture(hexColor: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 256);

    const base = ctx.createRadialGradient(128, 118, 8, 128, 128, 124);
    base.addColorStop(0, '#171b26');
    base.addColorStop(0.22, '#141926');
    base.addColorStop(0.3, hexColor);
    base.addColorStop(0.62, hexColor);
    base.addColorStop(0.86, shadeColor(hexColor, -0.34));
    base.addColorStop(1, '#141926');
    ctx.fillStyle = base;
    ctx.beginPath();
    ctx.arc(128, 128, 124, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(128, 128, 118, 0, Math.PI * 2);
    ctx.clip();
    for (let i = 0; i < 64; i++) {
      const angle = (i / 64) * Math.PI * 2 + Math.sin(i * 2.7) * 0.02;
      const inner = 40 + (i % 5) * 4;
      const outer = 108 + (i % 7) * 2;
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(10,14,22,0.22)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(128 + Math.cos(angle) * inner, 128 + Math.sin(angle) * inner);
      ctx.lineTo(128 + Math.cos(angle) * outer, 128 + Math.sin(angle) * outer);
      ctx.stroke();
    }
    ctx.restore();

    ctx.fillStyle = '#0d1018';
    ctx.beginPath();
    ctx.arc(128, 128, 38, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(9,11,18,0.85)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(128, 128, 116, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(128, 160, 62, 0.12 * Math.PI, 0.88 * Math.PI);
    ctx.fillStyle = 'rgba(255, 250, 232, 0.34)';
    ctx.fill();

    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.beginPath();
    ctx.arc(92, 84, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.arc(166, 156, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath();
    ctx.arc(160, 66, 7, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function createBlushTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const gradient = ctx.createRadialGradient(64, 48, 4, 64, 48, 58);
    gradient.addColorStop(0, 'rgba(240, 120, 128, 0.62)');
    gradient.addColorStop(0.55, 'rgba(240, 138, 142, 0.25)');
    gradient.addColorStop(1, 'rgba(240, 150, 150, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 96);
    ctx.strokeStyle = 'rgba(214, 96, 104, 0.42)';
    ctx.lineWidth = 2;
    for (const offset of [-14, 0, 14]) {
      ctx.beginPath();
      ctx.moveTo(52 + offset, 58);
      ctx.lineTo(74 + offset, 34);
      ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createFabricBumpTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#8f8f8f';
    for (let y = 0; y < 128; y += 4) ctx.fillRect(0, y, 128, 1);
    ctx.fillStyle = '#737373';
    for (let x = 0; x < 128; x += 4) ctx.fillRect(x, 0, 1, 128);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(5, 5);
  return texture;
}

export function createHeadGeometry(radius: number, chibi: boolean): THREE.BufferGeometry {
  const geometry = new THREE.SphereGeometry(radius, 48, 40);
  const position = geometry.attributes.position;
  const vertex = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    vertex.fromBufferAttribute(position, i);
    const normalizedY = vertex.y / radius;
    const lower = Math.max(0, -normalizedY);
    const jaw = 1 - lower * lower * (chibi ? 0.24 : 0.34);
    vertex.x *= jaw;
    if (vertex.z > 0) {
      vertex.z *= 0.965 - lower * 0.1;
      vertex.z *= 1 - Math.max(0, 0.3 - Math.abs(normalizedY)) * 0.06;
    } else {
      vertex.z *= 1.035;
    }
    vertex.y *= chibi ? 0.95 : 0.98;
    position.setXYZ(i, vertex.x, vertex.y, vertex.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function createAlmondEyeShape(width: number, height: number): THREE.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(-width * 0.5, 0);
  shape.quadraticCurveTo(-width * 0.2, height * 0.98, width * 0.12, height * 0.86);
  shape.quadraticCurveTo(width * 0.4, height * 0.62, width * 0.5, 0);
  shape.quadraticCurveTo(width * 0.22, -height * 0.66, -width * 0.04, -height * 0.7);
  shape.quadraticCurveTo(-width * 0.34, -height * 0.55, -width * 0.5, 0);
  return shape;
}

export function createCurveTube(curve: THREE.Curve<THREE.Vector3>, radius: number, segments = 16): THREE.TubeGeometry {
  return new THREE.TubeGeometry(curve, segments, radius, 6, false);
}

export function createTaperedLockGeometry(
  curve: THREE.Curve<THREE.Vector3>,
  options: { radius: number; flatten?: number; segments?: number; radial?: number },
): THREE.BufferGeometry {
  const segments = options.segments ?? 16;
  const radial = options.radial ?? 8;
  const flatten = options.flatten ?? 0.6;
  const positions: number[] = [];
  const indices: number[] = [];
  const point = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const widthAxis = new THREE.Vector3();
  const depthAxis = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 0, 1);

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPointAt(t, point);
    curve.getTangentAt(t, tangent).normalize();
    widthAxis.crossVectors(tangent, worldUp);
    if (widthAxis.lengthSq() < 1e-5) widthAxis.set(1, 0, 0);
    widthAxis.normalize();
    depthAxis.crossVectors(widthAxis, tangent).normalize();
    const radius = options.radius * (1 - Math.pow(t, 1.7)) * (0.88 + Math.sin(Math.PI * Math.min(1, t * 1.1)) * 0.18);
    for (let j = 0; j < radial; j++) {
      const angle = (j / radial) * Math.PI * 2;
      offset.copy(widthAxis).multiplyScalar(Math.cos(angle) * radius)
        .addScaledVector(depthAxis, Math.sin(angle) * radius * flatten);
      positions.push(point.x + offset.x, point.y + offset.y, point.z + offset.z);
    }
  }

  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j;
      const b = i * radial + ((j + 1) % radial);
      const c = (i + 1) * radial + j;
      const d = (i + 1) * radial + ((j + 1) % radial);
      indices.push(a, c, b, b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function createLeafGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.quadraticCurveTo(0.034, 0.034, 0.01, 0.092);
  shape.quadraticCurveTo(-0.026, 0.044, 0, 0);
  return new THREE.ExtrudeGeometry(shape, {
    depth: 0.008,
    bevelEnabled: true,
    bevelThickness: 0.0025,
    bevelSize: 0.0025,
    bevelSegments: 1,
  });
}

export function createEarGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(-0.028, 0.04, -0.022, 0.11, 0.008, 0.15);
  shape.bezierCurveTo(0.034, 0.11, 0.03, 0.045, 0.008, 0);
  shape.lineTo(0, 0);
  return new THREE.ExtrudeGeometry(shape, {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 2,
    curveSegments: 10,
  });
}

export function profileRadiusAt(profile: THREE.Vector2[], y: number): number {
  if (y <= profile[0].y) return profile[0].x;
  for (let i = 1; i < profile.length; i++) {
    const lower = profile[i - 1];
    const upper = profile[i];
    if (y <= upper.y) {
      const t = (y - lower.y) / Math.max(upper.y - lower.y, 1e-5);
      return THREE.MathUtils.lerp(lower.x, upper.x, t);
    }
  }
  return profile[profile.length - 1].x;
}

export function createBootGeometry(length: number, width: number, height: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-width * 0.42, height * 0.2);
  shape.quadraticCurveTo(-width * 0.5, -height * 0.3, -width * 0.28, -height * 0.42);
  shape.lineTo(width * 0.42, -height * 0.42);
  shape.quadraticCurveTo(width * 0.52, -height * 0.2, width * 0.3, height * 0.2);
  shape.quadraticCurveTo(width * 0.1, height * 0.4, -width * 0.12, height * 0.34);
  shape.quadraticCurveTo(-width * 0.3, height * 0.3, -width * 0.42, height * 0.2);
  return new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: height * 0.16,
    bevelSize: width * 0.06,
    bevelSegments: 3,
    curveSegments: 12,
  });
}
