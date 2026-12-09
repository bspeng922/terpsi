/**
 * MotionTrackUtils — Deterministic quaternion continuity enforcement and Ramer-Douglas-Peucker
 * adaptive keyframe compression for imported BVH, VMD, GLB, and VRMA motion tracks.
 *
 * CALLING SPEC:
 *   ensureQuaternionContinuity(values: number[]) -> number[]
 *   simplifyQuaternionTrack(times: number[], values: number[], maxAngleRad?: number) -> { times, values }
 *   simplifyVectorTrack(times: number[], values: number[], stride: number, tolerance?: number) -> { times, values }
 *   Side effects: None (pure deterministic track math).
 */
import { Quaternion } from 'three';

export function ensureQuaternionContinuity(values: number[]): number[] {
  const out = values.slice();
  for (let i = 4; i < out.length; i += 4) {
    const dot = out[i - 4] * out[i] + out[i - 3] * out[i + 1] + out[i - 2] * out[i + 2] + out[i - 1] * out[i + 3];
    if (dot < 0) {
      out[i] = -out[i];
      out[i + 1] = -out[i + 1];
      out[i + 2] = -out[i + 2];
      out[i + 3] = -out[i + 3];
    }
  }
  return out;
}

const _qA = new Quaternion();
const _qB = new Quaternion();
const _qInterp = new Quaternion();
const _qActual = new Quaternion();

export function simplifyQuaternionTrack(
  times: number[],
  values: number[],
  maxAngleRad = 0.012,
): { times: number[]; values: number[] } {
  const continuous = ensureQuaternionContinuity(values);
  const count = times.length;
  if (count <= 2) return { times: times.slice(), values: continuous };

  const keep = new Uint8Array(count);
  keep[0] = 1;
  keep[count - 1] = 1;
  const stack: Array<[number, number]> = [[0, count - 1]];

  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end - start <= 1) continue;
    const t0 = times[start];
    const span = times[end] - t0;
    _qA.fromArray(continuous, start * 4);
    _qB.fromArray(continuous, end * 4);

    let worstIndex = -1;
    let worstError = maxAngleRad;

    for (let i = start + 1; i < end; i++) {
      const alpha = span > 1e-8 ? (times[i] - t0) / span : 0;
      _qInterp.copy(_qA).slerp(_qB, alpha);
      _qActual.fromArray(continuous, i * 4);
      const angle = _qInterp.angleTo(_qActual);
      if (angle > worstError) {
        worstError = angle;
        worstIndex = i;
      }
    }

    if (worstIndex !== -1) {
      keep[worstIndex] = 1;
      stack.push([start, worstIndex], [worstIndex, end]);
    }
  }

  const outTimes: number[] = [];
  const outValues: number[] = [];
  for (let i = 0; i < count; i++) {
    if (!keep[i]) continue;
    outTimes.push(times[i]);
    const o = i * 4;
    outValues.push(continuous[o], continuous[o + 1], continuous[o + 2], continuous[o + 3]);
  }
  return { times: outTimes, values: outValues };
}

export function simplifyVectorTrack(
  times: number[],
  values: number[],
  stride: number,
  tolerance = 0.004,
): { times: number[]; values: number[] } {
  const count = times.length;
  if (count <= 2) return { times: times.slice(), values: values.slice() };

  const keep = new Uint8Array(count);
  keep[0] = 1;
  keep[count - 1] = 1;
  const stack: Array<[number, number]> = [[0, count - 1]];
  const tolSq = tolerance * tolerance;

  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end - start <= 1) continue;
    const t0 = times[start];
    const span = times[end] - t0;
    let worstIndex = -1;
    let worstErrSq = tolSq;

    for (let i = start + 1; i < end; i++) {
      const alpha = span > 1e-8 ? (times[i] - t0) / span : 0;
      let errSq = 0;
      for (let c = 0; c < stride; c++) {
        const expected = values[start * stride + c] + (values[end * stride + c] - values[start * stride + c]) * alpha;
        const diff = values[i * stride + c] - expected;
        errSq += diff * diff;
      }
      if (errSq > worstErrSq) {
        worstErrSq = errSq;
        worstIndex = i;
      }
    }

    if (worstIndex !== -1) {
      keep[worstIndex] = 1;
      stack.push([start, worstIndex], [worstIndex, end]);
    }
  }

  const outTimes: number[] = [];
  const outValues: number[] = [];
  for (let i = 0; i < count; i++) {
    if (!keep[i]) continue;
    outTimes.push(times[i]);
    const o = i * stride;
    for (let c = 0; c < stride; c++) outValues.push(values[o + c]);
  }
  return { times: outTimes, values: outValues };
}
