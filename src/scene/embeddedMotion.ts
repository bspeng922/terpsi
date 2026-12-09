/**
 * EmbeddedMotion — Native full-skeleton animation player for user-imported GLB/glTF models
 * carrying embedded animations (drives all skeleton bones, fingers, hair, cloth, and morphs).
 *
 * CALLING SPEC:
 *   createEmbeddedAnimationController(root, animations, skeletons, coreBones?) -> EmbeddedAnimationController | undefined
 *     controller.clips: readonly EmbeddedClipInfo[]
 *     controller.play(index: number) -> boolean
 *     controller.stop() -> void
 *     controller.isPlaying() -> boolean
 *     controller.update(dt: number) -> boolean
 *     controller.reset() -> void
 *     controller.dispose() -> void
 *   Side effects: Advances THREE.AnimationMixer on modelScene and restores rest transforms on stop/finish.
 */
import * as THREE from 'three';

const MAX_EMBEDDED_CLIPS = 32;
const MIN_CLIP_DURATION = 0.08;

export interface EmbeddedClipInfo {
  index: number;
  name: string;
  duration: number;
}

export interface EmbeddedAnimationController {
  clips: readonly EmbeddedClipInfo[];
  play: (index: number) => boolean;
  stop: () => void;
  isPlaying: () => boolean;
  update: (dt: number) => boolean;
  reset: () => void;
  dispose: () => void;
}

interface BoneRest {
  bone: THREE.Object3D;
  restPos: THREE.Vector3;
  restQuat: THREE.Quaternion;
  isCore: boolean;
}

function cleanClipName(raw: string, fallbackIndex: number): string {
  const trimmed = raw.trim();
  if (!trimmed) return `原厂动作 ${fallbackIndex + 1}`;
  // Strip verbose Unreal/Sketchfab skeleton prefixes like "player_010_Skeleton|char_skill"
  const afterPipe = trimmed.includes('|') ? trimmed.slice(trimmed.lastIndexOf('|') + 1).trim() : trimmed;
  return (afterPipe || trimmed).slice(0, 48);
}

export function createEmbeddedAnimationController(
  modelScene: THREE.Group,
  animations: readonly THREE.AnimationClip[],
  skeletons: ReadonlySet<THREE.Skeleton>,
  coreBones?: ReadonlySet<THREE.Object3D>,
): EmbeddedAnimationController | undefined {
  const validClips = animations
    .filter((clip) => Number.isFinite(clip.duration) && clip.duration >= MIN_CLIP_DURATION && clip.tracks.length > 0)
    .slice(0, MAX_EMBEDDED_CLIPS);
  if (validClips.length === 0) return undefined;

  const clips: EmbeddedClipInfo[] = validClips.map((clip, index) => ({
    index,
    name: cleanClipName(clip.name, index),
    duration: clip.duration,
  }));

  const mixer = new THREE.AnimationMixer(modelScene);
  const restStates: BoneRest[] = [];
  const seen = new Set<THREE.Object3D>();
  for (const skeleton of skeletons) {
    for (const bone of skeleton.bones) {
      if (!bone || seen.has(bone)) continue;
      seen.add(bone);
      restStates.push({
        bone,
        restPos: bone.position.clone(),
        restQuat: bone.quaternion.clone(),
        isCore: Boolean(coreBones?.has(bone)),
      });
    }
  }

  let activeAction: THREE.AnimationAction | null = null;
  let playing = false;
  let needsRestore = false;

  const onFinished = () => {
    playing = false;
    activeAction = null;
    needsRestore = true;
  };
  mixer.addEventListener('finished', onFinished);

  const restoreInstant = () => {
    mixer.stopAllAction();
    activeAction = null;
    playing = false;
    needsRestore = false;
    for (const entry of restStates) {
      entry.bone.position.copy(entry.restPos);
      entry.bone.quaternion.copy(entry.restQuat);
    }
  };

  return {
    clips,
    play(index: number): boolean {
      const clip = validClips[index];
      if (!clip) return false;
      mixer.stopAllAction();
      const action = mixer.clipAction(clip);
      action.reset();
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = false;
      action.fadeIn(0.14);
      action.play();
      activeAction = action;
      playing = true;
      needsRestore = false;
      return true;
    },
    stop() {
      if (!playing && !activeAction) return;
      mixer.stopAllAction();
      activeAction = null;
      playing = false;
      needsRestore = true;
    },
    isPlaying: () => playing,
    update(dt: number): boolean {
      const safeDt = Math.max(0, Math.min(dt, 0.1));
      if (playing && activeAction) {
        mixer.update(safeDt);
        return playing;
      }
      if (!needsRestore) return false;
      if (safeDt === 0) {
        restoreInstant();
        return false;
      }
      const alpha = 1 - Math.exp(-16 * safeDt);
      let maxResidual = 0;
      for (const entry of restStates) {
        entry.bone.position.lerp(entry.restPos, alpha);
        const posErr = entry.bone.position.distanceToSquared(entry.restPos);
        if (posErr > maxResidual) maxResidual = posErr;
        if (!entry.isCore) {
          entry.bone.quaternion.slerp(entry.restQuat, alpha);
          const rotErr = 1 - Math.abs(entry.bone.quaternion.dot(entry.restQuat));
          if (rotErr > maxResidual) maxResidual = rotErr;
        }
      }
      if (maxResidual < 1e-6) {
        for (const entry of restStates) {
          entry.bone.position.copy(entry.restPos);
          if (!entry.isCore) entry.bone.quaternion.copy(entry.restQuat);
        }
        needsRestore = false;
      }
      return false;
    },
    reset: restoreInstant,
    dispose() {
      mixer.removeEventListener('finished', onFinished);
      mixer.stopAllAction();
      mixer.uncacheRoot(modelScene);
      activeAction = null;
      playing = false;
      needsRestore = false;
    },
  };
}
