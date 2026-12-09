/**
 * VmdImport — MMD Vocaloid Motion Data (.vmd v1/v2) binary parser supporting Japanese Shift-JIS
 * standard humanoid bone names, MMD cubic Bezier curve baking, LH-to-RH coordinate conversion,
 * and adaptive SLERP keyframe compression.
 *
 * CALLING SPEC:
 *   inspectVmdMotionFile(fileName: string, buffer: ArrayBuffer) -> {
 *     names: string[],
 *     read(index: number): MotionImport,
 *   }
 *   Side effects: None (pure deterministic binary parser).
 */
import { MathUtils, Quaternion } from 'three';
import { MAX_MOTION_KEYS, MAX_MOTION_SECONDS, MOTION_FILE_BYTES, MOTION_FILE_MIB, validateMotionTracks } from '../../desktop/motion-format.mjs';
import type { MotionBone, MotionImport, MotionTrack } from '../types/motions';
import { simplifyQuaternionTrack, simplifyVectorTrack } from './motionTrackUtils';

const MMD_FPS = 30;
const MMD_HEIGHT_UNITS = 15.8; // Standard MMD character height (~15.8–16.0 units for 1.6m model)

const MMD_BONE_MAP: Record<string, MotionBone> = {
  'センター': 'hips',
  'グルーブ': 'hips',
  '下半身': 'hips',
  '上半身': 'spine',
  '上半身2': 'chest',
  '首': 'neck',
  '頭': 'head',
  '左肩': 'leftShoulder',
  '右肩': 'rightShoulder',
  '左腕': 'leftUpperArm',
  '右腕': 'rightUpperArm',
  '左ひじ': 'leftLowerArm',
  '右ひじ': 'rightLowerArm',
  '左手首': 'leftHand',
  '右手首': 'rightHand',
  '左足': 'leftUpperLeg',
  '右足': 'rightUpperLeg',
  '左ひざ': 'leftLowerLeg',
  '右ひざ': 'rightLowerLeg',
  '左足首': 'leftFoot',
  '右足首': 'rightFoot',
  '左つま先': 'leftToes',
  '右つま先': 'rightToes',
};

interface VmdBoneFrame {
  frame: number;
  px: number;
  py: number;
  pz: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  // Bezier control points for rotation curve (normalized 0..1)
  rx1: number;
  ry1: number;
  rx2: number;
  ry2: number;
}

function createShiftJisDecoder() {
  try {
    return new TextDecoder('shift-jis');
  } catch {
    return new TextDecoder('utf-8');
  }
}

function readCString(bytes: Uint8Array, offset: number, length: number, decoder: TextDecoder): string {
  let end = offset;
  const limit = Math.min(bytes.length, offset + length);
  while (end < limit && bytes[end] !== 0) end++;
  return decoder.decode(bytes.subarray(offset, end)).trim();
}

function evaluateBezier(x: number, x1: number, y1: number, x2: number, y2: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (Math.abs(x1 - y1) < 0.01 && Math.abs(x2 - y2) < 0.01) return x;
  // Newton-Raphson / bisection solve for parameter t where B_x(t) = x
  let lo = 0;
  let hi = 1;
  let t = x;
  for (let iter = 0; iter < 8; iter++) {
    const inv = 1 - t;
    const bx = 3 * inv * inv * t * x1 + 3 * inv * t * t * x2 + t * t * t;
    if (Math.abs(bx - x) < 1e-4) break;
    if (bx < x) lo = t;
    else hi = t;
    t = 0.5 * (lo + hi);
  }
  const inv = 1 - t;
  return 3 * inv * inv * t * y1 + 3 * inv * t * t * y2 + t * t * t;
}

function parseVmdHeader(buffer: ArrayBuffer) {
  if (buffer.byteLength < 54 || buffer.byteLength > MOTION_FILE_BYTES) {
    throw new Error(`请选择 ${MOTION_FILE_MIB} MiB 以内的 VMD 动作文件。`);
  }
  const bytes = new Uint8Array(buffer);
  const ascii = new TextDecoder('ascii').decode(bytes.subarray(0, 30));
  let modelNameLen = 0;
  if (ascii.startsWith('Vocaloid Motion Data 0002')) modelNameLen = 20;
  else if (ascii.startsWith('Vocaloid Motion Data file')) modelNameLen = 10;
  else throw new Error('请选择有效的 MMD VMD 动作文件。');

  const decoder = createShiftJisDecoder();
  const modelName = readCString(bytes, 30, modelNameLen, decoder);
  const countOffset = 30 + modelNameLen;
  if (countOffset + 4 > buffer.byteLength) throw new Error('VMD 文件头不完整。');
  const view = new DataView(buffer);
  const boneFrameCount = view.getUint32(countOffset, true);
  const dataOffset = countOffset + 4;
  if (boneFrameCount === 0 || dataOffset + boneFrameCount * 111 > buffer.byteLength) {
    throw new Error('VMD 骨骼关键帧数据损坏或为空。');
  }
  return { bytes, view, decoder, modelName, boneFrameCount, dataOffset };
}

export function inspectVmdMotionFile(fileName: string, buffer: ArrayBuffer) {
  const header = parseVmdHeader(buffer);
  const fallbackName = fileName.replace(/\.[^.]+$/, '').slice(0, 80) || 'VMD 动作';
  const clipName = header.modelName && header.modelName.length >= 2 ? `${fallbackName} (${header.modelName})`.slice(0, 80) : fallbackName;

  function read(): MotionImport {
    const { bytes, view, decoder, boneFrameCount, dataOffset } = header;
    const byBone = new Map<MotionBone, Map<number, VmdBoneFrame>>();
    let maxFrame = 0;

    for (let i = 0; i < boneFrameCount; i++) {
      const base = dataOffset + i * 111;
      const rawName = readCString(bytes, base, 15, decoder);
      const mapped = MMD_BONE_MAP[rawName];
      if (!mapped) continue;

      const frame = view.getUint32(base + 15, true);
      if (frame / MMD_FPS > MAX_MOTION_SECONDS) continue;

      const px = view.getFloat32(base + 19, true);
      const py = view.getFloat32(base + 23, true);
      const pz = view.getFloat32(base + 27, true);
      const qx = view.getFloat32(base + 31, true);
      const qy = view.getFloat32(base + 35, true);
      const qz = view.getFloat32(base + 39, true);
      const qw = view.getFloat32(base + 43, true);
      if (!Number.isFinite(px + py + pz + qx + qy + qz + qw)) continue;
      const len = Math.hypot(qx, qy, qz, qw);
      if (len < 1e-6) continue;

      // VMD interpolation table (64 bytes at base + 47): rotation Bezier is at indices 3, 7, 11, 15
      const rx1 = bytes[base + 47 + 3] / 127;
      const ry1 = bytes[base + 47 + 7] / 127;
      const rx2 = bytes[base + 47 + 11] / 127;
      const ry2 = bytes[base + 47 + 15] / 127;

      // Convert MMD left-handed (-Z forward) to glTF right-handed (+Z forward):
      // Position: (x, y, -z); Quaternion: (-qx, -qy, +qz, +qw)
      const invLen = 1 / len;
      const entry: VmdBoneFrame = {
        frame,
        px,
        py,
        pz: -pz,
        qx: -qx * invLen,
        qy: -qy * invLen,
        qz: qz * invLen,
        qw: qw * invLen,
        rx1,
        ry1,
        rx2,
        ry2,
      };

      // Prioritize センター/下半身 cleanly if multiple MMD hips bones map to 'hips'
      const boneFrames = byBone.get(mapped) ?? new Map<number, VmdBoneFrame>();
      const existing = boneFrames.get(frame);
      if (!existing || rawName === 'センター') {
        boneFrames.set(frame, entry);
      }
      byBone.set(mapped, boneFrames);
      if (frame > maxFrame) maxFrame = frame;
    }

    if (byBone.size === 0) {
      throw new Error('VMD 文件中没有找到可匹配的标准人形骨骼轨道。');
    }

    const duration = Math.max(1 / MMD_FPS, maxFrame / MMD_FPS);
    const tracks: MotionTrack[] = [];
    const qA = new Quaternion();
    const qB = new Quaternion();
    const qOut = new Quaternion();

    for (const [bone, frameMap] of byBone) {
      const sorted = [...frameMap.values()].sort((a, b) => a.frame - b.frame);
      const bakedTimes: number[] = [];
      const bakedQuats: number[] = [];
      const bakedPos: number[] = [];

      for (let i = 0; i < sorted.length; i++) {
        const cur = sorted[i];
        bakedTimes.push(cur.frame / MMD_FPS);
        bakedQuats.push(cur.qx, cur.qy, cur.qz, cur.qw);
        if (bone === 'hips') {
          bakedPos.push(
            MathUtils.clamp(cur.px / MMD_HEIGHT_UNITS, -1.5, 1.5),
            MathUtils.clamp(cur.py / MMD_HEIGHT_UNITS, -0.35, 0.8),
            MathUtils.clamp(cur.pz / MMD_HEIGHT_UNITS, -1.5, 1.5),
          );
        }

        // Bake intermediate samples when a non-linear Bezier curve spans > 2 frames
        const next = sorted[i + 1];
        if (next && next.frame - cur.frame > 2) {
          const isNonLinear = Math.abs(next.rx1 - next.ry1) > 0.04 || Math.abs(next.rx2 - next.ry2) > 0.04;
          if (isNonLinear) {
            const span = next.frame - cur.frame;
            const subSteps = Math.min(8, Math.max(2, Math.floor(span / 3)));
            qA.set(cur.qx, cur.qy, cur.qz, cur.qw);
            qB.set(next.qx, next.qy, next.qz, next.qw);
            for (let s = 1; s < subSteps; s++) {
              const frac = s / subSteps;
              const eased = evaluateBezier(frac, next.rx1, next.ry1, next.rx2, next.ry2);
              qOut.copy(qA).slerp(qB, eased);
              bakedTimes.push((cur.frame + span * frac) / MMD_FPS);
              bakedQuats.push(qOut.x, qOut.y, qOut.z, qOut.w);
              if (bone === 'hips') {
                bakedPos.push(
                  MathUtils.clamp(MathUtils.lerp(cur.px, next.px, eased) / MMD_HEIGHT_UNITS, -1.5, 1.5),
                  MathUtils.clamp(MathUtils.lerp(cur.py, next.py, eased) / MMD_HEIGHT_UNITS, -0.35, 0.8),
                  MathUtils.clamp(MathUtils.lerp(cur.pz, next.pz, eased) / MMD_HEIGHT_UNITS, -1.5, 1.5),
                );
              }
            }
          }
        }
      }

      const simpQ = simplifyQuaternionTrack(bakedTimes, bakedQuats, 0.012);
      tracks.push({ bone, times: simpQ.times, values: simpQ.values, step: false });

      if (bone === 'hips' && bakedPos.some((v) => Math.abs(v) > 0.005)) {
        const simpP = simplifyVectorTrack(bakedTimes, bakedPos, 3, 0.005);
        tracks.push({ bone: 'rootPos', times: simpP.times, values: simpP.values, step: false });
      }
    }

    let totalKeys = tracks.reduce((sum, t) => sum + t.times.length, 0);
    if (totalKeys > MAX_MOTION_KEYS) {
      for (let i = 0; i < tracks.length; i++) {
        const t = tracks[i];
        const next = t.bone === 'rootPos'
          ? simplifyVectorTrack(t.times, t.values, 3, 0.015)
          : simplifyQuaternionTrack(t.times, t.values, 0.032);
        tracks[i] = { ...t, times: next.times, values: next.values };
      }
      totalKeys = tracks.reduce((sum, t) => sum + t.times.length, 0);
      if (totalKeys > MAX_MOTION_KEYS) throw new Error('VMD 动作关键帧过多，请裁剪时长后重试。');
    }

    validateMotionTracks(tracks, duration);
    return { name: clipName, fileName, format: 'vmd', duration, tracks };
  }

  return { names: [clipName], read };
}
