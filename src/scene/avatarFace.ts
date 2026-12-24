/**
 * AvatarFace — Unified facial animation drivers for GLB bone-based face rigs
 * and GLB morph-target (ARKit/Oculus/VRM-style) meshes, with real-time speech lip-sync.
 *
 * CALLING SPEC:
 *   createGlbFacePose(bones, modelScene?) -> HumanoidRig['applyFacePose']
 *   Side effects: Mutates bone positions and mesh morphTargetInfluences each animation tick.
 */
import * as THREE from 'three';
import { MathUtils, Matrix4, Quaternion, Vector3, type Object3D } from 'three';
import type { HumanoidRig } from './avatarTypes';

function rotateBoneAroundWorldX(node: Object3D) {
  const parentWorld = node.parent!.getWorldQuaternion(new Quaternion());
  const parentWorldInv = parentWorld.clone().invert();
  const rest = node.quaternion.clone();
  const xAxis = new Vector3(1, 0, 0);
  const qWorld = new Quaternion();
  const qTarget = new Quaternion();
  return (angle: number, alpha: number) => {
    qWorld.setFromAxisAngle(xAxis, angle);
    qTarget.copy(parentWorldInv).multiply(qWorld).multiply(parentWorld).multiply(rest);
    node.quaternion.slerp(qTarget, alpha);
  };
}

function offsetBone(node: Object3D) {
  const inverseParent = new Matrix4().copy(node.parent!.matrixWorld).invert();
  const origin = new Vector3().applyMatrix4(inverseParent);
  const horizontal = new Vector3(1, 0, 0).applyMatrix4(inverseParent).sub(origin);
  const vertical = new Vector3(0, 1, 0).applyMatrix4(inverseParent).sub(origin);
  const rest = node.position.clone();
  const target = new Vector3();
  return (x: number, y: number, alpha: number) => {
    target.copy(rest).addScaledVector(horizontal, x).addScaledVector(vertical, y);
    node.position.lerp(target, alpha);
  };
}

interface MorphBinding {
  influences: number[];
  blinkLeft: number[];
  blinkRight: number[];
  blinkBoth: number[];
  smile: number[];
  surprised: number[];
  visemeAa: number[];
  visemeIh: number[];
  visemeOu: number[];
  visemeEe: number[];
  visemeOh: number[];
}

function collectMorphBindings(root?: Object3D): MorphBinding[] {
  if (!root) return [];
  const bindings: MorphBinding[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.morphTargetDictionary || !mesh.morphTargetInfluences) return;
    const binding: MorphBinding = {
      influences: mesh.morphTargetInfluences,
      blinkLeft: [], blinkRight: [], blinkBoth: [], smile: [], surprised: [],
      visemeAa: [], visemeIh: [], visemeOu: [], visemeEe: [], visemeOh: [],
    };
    let found = 0;
    for (const [rawName, idx] of Object.entries(mesh.morphTargetDictionary)) {
      const name = rawName.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (/^(?:blink|eyesclosed|eyeblink|blinkboth)$/.test(name)) { binding.blinkBoth.push(idx); found++; }
      else if (/^(?:eyeblinkleft|blinkleft|winkleft|blinkl)$/.test(name)) { binding.blinkLeft.push(idx); found++; }
      else if (/^(?:eyeblinkright|blinkright|winkright|blinkr)$/.test(name)) { binding.blinkRight.push(idx); found++; }
      else if (/^(?:happy|joy|smile|mouthsmile|mouthsmileleft|mouthsmileright)$/.test(name)) { binding.smile.push(idx); found++; }
      else if (/^(?:surprised|shock|jawopen|mouthopen)$/.test(name)) { binding.surprised.push(idx); found++; }
      if (/^(?:aa|visemeaa|vrcvaa|fclmtha|jawopen|mouthopen|a)$/.test(name)) { binding.visemeAa.push(idx); found++; }
      else if (/^(?:ih|visemeih|vrcvih|fclmthi|i)$/.test(name)) { binding.visemeIh.push(idx); found++; }
      else if (/^(?:ou|visemeou|vrcvou|fclmthu|u)$/.test(name)) { binding.visemeOu.push(idx); found++; }
      else if (/^(?:ee|visemeee|vrcvee|fclmthe|e)$/.test(name)) { binding.visemeEe.push(idx); found++; }
      else if (/^(?:oh|visemeoh|vrcvoh|fclmtho|o)$/.test(name)) { binding.visemeOh.push(idx); found++; }
    }
    if (found > 0) bindings.push(binding);
  });
  return bindings;
}

export function createGlbFacePose(
  bones: ReadonlyMap<string, Object3D>,
  modelScene?: Object3D,
): HumanoidRig['applyFacePose'] {
  const eyes = [...bones].filter(([name, node]) => /^(?:boneyeball|eye)[lr]$/.test(name) && node.parent);
  const morphs = collectMorphBindings(modelScene);
  if (eyes.length !== 2 && morphs.length === 0) return undefined;

  let width = 0.06;
  let eyeMoves: Array<(x: number, y: number, alpha: number) => void> = [];
  let eyelids: Array<{ move: (x: number, y: number, alpha: number) => void; upper: boolean; right: boolean }> = [];
  let lidPivots: Array<{ rotate: (angle: number, alpha: number) => void; upper: boolean; right: boolean }> = [];
  let jawPivot: ((angle: number, alpha: number) => void) | undefined;
  let brows: Array<(x: number, y: number, alpha: number) => void> = [];
  let lips: Array<{ move: (x: number, y: number, alpha: number) => void; lower: boolean }> = [];
  let mouthCorners: Array<{ move: (x: number, y: number, alpha: number) => void; side: number }> = [];
  let cheeks: Array<(x: number, y: number, alpha: number) => void> = [];
  let lowerTeeth: ((x: number, y: number, alpha: number) => void) | undefined;

  if (eyes.length === 2) {
    const [left, right] = eyes.map(([, node]) => node.getWorldPosition(new Vector3()));
    width = MathUtils.clamp(left.distanceTo(right), 0.025, 0.14);
    eyeMoves = eyes.map(([, node]) => offsetBone(node));
    eyelids = [...bones].flatMap(([name, node]) => {
      const match = /^boneyelid\d*(up|lo)([lr])$/.exec(name);
      return match && node.parent ? [{ move: offsetBone(node), upper: match[1] === 'up', right: match[2] === 'r' }] : [];
    });
    lidPivots = [...bones].flatMap(([name, node]) => {
      const match = /^lid(upper|lower)([lr])$/.exec(name);
      return match && node.parent ? [{ rotate: rotateBoneAroundWorldX(node), upper: match[1] === 'upper', right: match[2] === 'r' }] : [];
    });
    const jaw = bones.get('jaw');
    if (jaw?.parent) jawPivot = rotateBoneAroundWorldX(jaw);
    brows = [...bones].filter(([name, node]) => /^(?:boneyebrow\d+|brow(?:inner|outer)?)[lr]$/.test(name) && node.parent)
      .map(([, node]) => offsetBone(node));
    lips = [...bones].flatMap(([name, node]) => {
      const match = /^bon(up|lo)lip(?:\d*|[rl])?[mrl]$/.exec(name);
      return match && node.parent ? [{ move: offsetBone(node), lower: match[1] === 'lo' }] : [];
    });
    mouthCorners = [...bones].flatMap(([name, node]) => {
      const match = /^(?:bon(?:colip|zuiba)|lipcorner)([lr])$/.exec(name);
      return match && node.parent ? [{ move: offsetBone(node), side: match[1] === 'l' ? 1 : -1 }] : [];
    });
    cheeks = [...bones].filter(([name, node]) => /^bonlianjia[lr]$/.test(name) && node.parent)
      .map(([, node]) => offsetBone(node));
    const teeth = bones.get('bonyachilo');
    if (teeth?.parent) lowerTeeth = offsetBone(teeth);
  }

  return (emotion, blinking, lookX, lookY, dt, viseme) => {
    const alpha = 1 - Math.exp(-20 * dt);
    const sleepy = emotion === 'sleepy';
    const shy = emotion === 'shy';
    const smile = emotion === 'happy' || emotion === 'wink' || shy;
    const open = emotion === 'excited' || emotion === 'surprised';
    const speechAmp = viseme?.active ? viseme.amplitude : 0;

    for (const move of eyeMoves) move(lookX * width * 0.07, lookY * width * 0.05, alpha);
    for (const { move, upper, right } of eyelids) {
      const closure = blinking || (right && emotion === 'wink') ? 1 : sleepy ? 0.72 : shy ? 0.34 : 0;
      move(0, width * (upper ? -0.18 : 0.055) * closure, alpha);
    }
    for (const { rotate, upper, right } of lidPivots) {
      const closure = blinking || (right && emotion === 'wink') ? 1 : sleepy ? 0.72 : shy ? 0.34 : 0;
      rotate((upper ? 0.5 : -0.2) * closure, alpha);
    }
    for (const move of brows) move(0, width * (open ? 0.11 : emotion === 'thinking' ? -0.055 : 0), alpha);
    const opening = speechAmp > 0.04 ? 0.135 * speechAmp : open ? 0.115 : 0;
    jawPivot?.(opening * 1.45, alpha);
    const lowerLipOffset = opening > 0 ? -opening : smile ? 0.015 : 0;
    const upperLipOffset = speechAmp > 0.04 ? 0.04 * speechAmp : open || smile ? 0.035 : 0;
    for (const { move, lower } of lips) move(0, width * (lower ? lowerLipOffset : upperLipOffset), alpha);
    for (const { move, side } of mouthCorners) {
      move(width * side * (smile ? 0.02 : 0), width * ((smile ? 0.035 : 0) - opening * 0.24), alpha);
    }
    for (const move of cheeks) move(0, width * (smile ? 0.016 : 0), alpha);
    lowerTeeth?.(0, -width * opening * 0.72, alpha);

    const setGroup = (influences: number[], indices: number[], target: number) => {
      for (const idx of indices) {
        influences[idx] = MathUtils.lerp(influences[idx] ?? 0, target, alpha);
      }
    };
    for (const m of morphs) {
      const blinkL = blinking ? 1 : sleepy ? 0.7 : shy ? 0.3 : 0;
      const blinkR = blinking || emotion === 'wink' ? 1 : sleepy ? 0.7 : shy ? 0.3 : 0;
      setGroup(m.influences, m.blinkBoth, blinking ? 1 : sleepy ? 0.65 : 0);
      setGroup(m.influences, m.blinkLeft, blinkL);
      setGroup(m.influences, m.blinkRight, blinkR);
      setGroup(m.influences, m.smile, smile ? 0.75 : 0);
      setGroup(m.influences, m.surprised, open && !speechAmp ? 0.6 : 0);
      setGroup(m.influences, m.visemeAa, speechAmp > 0.04 ? viseme!.aa : (open ? 0.45 : 0));
      setGroup(m.influences, m.visemeIh, speechAmp > 0.04 ? viseme!.ih : 0);
      setGroup(m.influences, m.visemeOu, speechAmp > 0.04 ? viseme!.ou : 0);
      setGroup(m.influences, m.visemeEe, speechAmp > 0.04 ? viseme!.ee : 0);
      setGroup(m.influences, m.visemeOh, speechAmp > 0.04 ? viseme!.oh : 0);
    }
  };
}
