/**
 * BvhImport — Standards-compliant BVH (Biovision Hierarchy) motion capture parser supporting
 * Mixamo, CMU, Bandai-Namco, 100STYLE, and VRM skeletons with arbitrary Euler channel orders,
 * normalized 3D root motion, and adaptive SLERP keyframe compression.
 *
 * CALLING SPEC:
 *   inspectBvhMotionFile(fileName: string, buffer: ArrayBuffer) -> {
 *     names: string[],
 *     read(index: number): MotionImport,
 *   }
 *   Side effects: None (pure deterministic binary/text parsing).
 */
import { MathUtils, Quaternion, Vector3 } from 'three';
import { MAX_MOTION_KEYS, MAX_MOTION_SECONDS, MOTION_BONES, MOTION_FILE_BYTES, MOTION_FILE_MIB, validateMotionTracks } from '../../desktop/motion-format.mjs';
import type { MotionBone, MotionImport, MotionTrack } from '../types/motions';
import { BONE_ALIASES, boneNameParts } from './externalAvatar';
import { simplifyQuaternionTrack, simplifyVectorTrack } from './motionTrackUtils';

type ChannelName = 'Xposition' | 'Yposition' | 'Zposition' | 'Xrotation' | 'Yrotation' | 'Zrotation';

interface BvhJoint {
  name: string;
  parent: BvhJoint | null;
  offset: [number, number, number];
  worldRestPos: [number, number, number];
  channels: ChannelName[];
  channelOffset: number;
  isEndSite: boolean;
}

const EXTRA_BVH_ALIASES: Partial<Record<MotionBone, readonly string[]>> = {
  hips: ['hip', 'root', 'lowerback', 'pelvis'],
  spine: ['spine', 'abdomen', 'waist', 'lowerback'],
  chest: ['chest', 'spine1', 'thorax', 'upperback'],
  upperChest: ['upperchest', 'spine2', 'spine3', 'chest2'],
  leftShoulder: ['lcollar', 'leftcollar', 'lshldrbase', 'leftshoulder'],
  rightShoulder: ['rcollar', 'rightcollar', 'rshldrbase', 'rightshoulder'],
  leftUpperArm: ['lshldr', 'leftarm', 'lupperarm', 'leftupperarm'],
  rightUpperArm: ['rshldr', 'rightarm', 'rupperarm', 'rightupperarm'],
  leftLowerArm: ['lforearm', 'leftforearm', 'larm', 'leftlowerarm'],
  rightLowerArm: ['rforearm', 'rightforearm', 'rarm', 'rightlowerarm'],
  leftUpperLeg: ['lthigh', 'leftupleg', 'leftthigh', 'leftupperleg', 'lhipjoint'],
  rightUpperLeg: ['rthigh', 'rightupleg', 'rightthigh', 'rightupperleg', 'rhipjoint'],
  leftLowerLeg: ['lshin', 'leftleg', 'lcalf', 'leftlowerleg', 'lknee'],
  rightLowerLeg: ['rshin', 'rightleg', 'rcalf', 'rightlowerleg', 'rknee'],
  leftFoot: ['lfoot', 'leftfoot', 'lankle'],
  rightFoot: ['rfoot', 'rightfoot', 'rankle'],
  leftToes: ['ltoebase', 'lefttoebase', 'ltoe', 'lefttoes'],
  rightToes: ['rtoebase', 'righttoebase', 'rtoe', 'righttoes'],
};

const AXIS_X = new Vector3(1, 0, 0);
const AXIS_Y = new Vector3(0, 1, 0);
const AXIS_Z = new Vector3(0, 0, 1);

function parseBvhDocument(text: string) {
  const lines = text.split(/\r?\n/);
  const joints: BvhJoint[] = [];
  const stack: BvhJoint[] = [];
  let totalChannels = 0;
  let lineIndex = 0;

  while (lineIndex < lines.length) {
    const line = lines[lineIndex].trim();
    lineIndex++;
    if (!line) continue;
    if (/^MOTION\b/i.test(line)) break;

    const rootOrJoint = /^(?:ROOT|JOINT)\s+(.+)$/i.exec(line);
    if (rootOrJoint) {
      const parent = stack.at(-1) ?? null;
      const joint: BvhJoint = {
        name: rootOrJoint[1].trim(),
        parent,
        offset: [0, 0, 0],
        worldRestPos: parent ? [...parent.worldRestPos] : [0, 0, 0],
        channels: [],
        channelOffset: totalChannels,
        isEndSite: false,
      };
      joints.push(joint);
      stack.push(joint);
      continue;
    }

    if (/^End\s+Site\b/i.test(line)) {
      const parent = stack.at(-1) ?? null;
      const joint: BvhJoint = {
        name: 'End Site',
        parent,
        offset: [0, 0, 0],
        worldRestPos: parent ? [...parent.worldRestPos] : [0, 0, 0],
        channels: [],
        channelOffset: totalChannels,
        isEndSite: true,
      };
      joints.push(joint);
      stack.push(joint);
      continue;
    }

    if (line === '{') continue;
    if (line === '}') {
      stack.pop();
      continue;
    }

    const offsetMatch = /^OFFSET\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/i.exec(line);
    if (offsetMatch && stack.length > 0) {
      const cur = stack.at(-1)!;
      const ox = Number(offsetMatch[1]);
      const oy = Number(offsetMatch[2]);
      const oz = Number(offsetMatch[3]);
      if (!Number.isFinite(ox + oy + oz)) throw new Error('BVH 骨骼偏移包含无效数值。');
      cur.offset = [ox, oy, oz];
      const p = cur.parent?.worldRestPos ?? [0, 0, 0];
      cur.worldRestPos = [p[0] + ox, p[1] + oy, p[2] + oz];
      continue;
    }

    const chanMatch = /^CHANNELS\s+(\d+)\s+(.+)$/i.exec(line);
    if (chanMatch && stack.length > 0) {
      const count = Number(chanMatch[1]);
      const names = chanMatch[2].trim().split(/\s+/) as ChannelName[];
      if (names.length < count || count > 6) throw new Error('BVH 通道定义无效。');
      const cur = stack.at(-1)!;
      cur.channels = names.slice(0, count);
      cur.channelOffset = totalChannels;
      totalChannels += count;
    }
  }

  let frameCount = 0;
  let frameTime = 1 / 30;
  while (lineIndex < lines.length) {
    const line = lines[lineIndex].trim();
    if (!line) { lineIndex++; continue; }
    const fMatch = /^Frames\s*:\s*(\d+)/i.exec(line);
    if (fMatch) { frameCount = Number(fMatch[1]); lineIndex++; continue; }
    const ftMatch = /^Frame\s+Time\s*:\s*([-+0-9.eE]+)/i.exec(line);
    if (ftMatch) { frameTime = Number(ftMatch[1]); lineIndex++; break; }
    break;
  }

  if (!joints.length || totalChannels <= 0 || frameCount < 1 || !Number.isFinite(frameTime) || frameTime <= 0) {
    throw new Error('请选择有效的 BVH 动捕文件。');
  }

  const maxFrames = Math.min(frameCount, Math.ceil(MAX_MOTION_SECONDS / frameTime) + 1);
  const frames: Float32Array[] = [];
  for (; lineIndex < lines.length && frames.length < maxFrames; lineIndex++) {
    const line = lines[lineIndex].trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    if (parts.length < totalChannels) continue;
    const row = new Float32Array(totalChannels);
    for (let i = 0; i < totalChannels; i++) {
      const val = Number(parts[i]);
      if (!Number.isFinite(val)) throw new Error('BVH 动作帧包含无效数值。');
      row[i] = val;
    }
    frames.push(row);
  }

  if (frames.length < 1) throw new Error('BVH 文件不包含有效的动作关键帧。');
  return { joints: joints.filter((j) => !j.isEndSite), frames, frameTime };
}

function mapBvhJoints(joints: BvhJoint[]) {
  const aliasIndex = new Map<string, BvhJoint[]>();
  for (const joint of joints) {
    const parts = boneNameParts(joint.name);
    for (let i = 0; i < parts.length; i++) {
      const key = parts.slice(i).join('');
      const list = aliasIndex.get(key) ?? [];
      list.push(joint);
      aliasIndex.set(key, list);
    }
  }

  const matched = new Map<MotionBone, BvhJoint>();
  const used = new Set<BvhJoint>();
  for (const bone of MOTION_BONES as MotionBone[]) {
    const candidates = [...(BONE_ALIASES[bone] ?? []), ...(EXTRA_BVH_ALIASES[bone] ?? [])];
    const found = candidates
      .flatMap((alias) => aliasIndex.get(alias) ?? [])
      .find((j) => !used.has(j) && j.channels.length > 0);
    if (!found) continue;
    matched.set(bone, found);
    used.add(found);
  }

  // Fallback: assign root joint with 6 channels to hips if not explicitly matched
  if (!matched.has('hips')) {
    const root = joints.find((j) => !j.parent && j.channels.length >= 3 && !used.has(j));
    if (root) matched.set('hips', root);
  }
  return matched;
}

export function inspectBvhMotionFile(fileName: string, buffer: ArrayBuffer) {
  if (buffer.byteLength < 32 || buffer.byteLength > MOTION_FILE_BYTES) {
    throw new Error(`请选择 ${MOTION_FILE_MIB} MiB 以内的 BVH 动作文件。`);
  }
  const text = new TextDecoder('utf-8').decode(buffer);
  if (!/\bHIERARCHY\b/i.test(text) || !/\bMOTION\b/i.test(text)) {
    throw new Error('请选择有效的 BVH 骨骼动捕文件。');
  }
  const baseName = fileName.replace(/\.[^.]+$/, '').slice(0, 80) || 'BVH 动作';

  function read(): MotionImport {
    const { joints, frames, frameTime } = parseBvhDocument(text);
    const matched = mapBvhJoints(joints);
    if (matched.size === 0) throw new Error('BVH 文件中没有识别到可匹配的人形骨骼。');

    const rawDuration = Math.min(MAX_MOTION_SECONDS, Math.max(frameTime, (frames.length - 1) * frameTime));
    const stepStride = frames.length > 900 ? Math.ceil(frames.length / 900) : 1;
    const sampledIndices: number[] = [];
    for (let i = 0; i < frames.length; i += stepStride) sampledIndices.push(i);
    if (sampledIndices.at(-1) !== frames.length - 1) sampledIndices.push(frames.length - 1);
    const rawTimes = sampledIndices.map((idx) => Math.min(rawDuration, idx * frameTime));

    // Estimate character height in BVH units for root position normalization
    let minY = Infinity;
    let maxY = -Infinity;
    for (const j of joints) {
      if (j.worldRestPos[1] < minY) minY = j.worldRestPos[1];
      if (j.worldRestPos[1] > maxY) maxY = j.worldRestPos[1];
    }
    const height = Math.max(1e-4, maxY - minY);

    const tracks: MotionTrack[] = [];
    const qTotal = new Quaternion();
    const qStep = new Quaternion();

    for (const [bone, joint] of matched) {
      const rotChannels = joint.channels
        .map((ch, idx) => ({ ch, idx: joint.channelOffset + idx }))
        .filter(({ ch }) => ch === 'Xrotation' || ch === 'Yrotation' || ch === 'Zrotation');

      if (rotChannels.length > 0) {
        const rawValues: number[] = [];
        for (const frameIdx of sampledIndices) {
          const row = frames[frameIdx];
          qTotal.identity();
          for (const { ch, idx } of rotChannels) {
            const rad = MathUtils.degToRad(row[idx]);
            const axis = ch === 'Xrotation' ? AXIS_X : ch === 'Yrotation' ? AXIS_Y : AXIS_Z;
            qStep.setFromAxisAngle(axis, rad);
            qTotal.multiply(qStep);
          }
          qTotal.normalize();
          rawValues.push(qTotal.x, qTotal.y, qTotal.z, qTotal.w);
        }
        const simplified = simplifyQuaternionTrack(rawTimes, rawValues, 0.012);
        tracks.push({ bone, times: simplified.times, values: simplified.values, step: false });
      }

      if (bone === 'hips') {
        const xIdx = joint.channels.indexOf('Xposition');
        const yIdx = joint.channels.indexOf('Yposition');
        const zIdx = joint.channels.indexOf('Zposition');
        if (xIdx !== -1 && yIdx !== -1 && zIdx !== -1) {
          const ox = joint.channelOffset + xIdx;
          const oy = joint.channelOffset + yIdx;
          const oz = joint.channelOffset + zIdx;
          const baseX = frames[0][ox];
          const baseY = frames[0][oy];
          const baseZ = frames[0][oz];
          const rawPos: number[] = [];
          for (const frameIdx of sampledIndices) {
            const row = frames[frameIdx];
            rawPos.push(
              MathUtils.clamp((row[ox] - baseX) / height, -1.5, 1.5),
              MathUtils.clamp((row[oy] - baseY) / height, -0.35, 0.8),
              MathUtils.clamp((row[oz] - baseZ) / height, -1.5, 1.5),
            );
          }
          const simplified = simplifyVectorTrack(rawTimes, rawPos, 3, 0.005);
          tracks.push({ bone: 'rootPos', times: simplified.times, values: simplified.values, step: false });
        }
      }
    }

    // Enforce global MAX_MOTION_KEYS safety budget with progressive simplification if needed
    let totalKeys = tracks.reduce((sum, t) => sum + t.times.length, 0);
    if (totalKeys > MAX_MOTION_KEYS) {
      for (let i = 0; i < tracks.length; i++) {
        const t = tracks[i];
        const next = t.bone === 'rootPos'
          ? simplifyVectorTrack(t.times, t.values, 3, 0.014)
          : simplifyQuaternionTrack(t.times, t.values, 0.03);
        tracks[i] = { ...t, times: next.times, values: next.values };
      }
      totalKeys = tracks.reduce((sum, t) => sum + t.times.length, 0);
      if (totalKeys > MAX_MOTION_KEYS) throw new Error('BVH 动作关键帧过多，请先在建模软件中裁剪或降采样。');
    }

    const duration = Math.max(frameTime, ...tracks.map((t) => t.times.at(-1) ?? 0));
    validateMotionTracks(tracks, duration);
    return { name: baseName, fileName, format: 'bvh', duration, tracks };
  }

  return { names: [baseName], read };
}
