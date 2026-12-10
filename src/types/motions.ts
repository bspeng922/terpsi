import type { EmotionType } from './terpsi';
import type { HandPoseId } from '../scene/handPoses';

export type MotionBone = 'hips' | 'spine' | 'chest' | 'upperChest' | 'neck' | 'head'
  | 'leftShoulder' | 'rightShoulder'
  | 'leftUpperArm' | 'rightUpperArm' | 'leftLowerArm' | 'rightLowerArm' | 'leftHand' | 'rightHand'
  | 'leftUpperLeg' | 'rightUpperLeg' | 'leftLowerLeg' | 'rightLowerLeg' | 'leftFoot' | 'rightFoot'
  | 'leftToes' | 'rightToes';

export interface PoseKeyframe {
  at: number;
  hipsYOffset?: number;
  hipsX?: number;
  hipsRotY?: number;
  hipsRotZ?: number;
  spineRotX?: number;
  spineRotY?: number;
  spineRotZ?: number;
  chestRotX?: number;
  chestRotY?: number;
  chestRotZ?: number;
  headRotX?: number;
  headRotY?: number;
  headRotZ?: number;
  leftShoulderZ?: number;
  rightShoulderZ?: number;
  leftArmX?: number;
  leftArmY?: number;
  leftArmZ?: number;
  leftForearmX?: number;
  leftForearmY?: number;
  rightArmX?: number;
  rightArmY?: number;
  rightArmZ?: number;
  rightForearmX?: number;
  rightForearmY?: number;
  leftWristZ?: number;
  rightWristZ?: number;
  leftLegX?: number;
  leftLegZ?: number;
  leftKneeX?: number;
  rightLegX?: number;
  rightLegZ?: number;
  rightKneeX?: number;
  leftAnkleX?: number;
  rightAnkleX?: number;
  rootYaw?: number;
  leftHandPose?: HandPoseId;
  rightHandPose?: HandPoseId;
  emotion?: EmotionType;
}

export interface MotionTrack {
  bone: MotionBone | 'lift' | 'rootPos';
  times: number[];
  values: number[];
  step: boolean;
}

export interface MotionContent {
  duration: number;
  tracks: MotionTrack[];
  poseKeyframes?: PoseKeyframe[];
  description?: string;
}

export interface MotionImport extends MotionContent {
  name: string;
  fileName: string;
  format: 'vrma' | 'glb' | 'bvh' | 'vmd' | 'ai';
}

export interface MotionEntry {
  id: string;
  name: string;
  fileName: string;
  format: MotionImport['format'];
  duration: number;
  bones: MotionBone[];
  description?: string;
}

export interface SequenceStep {
  motionId: string;
  beats: number;
  transition: number;
}

export interface SequenceDraft {
  name: string;
  bpm: number;
  loop: boolean;
  steps: SequenceStep[];
}

export interface DanceSequence extends SequenceDraft {
  id: string;
  revision: string;
}

export interface MotionLibrary {
  clips: MotionEntry[];
  sequences: DanceSequence[];
}
