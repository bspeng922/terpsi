/**
 * AvatarTypes — Canonical 3D avatar interfaces (`HumanoidRig`, `RigMetrics`, `FaceControls`,
 * `IAvatarController`) decoupled from the procedural fallback builder.
 *
 * CALLING SPEC:
 *   Pure TypeScript type definitions shared across scene rendering, retargeting, and animation.
 *   Side effects: None.
 */
import type * as THREE from 'three';
import type { VRM } from '@pixiv/three-vrm';
import type { SpeechVisemeFrame } from '../audio/audioSpeechMeter';
import type { AvatarPalette, EmotionType } from '../types/terpsi';
import type { ChoreographyFrame } from './choreography';
import type { EmbeddedAnimationController } from './embeddedMotion';
import type { HandPoseRig } from './handPoses';
import type { NativeMotionClip, NativeMotionRig } from './nativeMotion';
import type { MotionBone } from '../types/motions';
import type { PoseTargets } from './presetActions';

export interface FaceControls {
  leftEye?: THREE.Object3D;
  rightEye?: THREE.Object3D;
  leftEyeClosed?: THREE.Object3D;
  rightEyeClosed?: THREE.Object3D;
  leftPupil?: THREE.Object3D;
  rightPupil?: THREE.Object3D;
  leftBrow?: THREE.Object3D;
  rightBrow?: THREE.Object3D;
  leftBlush?: THREE.Mesh;
  rightBlush?: THREE.Mesh;
  mouthNeutral?: THREE.Object3D;
  mouthSmile?: THREE.Object3D;
  mouthOpen?: THREE.Object3D;
}

export interface RigMetrics {
  totalHeight: number;
  headCenterY: number;
  headRadius: number;
  bodyCenterY: number;
  bodyRadius: number;
  shadowRadius: number;
}

export interface HumanoidRig {
  kind: 'procedural' | 'vrm' | 'glb';
  id: string;
  root: THREE.Group;
  hips: THREE.Object3D;
  spine: THREE.Object3D;
  chest?: THREE.Object3D;
  upperChest?: THREE.Object3D;
  neck?: THREE.Object3D;
  head: THREE.Object3D;
  leftUpperArm: THREE.Object3D;
  leftLowerArm: THREE.Object3D;
  rightUpperArm: THREE.Object3D;
  rightLowerArm: THREE.Object3D;
  leftUpperLeg: THREE.Object3D;
  leftLowerLeg: THREE.Object3D;
  rightUpperLeg: THREE.Object3D;
  rightLowerLeg: THREE.Object3D;
  leftHand?: THREE.Object3D;
  rightHand?: THREE.Object3D;
  leftFoot?: THREE.Object3D;
  rightFoot?: THREE.Object3D;
  leftShoulder?: THREE.Object3D;
  rightShoulder?: THREE.Object3D;
  leftToes?: THREE.Object3D;
  rightToes?: THREE.Object3D;
  hairLeft?: THREE.Object3D;
  hairRight?: THREE.Object3D;
  hairBack?: THREE.Object3D;
  skirtPanels: THREE.Object3D[];
  halo?: THREE.Object3D;
  glowMaterials: THREE.MeshStandardMaterial[];
  face: FaceControls;
  vrm?: VRM;
  baseHipsY: number;
  isChibi: boolean;
  metrics: RigMetrics;
  applyPalette?: (override?: Partial<AvatarPalette>) => void;
  applyRetargetedPose?: (pose: PoseTargets, speed: number, dt: number) => void;
  motionRig?: { bones: MotionBone[]; apply: (frame: ChoreographyFrame | null, dt: number, useRestForMissingTracks?: boolean) => void };
  nativeMotionRig?: NativeMotionRig;
  embeddedMotion?: EmbeddedAnimationController;
  handRig?: HandPoseRig;
  springPhysics?: { chainCount: number; update: (dt: number) => void; reset: () => void };
  syncLegClothing?: (authoredTracks?: ReadonlyMap<string, unknown>) => void;
  applyJointCorrectives?: (tracks?: Pick<NativeMotionClip, 'rotTracks' | 'posTracks'>) => void;
  footIk?: { apply: (grounded: boolean, dt: number) => void };
  applyFacePose?: (
    emotion: EmotionType,
    blinking: boolean,
    lookX: number,
    lookY: number,
    dt: number,
    viseme?: SpeechVisemeFrame,
  ) => void;
  dispose: () => void;
}
