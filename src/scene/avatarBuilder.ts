/**
 * AvatarBuilder — Fallback procedural humanoid avatar assembler and preset registry.
 * Delegates geometry/texture helpers to `proceduralGeometry.ts` and head/hair/face to `proceduralHead.ts`.
 *
 * CALLING SPEC:
 *   AVATAR_PRESETS: AvatarPreset[]
 *   buildProceduralAvatar(presetId, paletteOverride?) -> HumanoidRig
 *   Re-exports: FaceControls, RigMetrics, HumanoidRig, loadExternalAvatarFile, ExternalAvatarSource
 *   Side effects: Allocates Three.js scene graph & materials (released via rig.dispose()).
 */
import * as THREE from 'three';
import type { AvatarPalette, AvatarPreset } from '../types/terpsi';
import { resolveAvatarPalette } from './avatarPalettes';
import type { HumanoidRig, RigMetrics } from './avatarTypes';
import {
  createBlushTexture,
  createBootGeometry,
  createFabricBumpTexture,
  createIrisTexture,
  makeBag,
  profileRadiusAt,
  shadeColor,
  trackGeo,
  trackMat,
  trackTex,
} from './proceduralGeometry';
import { buildProceduralHead, type HairStyle } from './proceduralHead';

export type { FaceControls, HumanoidRig, RigMetrics } from './avatarTypes';

export const AVATAR_PRESETS: AvatarPreset[] = [
  {
    id: 'lyra',
    name: 'Lyra · 缪斯舞者',
    subtitle: '忒耳普西科瑞经典形象',
    role: '古典弦乐与舞台律动',
    palette: {
      primary: '#f4eee4',
      secondary: '#22334f',
      accent: '#e4b76c',
      hair: '#2c3654',
      eye: '#e6a84c',
      skin: '#f8e0cc',
    },
  },
  {
    id: 'nova',
    name: 'Nova · 赛博领舞',
    subtitle: '都会节拍与电子律动',
    role: '高能街舞与光效协同',
    palette: {
      primary: '#232b3b',
      secondary: '#334157',
      accent: '#5cb8e6',
      hair: '#c9d9ef',
      eye: '#5cb8e6',
      skin: '#fae4d6',
    },
  },
  {
    id: 'mochi',
    name: 'Mochi · 绒音精灵',
    subtitle: 'Q 版软萌声学伴侣',
    role: '治愈陪伴与轻快节拍',
    palette: {
      primary: '#cfe6de',
      secondary: '#4f4557',
      accent: '#f2ba70',
      hair: '#6b4f63',
      eye: '#db8065',
      skin: '#fff0e6',
    },
  },
];

interface CharacterStyle {
  chibi: boolean;
  hairStyle: HairStyle;
  headRadius: number;
  legLength: number;
  torsoLength: number;
  shoulderWidth: number;
  hipWidth: number;
  skirtLength: number;
}

const STYLES: Record<AvatarPreset['id'], CharacterStyle> = {
  lyra: {
    chibi: false,
    hairStyle: 'muse',
    headRadius: 0.19,
    legLength: 0.7,
    torsoLength: 0.49,
    shoulderWidth: 0.152,
    hipWidth: 0.13,
    skirtLength: 0.36,
  },
  nova: {
    chibi: false,
    hairStyle: 'cyber',
    headRadius: 0.188,
    legLength: 0.71,
    torsoLength: 0.48,
    shoulderWidth: 0.15,
    hipWidth: 0.126,
    skirtLength: 0.3,
  },
  mochi: {
    chibi: true,
    hairStyle: 'bunny',
    headRadius: 0.24,
    legLength: 0.4,
    torsoLength: 0.34,
    shoulderWidth: 0.178,
    hipWidth: 0.17,
    skirtLength: 0.22,
  },
};

export function buildProceduralAvatar(
  presetId: AvatarPreset['id'],
  paletteOverride?: Partial<AvatarPalette>,
): HumanoidRig {
  const preset = AVATAR_PRESETS.find((candidate) => candidate.id === presetId) ?? AVATAR_PRESETS[0];
  const style = STYLES[preset.id];
  const bag = makeBag();
  const { chibi, headRadius } = style;
  let activePalette = resolveAvatarPalette(preset.palette, paletteOverride);

  const fabricBump = trackTex(bag, createFabricBumpTexture());
  let irisTexture = trackTex(bag, createIrisTexture(activePalette.eye));
  const blushTexture = trackTex(bag, createBlushTexture());

  /* Materials ------------------------------------------------------------- */
  const skinMat = trackMat(bag, new THREE.MeshStandardMaterial({ color: activePalette.skin, roughness: 0.55, metalness: 0.02 }));
  const skinShadeMat = trackMat(bag, new THREE.MeshStandardMaterial({ color: shadeColor(activePalette.skin, -0.06), roughness: 0.6, metalness: 0.02 }));
  const primaryFabricMat = trackMat(bag, new THREE.MeshStandardMaterial({ color: activePalette.primary, roughness: 0.84, metalness: 0.03, bumpMap: fabricBump, bumpScale: 0.004 }));
  const secondaryFabricMat = trackMat(bag, new THREE.MeshStandardMaterial({ color: activePalette.secondary, roughness: 0.6, metalness: 0.14, bumpMap: fabricBump, bumpScale: 0.003 }));
  const trimFabricMat = trackMat(bag, new THREE.MeshStandardMaterial({ color: shadeColor(activePalette.secondary, 0.12), roughness: 0.5, metalness: 0.2, side: THREE.DoubleSide }));
  const primaryShadeMat = trackMat(bag, new THREE.MeshStandardMaterial({ color: shadeColor(activePalette.primary, -0.075), roughness: 0.86, metalness: 0.03, bumpMap: fabricBump, bumpScale: 0.004 }));
  const metalAccentMat = trackMat(bag, new THREE.MeshStandardMaterial({ color: activePalette.accent, roughness: 0.24, metalness: 0.85 }));
  const glowAccentMat = trackMat(bag, new THREE.MeshStandardMaterial({
    color: activePalette.accent, emissive: new THREE.Color(activePalette.accent), emissiveIntensity: 0.5, roughness: 0.28, metalness: 0.35,
  }));
  const visorMat = trackMat(bag, new THREE.MeshStandardMaterial({
    color: activePalette.accent, emissive: new THREE.Color(activePalette.accent), emissiveIntensity: 0.35,
    roughness: 0.12, metalness: 0.5, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide,
  }));
  const hairMat = trackMat(bag, new THREE.MeshStandardMaterial({ color: activePalette.hair, roughness: 0.62, metalness: 0.01 }));
  const hairDeepMat = trackMat(bag, new THREE.MeshStandardMaterial({ color: shadeColor(activePalette.hair, -0.16), roughness: 0.56, metalness: 0.02, side: THREE.DoubleSide }));
  const bootMat = trackMat(bag, new THREE.MeshStandardMaterial({ color: activePalette.boots, roughness: 0.3, metalness: 0.22 }));
  const stockingMat = trackMat(bag, new THREE.MeshStandardMaterial({ color: shadeColor(activePalette.boots, 0.3), roughness: 0.72, metalness: 0.04 }));
  const eyeWhiteMat = trackMat(bag, new THREE.MeshStandardMaterial({ color: '#fffdfa', roughness: 0.1, metalness: 0 }));
  const irisMat = trackMat(bag, new THREE.MeshStandardMaterial({ color: '#ffffff', map: irisTexture, roughness: 0.08, metalness: 0.02 }));
  const lashMat = trackMat(bag, new THREE.MeshStandardMaterial({ color: '#2a2230', roughness: 0.5, metalness: 0.04 }));
  const mouthMat = trackMat(bag, new THREE.MeshStandardMaterial({ color: '#b8505f', roughness: 0.45, metalness: 0, side: THREE.DoubleSide }));
  const mouthInnerMat = trackMat(bag, new THREE.MeshStandardMaterial({ color: '#732b39', roughness: 0.5, metalness: 0, side: THREE.DoubleSide }));
  const blushMat = trackMat(bag, new THREE.MeshBasicMaterial({ map: blushTexture, color: '#ffffff', transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide }));

  const root = new THREE.Group();
  root.name = `avatar_${preset.id}`;

  const legLen = style.legLength;
  const upperLegLen = legLen * 0.52;
  const lowerLegLen = legLen * 0.48;
  const torsoLen = style.torsoLength;
  const baseHipsY = legLen + 0.035;

  /* Hips & Skirt ---------------------------------------------------------- */
  const hips = new THREE.Group();
  hips.position.set(0, baseHipsY, 0);
  root.add(hips);

  const pelvisProfile = [
    new THREE.Vector2(0.01, -0.095),
    new THREE.Vector2(style.hipWidth * 0.78, -0.06),
    new THREE.Vector2(style.hipWidth * 0.92, 0.015),
    new THREE.Vector2(style.hipWidth * 0.8, 0.08),
    new THREE.Vector2(0.01, 0.1),
  ];
  hips.add(new THREE.Mesh(trackGeo(bag, new THREE.LatheGeometry(pelvisProfile, 28)), secondaryFabricMat));

  const beltGem = new THREE.Mesh(trackGeo(bag, new THREE.OctahedronGeometry(0.02, 0)), glowAccentMat);
  beltGem.position.set(0, 0.03, style.hipWidth * 0.96);
  hips.add(beltGem);

  const skirtPanels: THREE.Object3D[] = [];
  const skirtHeight = style.skirtLength;
  const skirtHem = (chibi ? 0.2 : 0.185) * (chibi ? 1 : preset.id === 'nova' ? 0.92 : 1);
  const skirtInnerProfile = [
    new THREE.Vector2(style.hipWidth * 0.8, 0.06),
    new THREE.Vector2(style.hipWidth * 0.9, 0.0),
    new THREE.Vector2(skirtHem * 0.72, -skirtHeight * 0.5),
    new THREE.Vector2(skirtHem * 0.86, -skirtHeight),
  ];
  hips.add(new THREE.Mesh(trackGeo(bag, new THREE.LatheGeometry(skirtInnerProfile, 36)), primaryShadeMat));

  const panelCount = chibi ? 10 : 12;
  const panelShape = new THREE.Shape();
  const topWidth = style.hipWidth * 0.62;
  const bottomWidth = skirtHem * 0.78;
  panelShape.moveTo(-topWidth * 0.5, 0);
  panelShape.quadraticCurveTo(-bottomWidth * 0.54, -skirtHeight * 0.5, -bottomWidth * 0.5, -skirtHeight);
  panelShape.quadraticCurveTo(0, -skirtHeight * 1.06, bottomWidth * 0.5, -skirtHeight);
  panelShape.quadraticCurveTo(bottomWidth * 0.54, -skirtHeight * 0.5, topWidth * 0.5, 0);
  panelShape.lineTo(-topWidth * 0.5, 0);
  const panelGeo = trackGeo(bag, new THREE.ExtrudeGeometry(panelShape, {
    depth: 0.008, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 2, curveSegments: 12,
  }));

  for (let i = 0; i < panelCount; i++) {
    const angle = (i / panelCount) * Math.PI * 2;
    const pivot = new THREE.Group();
    pivot.position.set(Math.sin(angle) * style.hipWidth * 0.84, 0.03, Math.cos(angle) * style.hipWidth * 0.84);
    pivot.rotation.y = angle;
    pivot.rotation.x = 0.22;
    const panel = new THREE.Mesh(panelGeo, primaryFabricMat);
    panel.position.set(0, 0, 0.004);
    pivot.add(panel);
    hips.add(pivot);
    skirtPanels.push(pivot);
  }

  /* Spine & Bodice -------------------------------------------------------- */
  const spine = new THREE.Group();
  spine.position.set(0, 0.08, 0);
  hips.add(spine);

  const torsoProfile = chibi
    ? [
        new THREE.Vector2(style.hipWidth * 0.82, 0),
        new THREE.Vector2(style.hipWidth * 0.7, 0.08),
        new THREE.Vector2(style.hipWidth * 0.8, 0.18),
        new THREE.Vector2(style.hipWidth * 0.92, 0.28),
        new THREE.Vector2(style.shoulderWidth * 0.78, torsoLen * 0.8),
        new THREE.Vector2(style.shoulderWidth * 0.92, torsoLen * 0.93),
        new THREE.Vector2(style.shoulderWidth * 0.55, torsoLen),
      ]
    : [
        new THREE.Vector2(style.hipWidth * 0.8, 0),
        new THREE.Vector2(style.hipWidth * 0.68, 0.06),
        new THREE.Vector2(style.hipWidth * 0.78, 0.16),
        new THREE.Vector2(style.hipWidth * 0.9, 0.28),
        new THREE.Vector2(style.shoulderWidth * 0.75, torsoLen * 0.82),
        new THREE.Vector2(style.shoulderWidth * 0.88, torsoLen * 0.93),
        new THREE.Vector2(style.shoulderWidth * 0.5, torsoLen),
      ];
  spine.add(new THREE.Mesh(trackGeo(bag, new THREE.LatheGeometry(torsoProfile, 36)), primaryFabricMat));

  const bodiceTopY = torsoLen * (chibi ? 0.7 : 0.74);
  const bodiceHemRadius = profileRadiusAt(torsoProfile, 0.02) + 0.033;
  const bodiceProfile: THREE.Vector2[] = [new THREE.Vector2(bodiceHemRadius, 0)];
  for (const y of [0.08, 0.16, 0.24, bodiceTopY * 0.88, bodiceTopY]) {
    bodiceProfile.push(new THREE.Vector2(profileRadiusAt(torsoProfile, y) + 0.007, y));
  }
  bodiceProfile.push(new THREE.Vector2(profileRadiusAt(torsoProfile, bodiceTopY) - 0.002, bodiceTopY + 0.012));
  spine.add(new THREE.Mesh(trackGeo(bag, new THREE.LatheGeometry(bodiceProfile, 36)), secondaryFabricMat));

  const bodiceTrimTop = new THREE.Mesh(
    trackGeo(bag, new THREE.TorusGeometry(profileRadiusAt(torsoProfile, bodiceTopY) + 0.009, 0.009, 8, 40)),
    metalAccentMat,
  );
  bodiceTrimTop.rotation.x = Math.PI / 2;
  bodiceTrimTop.position.y = bodiceTopY + 0.004;
  spine.add(bodiceTrimTop);

  const bodiceTrimBottom = new THREE.Mesh(
    trackGeo(bag, new THREE.TorusGeometry(bodiceHemRadius + 0.002, 0.008, 8, 40)),
    glowAccentMat,
  );
  bodiceTrimBottom.rotation.x = Math.PI / 2;
  bodiceTrimBottom.position.y = 0.002;
  spine.add(bodiceTrimBottom);

  const collar = new THREE.Mesh(
    trackGeo(bag, new THREE.TorusGeometry(style.shoulderWidth * 0.44, 0.016, 10, 28)),
    trimFabricMat,
  );
  collar.rotation.x = Math.PI / 2 + 0.16;
  collar.position.set(0, torsoLen - 0.015, 0.008);
  spine.add(collar);

  const bowKnot = new THREE.Mesh(trackGeo(bag, new THREE.SphereGeometry(0.014, 12, 10)), metalAccentMat);
  bowKnot.position.set(0, torsoLen * 0.78, style.shoulderWidth * 0.66);
  spine.add(bowKnot);

  const bowWingShape = new THREE.Shape();
  bowWingShape.moveTo(0, 0);
  bowWingShape.quadraticCurveTo(0.045, 0.03, 0.058, 0.004);
  bowWingShape.quadraticCurveTo(0.052, -0.024, 0.012, -0.014);
  bowWingShape.lineTo(0, 0);
  const bowWingGeo = trackGeo(bag, new THREE.ExtrudeGeometry(bowWingShape, {
    depth: 0.008, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1, curveSegments: 8,
  }));
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(bowWingGeo, primaryFabricMat);
    wing.position.set(0, torsoLen * 0.78, style.shoulderWidth * 0.66);
    wing.rotation.z = side === 1 ? Math.PI : 0;
    wing.scale.x = side;
    spine.add(wing);
  }

  const brooch = new THREE.Mesh(trackGeo(bag, new THREE.OctahedronGeometry(0.024, 0)), glowAccentMat);
  brooch.position.set(0, torsoLen * 0.78, style.shoulderWidth * 0.68);
  brooch.scale.set(0.9, 1.2, 0.4);
  spine.add(brooch);

  /* Head, Face, Hair, Headphones & Halo ----------------------------------- */
  const { head, headCenterY, face, hairLeft, hairRight, hairBack, halo } = buildProceduralHead({
    spine,
    bag,
    style,
    materials: {
      skinMat, skinShadeMat, secondaryFabricMat, metalAccentMat, glowAccentMat,
      visorMat, hairMat, hairDeepMat, eyeWhiteMat, irisMat, lashMat, mouthMat,
      mouthInnerMat, blushMat,
    },
  });

  /* Arms ------------------------------------------------------------------ */
  const shoulderY = torsoLen - 0.055;
  const upperArmLen = chibi ? 0.16 : 0.235;
  const lowerArmLen = chibi ? 0.15 : 0.225;

  const makeArm = (side: -1 | 1) => {
    const upper = new THREE.Group();
    upper.position.set(side * style.shoulderWidth, shoulderY, 0);
    spine.add(upper);

    const sleeveProfile = [
      new THREE.Vector2(0.006, 0.018),
      new THREE.Vector2(chibi ? 0.064 : 0.054, 0.002),
      new THREE.Vector2(chibi ? 0.062 : 0.052, -0.03),
      new THREE.Vector2(chibi ? 0.052 : 0.042, -0.088),
      new THREE.Vector2(chibi ? 0.048 : 0.038, -0.1),
    ];
    const sleeve = new THREE.Mesh(
      trackGeo(bag, new THREE.LatheGeometry(sleeveProfile, 22)),
      preset.id === 'nova' ? secondaryFabricMat : primaryFabricMat,
    );
    sleeve.position.y = 0.008;
    upper.add(sleeve);

    const sleeveTrim = new THREE.Mesh(
      trackGeo(bag, new THREE.TorusGeometry(chibi ? 0.049 : 0.039, 0.0045, 8, 22)),
      metalAccentMat,
    );
    sleeveTrim.rotation.x = Math.PI / 2;
    sleeveTrim.position.y = -0.092;
    upper.add(sleeveTrim);

    const upperProfile = [
      new THREE.Vector2(0.0, 0),
      new THREE.Vector2(chibi ? 0.04 : 0.036, -0.02),
      new THREE.Vector2(chibi ? 0.037 : 0.033, -upperArmLen * 0.55),
      new THREE.Vector2(chibi ? 0.033 : 0.03, -upperArmLen),
    ];
    upper.add(new THREE.Mesh(
      trackGeo(bag, new THREE.LatheGeometry(upperProfile, 18)),
      preset.id === 'nova' ? secondaryFabricMat : skinMat,
    ));

    const elbow = new THREE.Mesh(trackGeo(bag, new THREE.SphereGeometry(chibi ? 0.034 : 0.031, 16, 12)), skinMat);
    elbow.position.y = -upperArmLen;
    elbow.scale.set(1, 0.68, 1);
    upper.add(elbow);

    const lower = new THREE.Group();
    lower.position.set(0, -upperArmLen, 0);
    upper.add(lower);

    const lowerProfile = [
      new THREE.Vector2(0.0, 0.01),
      new THREE.Vector2(chibi ? 0.031 : 0.028, -0.02),
      new THREE.Vector2(chibi ? 0.028 : 0.025, -lowerArmLen * 0.6),
      new THREE.Vector2(chibi ? 0.026 : 0.023, -lowerArmLen),
    ];
    lower.add(new THREE.Mesh(trackGeo(bag, new THREE.LatheGeometry(lowerProfile, 16)), skinMat));

    const cuff = new THREE.Mesh(
      trackGeo(bag, new THREE.TorusGeometry(chibi ? 0.026 : 0.023, 0.006, 8, 18)),
      metalAccentMat,
    );
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -lowerArmLen * 0.86;
    lower.add(cuff);

    const hand = new THREE.Group();
    hand.position.y = -lowerArmLen - 0.012;
    const palm = new THREE.Mesh(trackGeo(bag, new THREE.SphereGeometry(chibi ? 0.034 : 0.032, 16, 14)), skinMat);
    palm.scale.set(0.94, 1.16, 0.66);
    hand.add(palm);
    const thumb = new THREE.Mesh(
      trackGeo(bag, new THREE.CapsuleGeometry(chibi ? 0.009 : 0.008, chibi ? 0.022 : 0.02, 4, 8)),
      skinMat,
    );
    thumb.position.set(-side * (chibi ? 0.026 : 0.023), 0.006, 0.008);
    thumb.rotation.z = side * 0.9;
    thumb.rotation.x = -0.5;
    hand.add(thumb);
    lower.add(hand);

    return { upper, lower };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  /* Legs ------------------------------------------------------------------ */
  const hipX = style.hipWidth * 0.56;
  const makeLeg = (side: -1 | 1) => {
    const upper = new THREE.Group();
    upper.position.set(side * hipX, -0.015, 0);
    hips.add(upper);

    const thighProfile = [
      new THREE.Vector2(0.0, 0.01),
      new THREE.Vector2(chibi ? 0.058 : 0.055, -0.02),
      new THREE.Vector2(chibi ? 0.053 : 0.05, -upperLegLen * 0.55),
      new THREE.Vector2(chibi ? 0.045 : 0.042, -upperLegLen),
    ];
    upper.add(new THREE.Mesh(trackGeo(bag, new THREE.LatheGeometry(thighProfile, 18)), skinMat));

    const knee = new THREE.Mesh(trackGeo(bag, new THREE.SphereGeometry(chibi ? 0.045 : 0.041, 16, 12)), skinMat);
    knee.position.y = -upperLegLen;
    knee.scale.set(1, 0.66, 1);
    upper.add(knee);

    const lower = new THREE.Group();
    lower.position.set(0, -upperLegLen, 0);
    upper.add(lower);

    const calfProfile = [
      new THREE.Vector2(0.0, 0.01),
      new THREE.Vector2(chibi ? 0.042 : 0.038, -0.02),
      new THREE.Vector2(chibi ? 0.037 : 0.033, -lowerLegLen * 0.55),
      new THREE.Vector2(chibi ? 0.032 : 0.029, -lowerLegLen * 0.98),
    ];
    lower.add(new THREE.Mesh(trackGeo(bag, new THREE.LatheGeometry(calfProfile, 16)), stockingMat));

    const bootRing = new THREE.Mesh(
      trackGeo(bag, new THREE.TorusGeometry(chibi ? 0.037 : 0.033, 0.007, 8, 18)),
      glowAccentMat,
    );
    bootRing.rotation.x = Math.PI / 2;
    bootRing.position.y = -lowerLegLen + (chibi ? 0.048 : 0.055);
    lower.add(bootRing);

    const footLength = chibi ? 0.115 : 0.14;
    const footWidth = chibi ? 0.075 : 0.07;
    const foot = new THREE.Mesh(trackGeo(bag, createBootGeometry(footLength, footWidth, chibi ? 0.06 : 0.058)), bootMat);
    foot.position.set(0, -lowerLegLen + (chibi ? 0.015 : 0.022), -footLength * 0.32);
    lower.add(foot);

    const sole = new THREE.Mesh(
      trackGeo(bag, new THREE.BoxGeometry(footWidth * 0.84, 0.011, footLength * 0.86)),
      trimFabricMat,
    );
    sole.position.set(0, -lowerLegLen - 0.008, footLength * 0.18);
    lower.add(sole);

    return { upper, lower };
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  const headCenterWorldY = baseHipsY + 0.08 + torsoLen + 0.048 + headCenterY;
  const headBottomWorldY = headCenterWorldY - headRadius * 0.95;
  const metrics: RigMetrics = {
    totalHeight: headCenterWorldY + headRadius * 1.22,
    headCenterY: headCenterWorldY,
    headRadius,
    bodyCenterY: (headBottomWorldY + 0.06) * 0.5,
    bodyRadius: Math.max(style.shoulderWidth, skirtHem) * 1.02,
    shadowRadius: chibi ? 0.52 : 0.66,
  };

  const applyPalette = (nextOverride?: Partial<AvatarPalette>) => {
    const next = resolveAvatarPalette(preset.palette, nextOverride);
    skinMat.color.set(next.skin);
    skinShadeMat.color.set(shadeColor(next.skin, -0.06));
    primaryFabricMat.color.set(next.primary);
    primaryShadeMat.color.set(shadeColor(next.primary, -0.075));
    secondaryFabricMat.color.set(next.secondary);
    trimFabricMat.color.set(shadeColor(next.secondary, 0.12));
    bootMat.color.set(next.boots);
    stockingMat.color.set(shadeColor(next.boots, 0.3));
    metalAccentMat.color.set(next.accent);
    glowAccentMat.color.set(next.accent);
    glowAccentMat.emissive.set(next.accent);
    visorMat.color.set(next.accent);
    visorMat.emissive.set(next.accent);
    hairMat.color.set(next.hair);
    hairDeepMat.color.set(shadeColor(next.hair, -0.16));
    if (next.eye !== activePalette.eye) {
      const prevIris = irisTexture;
      irisTexture = trackTex(bag, createIrisTexture(next.eye));
      irisMat.map = irisTexture;
      irisMat.needsUpdate = true;
      bag.textures.delete(prevIris);
      prevIris.dispose();
    }
    activePalette = next;
  };

  const dispose = () => {
    bag.geometries.forEach((geometry) => geometry.dispose());
    bag.materials.forEach((material) => material.dispose());
    bag.textures.forEach((texture) => texture.dispose());
  };

  return {
    kind: 'procedural',
    id: preset.id,
    root,
    hips,
    spine,
    head,
    leftUpperArm: leftArm.upper,
    leftLowerArm: leftArm.lower,
    rightUpperArm: rightArm.upper,
    rightLowerArm: rightArm.lower,
    leftUpperLeg: leftLeg.upper,
    leftLowerLeg: leftLeg.lower,
    rightUpperLeg: rightLeg.upper,
    rightLowerLeg: rightLeg.lower,
    hairLeft,
    hairRight,
    hairBack,
    skirtPanels,
    halo,
    glowMaterials: [glowAccentMat],
    face,
    baseHipsY,
    isChibi: chibi,
    metrics,
    applyPalette,
    dispose,
  };
}

export { loadExternalAvatarSource as loadExternalAvatarFile, type ExternalAvatarSource } from './externalAvatar';
