import { Matrix4, Quaternion, Vector3 } from 'three';
import { MAX_MOTION_KEYS, MAX_MOTION_SECONDS, MOTION_BONES, MOTION_FILE_BYTES, MOTION_FILE_MIB, validateMotionTracks } from '../../desktop/motion-format.mjs';
import type { MotionBone, MotionImport, MotionTrack } from '../types/motions';
import { inspectBvhMotionFile } from './bvhImport';
import { BONE_ALIASES, boneNameParts } from './externalAvatar';
import { inspectVmdMotionFile } from './vmdImport';

interface ModelNode {
  name?: string;
  children?: number[];
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
}

interface Animation {
  name?: string;
  channels: Array<{ sampler: number; target: { node?: number; path: string } }>;
  samplers: Array<{ input: number; output: number; interpolation?: 'LINEAR' | 'STEP' | 'CUBICSPLINE' }>;
}

interface GltfMotion {
  asset?: { version?: string };
  nodes?: ModelNode[];
  animations?: Animation[];
  skins?: { joints: number[] }[];
  buffers?: { uri?: string; byteLength: number }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; extensions?: unknown }[];
  accessors?: { bufferView?: number; byteOffset?: number; componentType: number; type: string; count: number; sparse?: unknown }[];
  extensions?: { VRMC_vrm_animation?: { humanoid?: { humanBones?: Partial<Record<MotionBone, { node: number }>> } } };
}

const invalid = () => new Error('动作文件包含无效的 glTF 骨骼或关键帧。');
const within = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;
const finite = (values: number[], length: number) => values.length === length && values.every(Number.isFinite);

function readContainer(buffer: ArrayBuffer) {
  if (buffer.byteLength < 28 || buffer.byteLength > MOTION_FILE_BYTES) throw new Error(`请选择 ${MOTION_FILE_MIB} MiB 以内的 VRMA 或 GLB 动作文件。`);
  const header = new DataView(buffer);
  if (header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 2 || header.getUint32(8, true) !== buffer.byteLength) throw invalid();
  let model: GltfMotion | undefined;
  let binary: DataView | undefined;
  for (let offset = 12; offset < buffer.byteLength;) {
    if (offset + 8 > buffer.byteLength) throw invalid();
    const size = header.getUint32(offset, true);
    const type = header.getUint32(offset + 4, true);
    const start = offset + 8;
    offset = start + size;
    if (offset > buffer.byteLength || size % 4) throw invalid();
    if (type === 0x4e4f534a) {
      if (model || size > 16 * 1024 * 1024) throw invalid();
      try { model = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(buffer, start, size))); }
      catch { throw invalid(); }
    } else if (type === 0x004e4942) {
      if (binary) throw invalid();
      binary = new DataView(buffer, start, size);
    }
  }
  if (model?.asset?.version !== '2.0' || !binary || !model.buffers?.length || model.buffers[0].uri
    || !within(model.buffers[0].byteLength, 1, binary.byteLength)) throw invalid();
  return { model, binary };
}

function worldMatrices(nodes: ModelNode[]) {
  const parents = new Map<number, number>();
  for (const [index, node] of nodes.entries()) {
    for (const child of node.children ?? []) {
      if (!within(child, 0, nodes.length - 1) || parents.has(child)) throw invalid();
      parents.set(child, index);
    }
  }
  const world = new Map<number, Matrix4>();
  const position = new Vector3();
  const scale = new Vector3();
  const rotation = new Quaternion();

  function read(index: number, depth = 0): Matrix4 {
    const saved = world.get(index);
    if (saved) return saved;
    if (depth > 256) throw invalid();
    const { matrix, translation = [0, 0, 0], rotation: q = [0, 0, 0, 1], scale: s = [1, 1, 1] } = nodes[index];
    const local = new Matrix4();
    if (matrix) {
      if (!finite(matrix, 16)) throw invalid();
      local.fromArray(matrix);
    } else {
      if (!finite(translation, 3) || !finite(q, 4) || !finite(s, 3)
        || Math.hypot(...q) < 0.001 || s.some((value) => Math.abs(value) < 1e-8)) throw invalid();
      local.compose(position.fromArray(translation), rotation.fromArray(q).normalize(), scale.fromArray(s));
    }
    const parent = parents.get(index);
    if (parent !== undefined) local.premultiply(read(parent, depth + 1));
    if (local.elements.some((value) => !Number.isFinite(value)) || Math.abs(local.determinant()) < 1e-20) throw invalid();
    world.set(index, local);
    return local;
  }
  return { read, parents };
}

function readFloats(model: GltfMotion, bin: DataView, index: number, type: string, columns: number) {
  const accessor = model.accessors?.[index];
  const view = accessor?.bufferView === undefined ? undefined : model.bufferViews?.[accessor.bufferView];
  if (!accessor || !view || accessor.componentType !== 5126 || accessor.type !== type || accessor.sparse
    || view.extensions || view.buffer !== 0 || !within(accessor.count, 1, MAX_MOTION_KEYS * 3)) {
    throw new Error('动作轨道需要嵌入的浮点关键帧，暂不支持压缩或稀疏轨道。');
  }
  const limit = model.buffers![0].byteLength;
  const base = view.byteOffset ?? 0;
  const offset = accessor.byteOffset ?? 0;
  const stride = view.byteStride ?? columns * 4;
  if (!within(base, 0, limit) || !within(view.byteLength, 1, limit - base)
    || !within(offset, 0, view.byteLength) || !within(stride, columns * 4, 252)
    || offset + stride * (accessor.count - 1) + columns * 4 > view.byteLength) throw invalid();
  const result = new Array<number>(accessor.count * columns);
  for (let key = 0; key < accessor.count; key++) {
    for (let component = 0; component < columns; component++) {
      const value = bin.getFloat32(base + offset + key * stride + component * 4, true);
      if (!Number.isFinite(value)) throw invalid();
      result[key * columns + component] = value;
    }
  }
  return result;
}

function mapNodes(model: GltfMotion, nodes: ModelNode[], animation: Animation, world: ReturnType<typeof worldMatrices>) {
  const explicit = model.extensions?.VRMC_vrm_animation?.humanoid?.humanBones;
  const animated = new Set(animation.channels.map(({ target }) => target.node));
  const jointIds = [...new Set(model.skins?.flatMap(({ joints }) => joints) ?? [])];
  const candidates = jointIds.length ? jointIds : [...animated];
  const aliases = new Map<string, number[]>();
  for (const index of candidates) {
    if (index === undefined || !within(index, 0, nodes.length - 1)) continue;
    const parts = boneNameParts(typeof nodes[index].name === 'string' ? nodes[index].name : '');
    for (let i = 0; i < parts.length; i++) {
      const key = parts.slice(i).join('');
      const list = aliases.get(key) ?? [];
      if (animated.has(index)) list.unshift(index);
      else list.push(index);
      aliases.set(key, list);
    }
  }
  const result = new Map<MotionBone, number>();
  const assigned = new Set<number>();
  for (const bone of MOTION_BONES as MotionBone[]) {
    const index = explicit ? explicit[bone]?.node : BONE_ALIASES[bone].flatMap((alias) => aliases.get(alias) ?? []).find((id) => !assigned.has(id));
    if (index === undefined) continue;
    if (!within(index, 0, nodes.length - 1) || assigned.has(index)) throw invalid();
    result.set(bone, index);
    assigned.add(index);
  }
  for (const [left, right, parts] of [
    ['leftUpperArm', 'rightUpperArm', ['Shoulder', 'UpperArm', 'LowerArm', 'Hand']],
    ['leftUpperLeg', 'rightUpperLeg', ['UpperLeg', 'LowerLeg', 'Foot', 'Toes']],
  ] as const) {
    const l = result.get(left);
    const r = result.get(right);
    if (l === undefined || r === undefined || world.read(l).elements[12] <= world.read(r).elements[12]) continue;
    for (const part of parts) {
      const leftName = `left${part}` as MotionBone;
      const rightName = `right${part}` as MotionBone;
      const priorLeft = result.get(leftName);
      const priorRight = result.get(rightName);
      if (priorRight === undefined) result.delete(leftName);
      else result.set(leftName, priorRight);
      if (priorLeft === undefined) result.delete(rightName);
      else result.set(rightName, priorLeft);
    }
  }
  return result;
}

function bakeCubic(times: number[], values: number[], columns: number) {
  if (times.length === 1) return { times, values: values.slice(columns, columns * 2) };
  const frames = Math.max(1, Math.ceil((times.at(-1)! - times[0]) * 30));
  const bakedTimes = new Array<number>(frames + 1);
  const baked = new Array<number>((frames + 1) * columns);
  let key = 0;
  for (let frame = 0; frame <= frames; frame++) {
    const time = times[0] + (times.at(-1)! - times[0]) * frame / frames;
    bakedTimes[frame] = time;
    while (key + 2 < times.length && time > times[key + 1]) key++;
    const span = times[key + 1] - times[key];
    const t = (time - times[key]) / span;
    const t2 = t * t;
    const t3 = t2 * t;
    for (let component = 0; component < columns; component++) {
      const a = key * columns * 3 + component;
      const b = a + columns * 3;
      baked[frame * columns + component] = (2 * t3 - 3 * t2 + 1) * values[a + columns]
        + (t3 - 2 * t2 + t) * values[a + columns * 2] * span + (-2 * t3 + 3 * t2) * values[b + columns]
        + (t3 - t2) * values[b] * span;
    }
  }
  return { times: bakedTimes, values: baked };
}

export function inspectMotionFile(fileName: string, buffer: ArrayBuffer) {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.bvh')) return inspectBvhMotionFile(fileName, buffer);
  if (lower.endsWith('.vmd')) return inspectVmdMotionFile(fileName, buffer);
  const format = lower.endsWith('.vrma') ? 'vrma' : 'glb';
  const { model, binary } = readContainer(buffer);
  const animations = model.animations;
  const nodes = model.nodes;
  if (!/\.(?:glb|vrma)$/i.test(fileName) || (format === 'vrma' && !model.extensions?.VRMC_vrm_animation?.humanoid?.humanBones)
    || !Array.isArray(animations) || animations.length < 1 || animations.length > 128
    || !Array.isArray(nodes) || nodes.length < 1 || nodes.length > 8192) {
    throw new Error('请选择包含骨骼动画的 VRMA、GLB、BVH 或 VMD 文件。');
  }
  const world = worldMatrices(nodes);
  const baseName = fileName.replace(/\.[^.]+$/, '');
  const names = animations.map((animation, index) => typeof animation?.name === 'string' && animation.name.trim()
    ? animation.name.trim().slice(0, 80) : animations.length === 1 ? baseName : `${baseName} · ${index + 1}`);

  function read(index: number): MotionImport {
    const animation = animations![index];
    if (!Array.isArray(animation?.channels) || animation.channels.length > 8192 || !Array.isArray(animation.samplers)) throw invalid();
    const matched = mapNodes(model, nodes!, animation, world);
    const byNode = new Map([...matched].map(([bone, node]) => [node, bone]));
    const tracks: MotionTrack[] = [];
    let duration = 0;
    let keys = 0;
    const identity = new Matrix4();
    const delta = new Quaternion();
    const point = new Vector3();
    const scratch = new Vector3();
    const hips = matched.get('hips');
    const head = matched.get('head');
    const feet = [matched.get('leftFoot'), matched.get('rightFoot')].filter((id) => id !== undefined);
    const height = head === undefined || hips === undefined ? 0
      : world.read(head).elements[13] - (feet.length ? Math.min(...feet.map((id) => world.read(id).elements[13])) : 2 * world.read(hips).elements[13] - world.read(head).elements[13]);
    for (const { target, sampler: samplerIndex } of animation.channels) {
      const bone = target.node === undefined ? undefined : byNode.get(target.node);
      const lift = target.path === 'translation' && bone === 'hips' && height > 1e-5;
      if (!bone || (!lift && target.path !== 'rotation')) continue;
      const index = target.node!;
      const sampler = animation.samplers[samplerIndex];
      if (!sampler || ![undefined, 'LINEAR', 'STEP', 'CUBICSPLINE'].includes(sampler.interpolation)) throw invalid();
      let times = readFloats(model, binary, sampler.input, 'SCALAR', 1);
      if (times.some((time, i) => time < 0 || time > MAX_MOTION_SECONDS || (i > 0 && time <= times[i - 1]))) throw invalid();
      const columns = lift ? 3 : 4;
      let values = readFloats(model, binary, sampler.output, lift ? 'VEC3' : 'VEC4', columns);
      if (values.length !== times.length * columns * (sampler.interpolation === 'CUBICSPLINE' ? 3 : 1)) throw invalid();
      if (sampler.interpolation === 'CUBICSPLINE') ({ times, values } = bakeCubic(times, values, columns));
      keys += times.length;
      if (keys > MAX_MOTION_KEYS) throw new Error('这个动作包含过多关键帧。');
      const parentIndex = world.parents.get(index);
      const parent = parentIndex === undefined ? identity : world.read(parentIndex);
      const rest = world.read(index);
      const normalized: number[] = [];
      if (lift) {
        const restY = rest.elements[13];
        for (let offset = 0; offset < values.length; offset += 3) {
          const y = point.fromArray(values, offset).applyMatrix4(parent).y;
          normalized.push(Math.max(-0.06, Math.min(0.18, (y - restY) / height)));
        }
      } else {
        const parentRotation = new Quaternion();
        const restInverse = new Quaternion();
        parent.decompose(point, parentRotation, scratch);
        rest.decompose(point, restInverse, scratch);
        parentRotation.normalize();
        restInverse.normalize().invert();
        for (let offset = 0; offset < values.length; offset += 4) {
          delta.fromArray(values, offset);
          if (delta.lengthSq() < 1e-8) throw invalid();
          delta.premultiply(parentRotation).multiply(restInverse).normalize().toArray(normalized, offset);
        }
      }
      duration = Math.max(duration, times.at(-1)!);
      tracks.push({ bone: lift ? 'lift' : bone, times, values: normalized, step: sampler.interpolation === 'STEP' });
    }
    validateMotionTracks(tracks, duration);
    return { name: names[index], fileName, format, duration, tracks };
  }

  return { names, read };
}
