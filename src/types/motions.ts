export type MotionBone = 'hips' | 'spine' | 'chest' | 'upperChest' | 'neck' | 'head'
  | 'leftShoulder' | 'rightShoulder'
  | 'leftUpperArm' | 'rightUpperArm' | 'leftLowerArm' | 'rightLowerArm' | 'leftHand' | 'rightHand'
  | 'leftUpperLeg' | 'rightUpperLeg' | 'leftLowerLeg' | 'rightLowerLeg' | 'leftFoot' | 'rightFoot'
  | 'leftToes' | 'rightToes';

export interface MotionTrack {
  bone: MotionBone | 'lift' | 'rootPos';
  times: number[];
  values: number[];
  step: boolean;
}

export interface MotionContent {
  duration: number;
  tracks: MotionTrack[];
}

export interface MotionImport extends MotionContent {
  name: string;
  fileName: string;
  format: 'vrma' | 'glb' | 'bvh' | 'vmd';
}

export interface MotionEntry {
  id: string;
  name: string;
  fileName: string;
  format: MotionImport['format'];
  duration: number;
  bones: MotionBone[];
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
