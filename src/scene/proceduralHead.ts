/**
 * ProceduralHead — Builds the sculpted head, facial expression rig, styled hair locks,
 * headphones, and floating halo for procedural fallback avatars.
 *
 * CALLING SPEC:
 *   buildProceduralHead({ spine, bag, style, materials }) -> {
 *     head, headCenterY, face, hairLeft, hairRight, hairBack, halo
 *   }
 *   Side effects: Adds head hierarchy meshes to `spine` and registers resources in `bag`.
 */
import * as THREE from 'three';
import type { FaceControls } from './avatarTypes';
import {
  type BuildBag,
  createAlmondEyeShape,
  createCurveTube,
  createEarGeometry,
  createHeadGeometry,
  createLeafGeometry,
  createTaperedLockGeometry,
  trackGeo,
} from './proceduralGeometry';

export type HairStyle = 'muse' | 'cyber' | 'bunny';

export interface ProceduralHeadStyle {
  chibi: boolean;
  hairStyle: HairStyle;
  headRadius: number;
  torsoLength: number;
}

export interface ProceduralHeadMaterials {
  skinMat: THREE.MeshStandardMaterial;
  skinShadeMat: THREE.MeshStandardMaterial;
  secondaryFabricMat: THREE.MeshStandardMaterial;
  metalAccentMat: THREE.MeshStandardMaterial;
  glowAccentMat: THREE.MeshStandardMaterial;
  visorMat: THREE.MeshStandardMaterial;
  hairMat: THREE.MeshStandardMaterial;
  hairDeepMat: THREE.MeshStandardMaterial;
  eyeWhiteMat: THREE.MeshStandardMaterial;
  irisMat: THREE.MeshStandardMaterial;
  lashMat: THREE.MeshStandardMaterial;
  mouthMat: THREE.MeshStandardMaterial;
  mouthInnerMat: THREE.MeshStandardMaterial;
  blushMat: THREE.MeshBasicMaterial;
}

export function buildProceduralHead({
  spine,
  bag,
  style,
  materials,
}: {
  spine: THREE.Group;
  bag: BuildBag;
  style: ProceduralHeadStyle;
  materials: ProceduralHeadMaterials;
}) {
  const { chibi, headRadius, torsoLength: torsoLen } = style;
  const {
    skinMat, skinShadeMat, secondaryFabricMat, metalAccentMat, glowAccentMat,
    visorMat, hairMat, hairDeepMat, eyeWhiteMat, irisMat, lashMat, mouthMat,
    mouthInnerMat, blushMat,
  } = materials;

  const neckMesh = new THREE.Mesh(
    trackGeo(bag, new THREE.CylinderGeometry(headRadius * 0.24, headRadius * 0.3, 0.07, 20)),
    skinMat,
  );
  neckMesh.position.set(0, torsoLen + 0.022, 0.004);
  spine.add(neckMesh);

  const head = new THREE.Group();
  head.position.set(0, torsoLen + 0.048, 0);
  spine.add(head);

  const headCenterY = headRadius * 0.92;
  const headGeo = trackGeo(bag, createHeadGeometry(headRadius, chibi));
  const headMesh = new THREE.Mesh(headGeo, skinMat);
  headMesh.position.set(0, headCenterY, 0);
  head.add(headMesh);

  const earGeo = trackGeo(bag, new THREE.SphereGeometry(headRadius * 0.17, 14, 12));
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(earGeo, skinShadeMat);
    ear.position.set(side * headRadius * 0.94, headCenterY - headRadius * 0.02, -headRadius * 0.02);
    ear.scale.set(0.55, 1.05, 0.8);
    head.add(ear);
  }

  /* Face ------------------------------------------------------------------ */
  const eyeWidth = headRadius * 0.54;
  const eyeHeight = headRadius * 0.4;
  const eyeX = headRadius * 0.4;
  const eyeY = headCenterY - headRadius * 0.02;
  const faceZ = Math.sqrt(Math.max(0, headRadius * headRadius - Math.pow(eyeY - headCenterY, 2))) * 0.94;

  const eyeWhiteGeo = trackGeo(bag, new THREE.ShapeGeometry(createAlmondEyeShape(eyeWidth, eyeHeight), 16));
  const irisGeo = trackGeo(bag, new THREE.CircleGeometry(eyeWidth * 0.34, 32));
  const lashTopCurve = (mirror: number) => new THREE.CatmullRomCurve3([
    new THREE.Vector3(mirror * -eyeWidth * 0.52, 0, 0),
    new THREE.Vector3(mirror * -eyeWidth * 0.2, eyeHeight * 0.92, 0),
    new THREE.Vector3(mirror * eyeWidth * 0.14, eyeHeight * 0.8, 0),
    new THREE.Vector3(mirror * eyeWidth * 0.52, 0.004, 0),
  ]);
  const lowerLashCurve = (mirror: number) => new THREE.CatmullRomCurve3([
    new THREE.Vector3(mirror * eyeWidth * 0.42, -eyeHeight * 0.08, 0),
    new THREE.Vector3(mirror * eyeWidth * 0.18, -eyeHeight * 0.62, 0),
    new THREE.Vector3(mirror * -eyeWidth * 0.08, -eyeHeight * 0.68, 0),
    new THREE.Vector3(mirror * -eyeWidth * 0.4, -eyeHeight * 0.18, 0),
  ]);
  const closedEyeCurve = (mirror: number) => new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(mirror * -eyeWidth * 0.46, 0, 0),
    new THREE.Vector3(0, eyeHeight * 1.0, 0),
    new THREE.Vector3(mirror * eyeWidth * 0.46, 0, 0),
  );
  const browCurve = (mirror: number) => new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(mirror * -headRadius * 0.19, 0, 0),
    new THREE.Vector3(mirror * headRadius * 0.01, headRadius * 0.055, 0),
    new THREE.Vector3(mirror * headRadius * 0.2, headRadius * 0.024, 0),
  );

  const makeEye = (side: -1 | 1) => {
    const eyeRoot = new THREE.Group();
    eyeRoot.position.set(side * eyeX, eyeY, faceZ + 0.003);
    eyeRoot.rotation.y = side * -0.1;
    eyeRoot.rotation.z = side * 0.02;
    head.add(eyeRoot);

    const open = new THREE.Group();
    eyeRoot.add(open);

    const white = new THREE.Mesh(eyeWhiteGeo, eyeWhiteMat);
    white.renderOrder = 2;
    open.add(white);

    const pupilPivot = new THREE.Group();
    pupilPivot.position.z = 0.0016;
    open.add(pupilPivot);

    const iris = new THREE.Mesh(irisGeo, irisMat);
    iris.scale.set(0.96, 1.1, 1);
    iris.renderOrder = 3;
    pupilPivot.add(iris);

    const lashTop = new THREE.Mesh(
      trackGeo(bag, createCurveTube(lashTopCurve(side), headRadius * 0.022, 20)),
      lashMat,
    );
    lashTop.position.z = 0.004;
    lashTop.renderOrder = 4;
    open.add(lashTop);

    const flick = new THREE.Mesh(
      trackGeo(bag, new THREE.ConeGeometry(headRadius * 0.016, headRadius * 0.075, 6)),
      lashMat,
    );
    flick.position.set(side * eyeWidth * 0.52, eyeHeight * 0.1, 0.004);
    flick.rotation.z = side * -0.9;
    flick.rotation.x = 0.2;
    flick.renderOrder = 4;
    open.add(flick);

    const lashBottom = new THREE.Mesh(
      trackGeo(bag, createCurveTube(lowerLashCurve(side), headRadius * 0.0075, 14)),
      lashMat,
    );
    lashBottom.position.z = 0.0035;
    lashBottom.renderOrder = 3;
    open.add(lashBottom);

    const closed = new THREE.Group();
    const closedLine = new THREE.Mesh(
      trackGeo(bag, createCurveTube(closedEyeCurve(side), headRadius * 0.017, 16)),
      lashMat,
    );
    closedLine.position.z = 0.004;
    closed.add(closedLine);
    const closedFlick = new THREE.Mesh(
      trackGeo(bag, new THREE.ConeGeometry(headRadius * 0.012, headRadius * 0.05, 5)),
      lashMat,
    );
    closedFlick.position.set(side * eyeWidth * 0.46, 0.002, 0.004);
    closedFlick.rotation.z = side * -0.8;
    closed.add(closedFlick);
    closed.visible = false;
    eyeRoot.add(closed);

    const browPivot = new THREE.Group();
    browPivot.position.set(side * eyeX, eyeY + headRadius * 0.27, faceZ + 0.008);
    browPivot.rotation.y = side * -0.08;
    browPivot.add(new THREE.Mesh(trackGeo(bag, createCurveTube(browCurve(side), headRadius * 0.015, 14)), hairDeepMat));
    head.add(browPivot);

    const blush = new THREE.Mesh(
      trackGeo(bag, new THREE.PlaneGeometry(eyeWidth * 1.15, eyeHeight * 0.72)),
      blushMat,
    );
    blush.position.set(side * eyeX * 1.32, eyeY - headRadius * 0.2, faceZ * 0.86);
    blush.rotation.y = side * -0.46;
    blush.rotation.z = side * 0.06;
    blush.renderOrder = 1;
    head.add(blush);

    return { open, closed, pupilPivot, browPivot, blush };
  };

  const leftEye = makeEye(-1);
  const rightEye = makeEye(1);

  const mouthY = eyeY - headRadius * 0.42;
  const mouthZ = Math.sqrt(Math.max(0, headRadius * headRadius - Math.pow(mouthY - headCenterY, 2))) * 0.93;
  const mouthGroup = new THREE.Group();
  mouthGroup.position.set(0, mouthY, mouthZ);
  head.add(mouthGroup);

  const mouthNeutral = new THREE.Mesh(
    trackGeo(bag, createCurveTube(new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-eyeWidth * 0.12, 0, 0),
      new THREE.Vector3(0, -0.002, 0),
      new THREE.Vector3(eyeWidth * 0.12, 0, 0),
    ), headRadius * 0.009, 8)),
    mouthMat,
  );
  mouthGroup.add(mouthNeutral);

  const mouthSmile = new THREE.Mesh(
    trackGeo(bag, createCurveTube(new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-eyeWidth * 0.2, 0.006, 0),
      new THREE.Vector3(0, -0.018, 0),
      new THREE.Vector3(eyeWidth * 0.2, 0.006, 0),
    ), headRadius * 0.012, 12)),
    mouthMat,
  );
  mouthSmile.visible = false;
  mouthGroup.add(mouthSmile);

  const openMouthShape = new THREE.Shape();
  openMouthShape.absellipse(0, 0, eyeWidth * 0.13, eyeHeight * 0.14, 0, Math.PI * 2, false, 0);
  const mouthOpen = new THREE.Mesh(trackGeo(bag, new THREE.ShapeGeometry(openMouthShape, 16)), mouthInnerMat);
  mouthOpen.position.y = -0.006;
  mouthOpen.visible = false;
  mouthGroup.add(mouthOpen);

  const nose = new THREE.Mesh(trackGeo(bag, new THREE.SphereGeometry(headRadius * 0.018, 8, 6)), skinShadeMat);
  nose.position.set(
    0,
    eyeY - headRadius * 0.24,
    Math.sqrt(Math.max(0, headRadius * headRadius - Math.pow(headRadius * 0.24, 2))) * 0.95,
  );
  head.add(nose);

  /* Hair ------------------------------------------------------------------ */
  const hairCapGeo = trackGeo(bag, (() => {
    const geometry = new THREE.SphereGeometry(headRadius * 1.06, 48, 30, 0, Math.PI * 2, 0, Math.PI * 0.6);
    const position = geometry.attributes.position;
    const vertex = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      vertex.fromBufferAttribute(position, i);
      const angle = Math.atan2(vertex.x, vertex.z);
      const groove = 1 + Math.sin(angle * 8 + vertex.y * 14) * 0.005;
      position.setX(i, vertex.x * groove);
      position.setZ(i, vertex.z * groove);
    }
    geometry.computeVertexNormals();
    return geometry;
  })());
  const hairCap = new THREE.Mesh(hairCapGeo, hairMat);
  hairCap.position.set(0, headCenterY + headRadius * 0.02, -headRadius * 0.02);
  hairCap.rotation.x = -0.2;
  head.add(hairCap);

  const backVolume = new THREE.Mesh(trackGeo(bag, new THREE.SphereGeometry(headRadius * 0.88, 24, 18)), hairDeepMat);
  backVolume.position.set(0, headCenterY - headRadius * 0.05, -headRadius * 0.26);
  backVolume.scale.set(1.02, 1.0, 0.82);
  head.add(backVolume);

  const hairLeft = new THREE.Group();
  hairLeft.position.set(-headRadius * 0.9, headCenterY + headRadius * 0.12, -headRadius * 0.04);
  head.add(hairLeft);

  const hairRight = new THREE.Group();
  hairRight.position.set(headRadius * 0.9, headCenterY + headRadius * 0.12, -headRadius * 0.04);
  head.add(hairRight);

  const hairBack = new THREE.Group();
  hairBack.position.set(0, headCenterY + headRadius * 0.32, -headRadius * 0.62);
  head.add(hairBack);

  const makeLock = (points: THREE.Vector3[], radius: number, flatten: number, material: THREE.Material) => {
    const curve = new THREE.CatmullRomCurve3(points);
    return new THREE.Mesh(
      trackGeo(bag, createTaperedLockGeometry(curve, { radius, flatten, segments: 16, radial: 8 })),
      material,
    );
  };

  for (let i = -4; i <= 4; i++) {
    const angle = i * 0.16;
    const length = headRadius * (0.44 - Math.abs(i) * 0.028 + (i % 2 === 0 ? 0.025 : -0.015));
    const sway = i * headRadius * 0.02;
    const lock = makeLock([
      new THREE.Vector3(0, headRadius * 0.06, headRadius * 0.01),
      new THREE.Vector3(sway * 0.5, -length * 0.5, headRadius * 0.06),
      new THREE.Vector3(sway, -length, headRadius * 0.03),
    ], headRadius * 0.052, 0.62, hairMat);
    const pivot = new THREE.Group();
    pivot.position.set(
      Math.sin(angle) * headRadius * 0.8,
      headCenterY + headRadius * 0.7,
      Math.cos(angle) * headRadius * (i % 2 === 0 ? 0.85 : 0.83),
    );
    pivot.rotation.y = angle;
    pivot.rotation.x = -0.06;
    pivot.rotation.z = -i * 0.028;
    pivot.add(lock);
    head.add(pivot);
  }

  const sideLockLength = style.hairStyle === 'cyber' ? 1.2 : 1.64;
  for (const side of [-1, 1]) {
    const pivot = side === -1 ? hairLeft : hairRight;
    pivot.add(makeLock([
      new THREE.Vector3(0, headRadius * 0.06, 0),
      new THREE.Vector3(side * headRadius * 0.08, -headRadius * sideLockLength * 0.5, headRadius * 0.04),
      new THREE.Vector3(side * headRadius * 0.03, -headRadius * sideLockLength, -headRadius * 0.02),
    ], headRadius * 0.088, 0.62, hairMat));
  }

  for (let i = -2; i <= 2; i++) {
    const length = headRadius * (1.75 - Math.abs(i) * 0.14);
    const lock = makeLock([
      new THREE.Vector3(0, headRadius * 0.05, 0),
      new THREE.Vector3(i * headRadius * 0.05, -length * 0.5, headRadius * 0.1),
      new THREE.Vector3(i * headRadius * 0.03, -length, headRadius * 0.02),
    ], headRadius * 0.1, 0.6, i % 2 === 0 ? hairMat : hairDeepMat);
    lock.position.x = i * headRadius * 0.28;
    lock.rotation.z = -i * 0.06;
    hairBack.add(lock);
  }

  if (style.hairStyle === 'muse') {
    for (const side of [-1, 1]) {
      const pivot = side === -1 ? hairLeft : hairRight;
      pivot.add(makeLock([
        new THREE.Vector3(side * headRadius * 0.04, -headRadius * 0.1, -headRadius * 0.02),
        new THREE.Vector3(side * headRadius * 0.14, -headRadius * 1.4, headRadius * 0.02),
        new THREE.Vector3(side * headRadius * 0.06, -headRadius * 2.9, -headRadius * 0.04),
      ], headRadius * 0.1, 0.66, hairDeepMat));
    }
    const leafGeo = trackGeo(bag, createLeafGeometry());
    for (let i = 0; i < 5; i++) {
      const leaf = new THREE.Mesh(leafGeo, metalAccentMat);
      leaf.position.set(
        -headRadius * 0.78 + i * headRadius * 0.12,
        headCenterY + headRadius * 0.68 + i * headRadius * 0.03,
        headRadius * 0.5 - i * headRadius * 0.06,
      );
      leaf.rotation.set(0.2, -0.4 + i * 0.16, 0.4 - i * 0.12);
      leaf.scale.setScalar(1 - i * 0.06);
      head.add(leaf);
    }
  } else if (style.hairStyle === 'cyber') {
    const visorBand = new THREE.Mesh(
      trackGeo(bag, new THREE.SphereGeometry(headRadius * 1.035, 48, 16, Math.PI * 0.1, Math.PI * 0.8, Math.PI * 0.36, Math.PI * 0.19)),
      visorMat,
    );
    visorBand.position.set(0, headCenterY + headRadius * 0.02, 0);
    visorBand.renderOrder = 2;
    head.add(visorBand);

    const templeGeo = trackGeo(bag, new THREE.SphereGeometry(headRadius * 0.032, 10, 8));
    for (const side of [-1, 1]) {
      const temple = new THREE.Mesh(templeGeo, glowAccentMat);
      temple.position.set(side * headRadius * 0.86, headCenterY + headRadius * 0.1, headRadius * 0.44);
      head.add(temple);

      const streak = makeLock([
        new THREE.Vector3(0, headRadius * 0.05, 0),
        new THREE.Vector3(side * headRadius * 0.04, -headRadius * 0.16, headRadius * 0.02),
        new THREE.Vector3(side * headRadius * 0.1, -headRadius * 0.34, headRadius * 0.01),
      ], headRadius * 0.022, 0.7, glowAccentMat);
      streak.position.set(side * headRadius * 0.5, headCenterY + headRadius * 0.46, headRadius * 0.6);
      streak.rotation.z = side * 0.35;
      head.add(streak);
    }
  } else {
    const bunGeo = trackGeo(bag, new THREE.SphereGeometry(headRadius * 0.36, 20, 16));
    for (const side of [-1, 1]) {
      const pivot = side === -1 ? hairLeft : hairRight;
      const bun = new THREE.Mesh(bunGeo, hairMat);
      bun.position.set(side * headRadius * 0.12, headRadius * 0.28, -headRadius * 0.12);
      bun.scale.set(1.05, 0.95, 1);
      pivot.add(bun);

      const bunSwirl = new THREE.Mesh(
        trackGeo(bag, new THREE.TorusGeometry(headRadius * 0.2, 0.008, 6, 24, Math.PI * 1.5)),
        glowAccentMat,
      );
      bunSwirl.position.copy(bun.position);
      bunSwirl.rotation.set(0.4, side * 0.5, 0);
      pivot.add(bunSwirl);
    }

    const earGeo = trackGeo(bag, createEarGeometry());
    const earInnerGeo = trackGeo(bag, createEarGeometry());
    for (const side of [-1, 1]) {
      const earGroup = new THREE.Group();
      earGroup.position.set(side * headRadius * 0.46, headCenterY + headRadius * 0.78, 0);
      earGroup.rotation.z = side * -0.28;
      earGroup.rotation.x = -0.12;
      const outer = new THREE.Mesh(earGeo, secondaryFabricMat);
      outer.scale.setScalar(1.15);
      const inner = new THREE.Mesh(earInnerGeo, glowAccentMat);
      inner.scale.setScalar(0.82);
      inner.position.set(0, 0.014, 0.012);
      earGroup.add(outer, inner);
      head.add(earGroup);
    }
  }

  const ahoge = new THREE.Mesh(
    trackGeo(bag, createCurveTube(new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0, headCenterY + headRadius * 0.9, -headRadius * 0.1),
      new THREE.Vector3(headRadius * 0.1, headCenterY + headRadius * 1.36, -headRadius * 0.12),
      new THREE.Vector3(headRadius * 0.34, headCenterY + headRadius * 1.22, -headRadius * 0.02),
    ), headRadius * 0.018, 14)),
    hairMat,
  );
  head.add(ahoge);

  /* Headphones & Halo ----------------------------------------------------- */
  const headband = new THREE.Mesh(
    trackGeo(bag, new THREE.TorusGeometry(headRadius * 1.13, headRadius * 0.06, 12, 48, Math.PI)),
    secondaryFabricMat,
  );
  headband.position.set(0, headCenterY + headRadius * 0.08, -headRadius * 0.01);
  headband.rotation.x = 0.12;
  head.add(headband);

  const cupBodyGeo = trackGeo(bag, new THREE.CylinderGeometry(headRadius * 0.36, headRadius * 0.31, headRadius * 0.2, 28));
  const cupRingGeo = trackGeo(bag, new THREE.TorusGeometry(headRadius * 0.29, headRadius * 0.055, 10, 28));
  const cupPadGeo = trackGeo(bag, new THREE.CylinderGeometry(headRadius * 0.3, headRadius * 0.3, headRadius * 0.06, 24));
  for (const side of [-1, 1]) {
    const cup = new THREE.Group();
    cup.position.set(side * headRadius * 1.1, headCenterY + headRadius * 0.02, -headRadius * 0.02);
    cup.rotation.z = Math.PI / 2;
    const body = new THREE.Mesh(cupBodyGeo, secondaryFabricMat);
    const ring = new THREE.Mesh(cupRingGeo, glowAccentMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = side * headRadius * 0.11;
    const pad = new THREE.Mesh(cupPadGeo, hairDeepMat);
    pad.position.y = -side * headRadius * 0.12;
    cup.add(body, ring, pad);
    head.add(cup);
  }

  const halo = new THREE.Group();
  halo.position.set(0, headCenterY + headRadius * (chibi ? 1.28 : 1.14), -headRadius * (chibi ? 0.22 : 0.08));
  const haloRing = new THREE.Mesh(
    trackGeo(bag, new THREE.TorusGeometry(chibi ? 0.15 : 0.17, 0.0075, 10, 48)),
    glowAccentMat,
  );
  haloRing.rotation.x = Math.PI / 2 - 0.34;
  halo.add(haloRing);
  const haloDiamond = new THREE.Mesh(trackGeo(bag, new THREE.OctahedronGeometry(0.018, 0)), metalAccentMat);
  haloDiamond.position.set(0, 0.012, chibi ? 0.15 : 0.17);
  halo.add(haloDiamond);
  head.add(halo);

  const face: FaceControls = {
    leftEye: leftEye.open,
    rightEye: rightEye.open,
    leftEyeClosed: leftEye.closed,
    rightEyeClosed: rightEye.closed,
    leftPupil: leftEye.pupilPivot,
    rightPupil: rightEye.pupilPivot,
    leftBrow: leftEye.browPivot,
    rightBrow: rightEye.browPivot,
    leftBlush: leftEye.blush,
    rightBlush: rightEye.blush,
    mouthNeutral,
    mouthSmile,
    mouthOpen,
  };

  return { head, headCenterY, face, hairLeft, hairRight, hairBack, halo };
}
