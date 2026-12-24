/**
 * NativeMotion — Compact binary (.tmot) decoder and full-skeleton direct bone driver
 * for 1:1 original-fidelity showcase animations (body, 30 fingers, corrective Twist
 * bones, facial bones, and authored hair/cloth/skirt tracks).
 *
 * CALLING SPEC:
 *   parseNativeMotionBinary(buffer: ArrayBuffer) -> NativeMotionClip
 *   loadNativeMotionUrl(url: string) -> Promise<NativeMotionClip>
 *   getCachedNativeMotion(url: string) -> NativeMotionClip | undefined
 *   createNativeMotionRig(skeletons: ReadonlySet<THREE.Skeleton>) -> NativeMotionRig
 *     rig.boneCount: number
 *     rig.apply(clip: NativeMotionClip | null, time: number, dt: number) -> boolean
 *     rig.reset() -> void
 *   Side effects: loadNativeMotionUrl fetches & caches decoded binary clips; rig.apply mutates skeleton bone local transforms.
 */
import * as THREE from 'three';

const TMOT_MAGIC = 0x544f4d54; // 'TMOT' little-endian
const TMOT_VERSION = 1;
const INV_U16 = 1 / 65535;
const INV_I16 = 1 / 32767;

export interface NativeMotionClip {
  duration: number;
  trackCount: number;
  rotTracks: Map<string, THREE.QuaternionLinearInterpolant>;
  posTracks: Map<string, THREE.LinearInterpolant>;
}

interface BoneRestState {
  bone: THREE.Object3D;
  restPos: THREE.Vector3;
  restQuat: THREE.Quaternion;
  isCore: boolean;
}

export interface NativeMotionRig {
  boneCount: number;
  apply: (clip: NativeMotionClip | null, time: number, dt: number) => boolean;
  reset: () => void;
}

const decodedCache = new Map<string, NativeMotionClip>();
const pendingCache = new Map<string, Promise<NativeMotionClip>>();

export function parseNativeMotionBinary(buffer: ArrayBuffer): NativeMotionClip {
  if (buffer.byteLength < 16) throw new Error('无效的原生动作文件（长度不足）。');
  const view = new DataView(buffer);
  const magic = view.getUint32(0, true);
  const version = view.getUint16(4, true);
  const trackCount = view.getUint16(6, true);
  const duration = view.getFloat32(8, true);
  if (magic !== TMOT_MAGIC || version !== TMOT_VERSION || !Number.isFinite(duration) || duration <= 0) {
    throw new Error('不支持的原生动作二进制格式。');
  }

  const decoder = new TextDecoder('utf-8');
  const bytes = new Uint8Array(buffer);
  const rotTracks = new Map<string, THREE.QuaternionLinearInterpolant>();
  const posTracks = new Map<string, THREE.LinearInterpolant>();
  let offset = 16;

  for (let i = 0; i < trackCount; i++) {
    if (offset + 4 > buffer.byteLength) throw new Error('原生动作轨道数据损坏。');
    const nameLen = view.getUint8(offset);
    offset += 1;
    if (offset + nameLen + 3 > buffer.byteLength) throw new Error('原生动作骨骼名越界。');
    const name = decoder.decode(bytes.subarray(offset, offset + nameLen));
    offset += nameLen;

    const pathId = view.getUint8(offset);
    const keyCount = view.getUint16(offset + 1, true);
    offset += 3;
    if (keyCount === 0) throw new Error('原生动作轨道缺少关键帧。');

    const timesBytes = keyCount * 2;
    if (offset + timesBytes > buffer.byteLength) throw new Error('原生动作时间戳越界。');
    const times = new Float32Array(keyCount);
    for (let k = 0; k < keyCount; k++) {
      times[k] = view.getUint16(offset + k * 2, true) * INV_U16 * duration;
    }
    offset += timesBytes;

    if (pathId === 0) {
      const valBytes = keyCount * 8;
      if (offset + valBytes > buffer.byteLength) throw new Error('原生动作旋转数据越界。');
      const values = new Float32Array(keyCount * 4);
      for (let k = 0; k < keyCount; k++) {
        const base = offset + k * 8;
        let x = view.getInt16(base, true) * INV_I16;
        let y = view.getInt16(base + 2, true) * INV_I16;
        let z = view.getInt16(base + 4, true) * INV_I16;
        let w = view.getInt16(base + 6, true) * INV_I16;
        const len = Math.hypot(x, y, z, w);
        if (len > 1e-6) {
          const inv = 1 / len;
          x *= inv;
          y *= inv;
          z *= inv;
          w *= inv;
        } else {
          x = 0;
          y = 0;
          z = 0;
          w = 1;
        }
        const o = k * 4;
        values[o] = x;
        values[o + 1] = y;
        values[o + 2] = z;
        values[o + 3] = w;
      }
      offset += valBytes;
      rotTracks.set(name, new THREE.QuaternionLinearInterpolant(times, values, 4));
    } else if (pathId === 1) {
      const valBytes = keyCount * 12;
      if (offset + valBytes > buffer.byteLength) throw new Error('原生动作位移数据越界。');
      const values = new Float32Array(keyCount * 3);
      for (let k = 0; k < keyCount * 3; k++) {
        values[k] = view.getFloat32(offset + k * 4, true);
      }
      offset += valBytes;
      posTracks.set(name, new THREE.LinearInterpolant(times, values, 3));
    } else {
      throw new Error(`未知的原生动作通道类型：${pathId}`);
    }
  }

  return { duration, trackCount, rotTracks, posTracks };
}

export function getCachedNativeMotion(url: string): NativeMotionClip | undefined {
  return decodedCache.get(url);
}

export function loadNativeMotionUrl(url: string): Promise<NativeMotionClip> {
  const existing = decodedCache.get(url);
  if (existing) return Promise.resolve(existing);
  let pending = pendingCache.get(url);
  if (!pending) {
    pending = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`加载原生动作失败（${res.status}）`);
        return res.arrayBuffer();
      })
      .then((buf) => {
        const clip = parseNativeMotionBinary(buf);
        decodedCache.set(url, clip);
        pendingCache.delete(url);
        return clip;
      })
      .catch((error) => {
        pendingCache.delete(url);
        throw error;
      });
    pendingCache.set(url, pending);
  }
  return pending;
}

const _qSample = new THREE.Quaternion();
const _vSample = new THREE.Vector3();

export function createNativeMotionRig(
  skeletons: ReadonlySet<THREE.Skeleton>,
  coreBones?: ReadonlySet<THREE.Object3D>,
): NativeMotionRig {
  const byName = new Map<string, BoneRestState>();
  const seen = new Set<THREE.Object3D>();
  for (const skeleton of skeletons) {
    for (const bone of skeleton.bones) {
      if (!bone || seen.has(bone)) continue;
      seen.add(bone);
      const authored = typeof bone.userData.name === 'string' && bone.userData.name ? bone.userData.name : bone.name;
      if (authored && !byName.has(authored)) {
        byName.set(authored, {
          bone,
          restPos: bone.position.clone(),
          restQuat: bone.quaternion.clone(),
          isCore: Boolean(coreBones?.has(bone)),
        });
      }
    }
  }

  const touched = new Set<BoneRestState>();
  const rotations: { bone: THREE.Object3D; track: THREE.QuaternionLinearInterpolant }[] = [];
  const positions: { bone: THREE.Object3D; track: THREE.LinearInterpolant }[] = [];
  let activeClipRef: NativeMotionClip | null = null;
  let elapsedInClip = 0;

  return {
    boneCount: byName.size,
    apply(clip: NativeMotionClip | null, time: number, dt: number): boolean {
      const safeDt = Math.max(0, Math.min(dt, 0.1));
      if (!clip) {
        if (activeClipRef) {
          activeClipRef = null;
          rotations.length = positions.length = 0;
          elapsedInClip = 0;
        }
        if (touched.size === 0) return false;
        if (safeDt === 0) {
          for (const entry of touched) {
            entry.bone.position.copy(entry.restPos);
            entry.bone.quaternion.copy(entry.restQuat);
          }
          touched.clear();
          return false;
        }
        const alpha = 1 - Math.exp(-16 * safeDt);
        let maxResidual = 0;
        for (const entry of touched) {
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
          for (const entry of touched) {
            entry.bone.position.copy(entry.restPos);
            if (!entry.isCore) entry.bone.quaternion.copy(entry.restQuat);
          }
          touched.clear();
        }
        return false;
      }

      if (activeClipRef !== clip) {
        // Resolve authored names once on clip entry. An incompatible clip must
        // leave the previous bindings intact for resume or blend-out.
        let hasBindings = false;
        for (const name of byName.keys()) {
          if (clip.rotTracks.has(name) || clip.posTracks.has(name)) {
            hasBindings = true;
            break;
          }
        }
        if (!hasBindings) return false;
        rotations.length = positions.length = 0;
        activeClipRef = clip;
        elapsedInClip = 0;
        touched.clear();
        // The exporter omits constant bind channels. Clear residual spring, face, and clip poses on entry.
        for (const [name, entry] of byName) {
          const rotation = clip.rotTracks.get(name);
          const position = clip.posTracks.get(name);
          if (rotation) rotations.push({ bone: entry.bone, track: rotation });
          else entry.bone.quaternion.copy(entry.restQuat);
          if (position) positions.push({ bone: entry.bone, track: position });
          else entry.bone.position.copy(entry.restPos);
          if (rotation || position) touched.add(entry);
        }
      } else {
        elapsedInClip += safeDt;
      }

      const clampedTime = THREE.MathUtils.clamp(time, 0, clip.duration);
      // Brief 0.12s smooth entry blend avoids pop when starting from idle
      const entryBlend = elapsedInClip < 0.12 && safeDt > 0
        ? Math.min(1, Math.max(0.25, elapsedInClip / 0.12))
        : 1;

      for (const { bone, track } of rotations) {
        const val = track.evaluate(clampedTime);
        _qSample.set(val[0], val[1], val[2], val[3]).normalize();
        if (entryBlend < 1) bone.quaternion.slerp(_qSample, entryBlend);
        else bone.quaternion.copy(_qSample);
      }

      for (const { bone, track } of positions) {
        const val = track.evaluate(clampedTime);
        _vSample.set(val[0], val[1], val[2]);
        if (entryBlend < 1) bone.position.lerp(_vSample, entryBlend);
        else bone.position.copy(_vSample);
      }

      return true;
    },
    reset() {
      activeClipRef = null;
      rotations.length = positions.length = 0;
      elapsedInClip = 0;
      for (const entry of touched) {
        entry.bone.position.copy(entry.restPos);
        entry.bone.quaternion.copy(entry.restQuat);
      }
      touched.clear();
    },
  };
}
