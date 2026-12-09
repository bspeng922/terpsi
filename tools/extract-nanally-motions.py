"""Extract Nanally's embedded GLB skill animation into Terpsi MotionContent JSON clips.

CALLING SPEC:
    python tools/extract-nanally-motions.py [source_glb] [output_dir]
    Inputs:  source_glb (default D:\\3d\\nanally_coluccisre_-_neverness_to_everness.glb)
             output_dir (default src/assets/motions)
    Outputs: nanally-extra-attack.json (full 7.71s skill combo)
             nanally-spin-strike.json  (compact 3.5s aerial spin highlight)
    Side effects: Writes two validated JSON motion files into output_dir.
"""
from __future__ import annotations

import json
import math
import os
import struct
import sys
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np


# Exact Bip001 bone mapping (screen-left = anatomical right when facing +Z)
BONE_NAME_MAP: Dict[str, str] = {
    'spine': 'Bip001-Spine',
    'chest': 'Bip001-Spine1',
    'upperChest': 'Bip001-Spine2',
    'neck': 'Bip001-Neck',
    'head': 'Bip001-Head',
    'leftShoulder': 'Bip001-R-Clavicle',
    'rightShoulder': 'Bip001-L-Clavicle',
    'leftUpperArm': 'Bip001-R-UpperArm',
    'rightUpperArm': 'Bip001-L-UpperArm',
    'leftLowerArm': 'Bip001-R-Forearm',
    'rightLowerArm': 'Bip001-L-Forearm',
    'leftHand': 'Bip001-R-Hand',
    'rightHand': 'Bip001-L-Hand',
    'leftUpperLeg': 'Bip001-R-Thigh',
    'rightUpperLeg': 'Bip001-L-Thigh',
    'leftLowerLeg': 'Bip001-R-Calf',
    'rightLowerLeg': 'Bip001-L-Calf',
    'leftFoot': 'Bip001-R-Foot',
    'rightFoot': 'Bip001-L-Foot',
    'leftToes': 'Bip001-R-Toe0',
    'rightToes': 'Bip001-L-Toe0',
}

# Rotate heading around +Y so starting stance & finisher pose face the viewer (+Z)
HEADING_OFFSET_DEG = 40.0


def quat_mul(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return np.array([
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    ], dtype=np.float64)


def quat_conj(q: np.ndarray) -> np.ndarray:
    return np.array([-q[0], -q[1], -q[2], q[3]], dtype=np.float64)


def quat_norm(q: np.ndarray) -> np.ndarray:
    n = float(np.linalg.norm(q))
    if n < 1e-10:
        return np.array([0.0, 0.0, 0.0, 1.0], dtype=np.float64)
    return q / n


def quat_to_mat3(q: np.ndarray) -> np.ndarray:
    x, y, z, w = quat_norm(q)
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ], dtype=np.float64)


def mat3_to_quat(m: np.ndarray) -> np.ndarray:
    # Ensure pure rotation via SVD
    u, _, vt = np.linalg.svd(m)
    r = u @ vt
    if np.linalg.det(r) < 0:
        u[:, -1] *= -1
        r = u @ vt
    tr = float(r[0, 0] + r[1, 1] + r[2, 2])
    if tr > 0:
        s = math.sqrt(tr + 1.0) * 2.0
        w = 0.25 * s
        x = (r[2, 1] - r[1, 2]) / s
        y = (r[0, 2] - r[2, 0]) / s
        z = (r[1, 0] - r[0, 1]) / s
    elif r[0, 0] > r[1, 1] and r[0, 0] > r[2, 2]:
        s = math.sqrt(1.0 + r[0, 0] - r[1, 1] - r[2, 2]) * 2.0
        w = (r[2, 1] - r[1, 2]) / s
        x = 0.25 * s
        y = (r[0, 1] + r[1, 0]) / s
        z = (r[0, 2] + r[2, 0]) / s
    elif r[1, 1] > r[2, 2]:
        s = math.sqrt(1.0 + r[1, 1] - r[0, 0] - r[2, 2]) * 2.0
        w = (r[0, 2] - r[2, 0]) / s
        x = (r[0, 1] + r[1, 0]) / s
        y = 0.25 * s
        z = (r[1, 2] + r[2, 1]) / s
    else:
        s = math.sqrt(1.0 + r[2, 2] - r[0, 0] - r[1, 1]) * 2.0
        w = (r[1, 0] - r[0, 1]) / s
        x = (r[0, 2] + r[2, 0]) / s
        y = (r[1, 2] + r[2, 1]) / s
        z = 0.25 * s
    return quat_norm(np.array([x, y, z, w], dtype=np.float64))


def quat_slerp(a: np.ndarray, b: np.ndarray, t: float) -> np.ndarray:
    dot = float(np.dot(a, b))
    if dot < 0.0:
        b = -b
        dot = -dot
    if dot > 0.9995:
        return quat_norm(a + (b - a) * t)
    theta = math.acos(max(-1.0, min(1.0, dot)))
    s = math.sin(theta)
    return quat_norm((math.sin((1.0 - t) * theta) / s) * a + (math.sin(t * theta) / s) * b)


def quat_angle(a: np.ndarray, b: np.ndarray) -> float:
    dot = abs(float(np.dot(a, b)))
    return 2.0 * math.acos(max(-1.0, min(1.0, dot)))


def sample_quat_track(times: np.ndarray, quats: np.ndarray, t: float) -> np.ndarray:
    if t <= times[0]:
        return quat_norm(quats[0])
    if t >= times[-1]:
        return quat_norm(quats[-1])
    idx = int(np.searchsorted(times, t, side='right')) - 1
    idx = max(0, min(idx, len(times) - 2))
    span = float(times[idx + 1] - times[idx])
    alpha = (t - float(times[idx])) / span if span > 1e-9 else 0.0
    return quat_slerp(quat_norm(quats[idx]), quat_norm(quats[idx + 1]), alpha)


def sample_vec_track(times: np.ndarray, vecs: np.ndarray, t: float) -> np.ndarray:
    if t <= times[0]:
        return vecs[0].copy()
    if t >= times[-1]:
        return vecs[-1].copy()
    idx = int(np.searchsorted(times, t, side='right')) - 1
    idx = max(0, min(idx, len(times) - 2))
    span = float(times[idx + 1] - times[idx])
    alpha = (t - float(times[idx])) / span if span > 1e-9 else 0.0
    return vecs[idx] * (1.0 - alpha) + vecs[idx + 1] * alpha


def ensure_continuity(quats: List[np.ndarray]) -> List[np.ndarray]:
    if not quats:
        return quats
    out = [quat_norm(quats[0])]
    for q in quats[1:]:
        qn = quat_norm(q)
        if float(np.dot(out[-1], qn)) < 0.0:
            qn = -qn
        out.append(qn)
    return out


def simplify_quat_track(times: List[float], quats: List[np.ndarray], max_angle: float = 0.015) -> Tuple[List[float], List[float]]:
    quats = ensure_continuity(quats)
    n = len(times)
    if n <= 2:
        return list(times), [float(c) for q in quats for c in q]
    keep = [False] * n
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        start, end = stack.pop()
        if end - start <= 1:
            continue
        t0, span = times[start], times[end] - times[start]
        qa, qb = quats[start], quats[end]
        worst_i, worst_err = -1, max_angle
        for i in range(start + 1, end):
            alpha = (times[i] - t0) / span if span > 1e-8 else 0.0
            interp = quat_slerp(qa, qb, alpha)
            err = quat_angle(interp, quats[i])
            if err > worst_err:
                worst_err = err
                worst_i = i
        if worst_i != -1:
            keep[worst_i] = True
            stack.append((start, worst_i))
            stack.append((worst_i, end))
    out_t, out_v = [], []
    for i in range(n):
        if keep[i]:
            out_t.append(round(times[i], 4))
            q = quat_norm(quats[i])
            out_v.extend(round(float(c), 5) for c in q)
    return out_t, out_v


def simplify_vec_track(times: List[float], vecs: List[np.ndarray], tol: float = 0.003) -> Tuple[List[float], List[float]]:
    n = len(times)
    if n <= 2:
        return [round(t, 4) for t in times], [round(float(c), 5) for v in vecs for c in v]
    keep = [False] * n
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    tol_sq = tol * tol
    while stack:
        start, end = stack.pop()
        if end - start <= 1:
            continue
        t0, span = times[start], times[end] - times[start]
        va, vb = vecs[start], vecs[end]
        worst_i, worst_err = -1, tol_sq
        for i in range(start + 1, end):
            alpha = (times[i] - t0) / span if span > 1e-8 else 0.0
            exp = va + (vb - va) * alpha
            err_sq = float(np.sum((vecs[i] - exp) ** 2))
            if err_sq > worst_err:
                worst_err = err_sq
                worst_i = i
        if worst_i != -1:
            keep[worst_i] = True
            stack.append((start, worst_i))
            stack.append((worst_i, end))
    out_t, out_v = [], []
    for i in range(n):
        if keep[i]:
            out_t.append(round(times[i], 4))
            out_v.extend(round(float(c), 5) for c in vecs[i])
    return out_t, out_v


def load_glb(path: Path):
    data = path.read_bytes()
    jlen = struct.unpack_from('<I', data, 12)[0]
    g = json.loads(data[20:20 + jlen].decode('utf-8'))
    bstart = 28 + jlen
    return g, data, bstart


def read_accessor(g, data: bytes, bstart: int, idx: int) -> np.ndarray:
    acc = g['accessors'][idx]
    bv = g['bufferViews'][acc['bufferView']]
    off = bstart + bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    cols = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[acc['type']]
    arr = np.frombuffer(data, dtype='<f4', count=acc['count'] * cols, offset=off)
    return arr.reshape(acc['count'], cols).astype(np.float64)


def node_local_mat(node: dict) -> np.ndarray:
    if 'matrix' in node:
        return np.array(node['matrix'], dtype=np.float64).reshape(4, 4).T
    m = np.eye(4, dtype=np.float64)
    if 'scale' in node:
        m[:3, :3] = np.diag(node['scale'])
    if 'rotation' in node:
        r = np.eye(4, dtype=np.float64)
        r[:3, :3] = quat_to_mat3(np.array(node['rotation'], dtype=np.float64))
        m = r @ m
    if 'translation' in node:
        m[:3, 3] = node['translation']
    return m


def extract_clips(source_glb: Path, output_dir: Path) -> None:
    g, data, bstart = load_glb(source_glb)
    nodes = g['nodes']
    parents: Dict[int, int] = {}
    for i, node in enumerate(nodes):
        for child in node.get('children', []):
            parents[child] = i

    def base_name(idx: int) -> str:
        raw = nodes[idx].get('name', '')
        return raw.rsplit('_', 1)[0] if '_' in raw and raw.rsplit('_', 1)[1].isdigit() else raw

    name_to_node: Dict[str, int] = {}
    for i in range(len(nodes)):
        bn = base_name(i)
        if bn not in name_to_node:
            name_to_node[bn] = i

    # Build true bind-pose world rotations from skin inverseBindMatrices
    skin = g['skins'][0]
    ibms = read_accessor(g, data, bstart, skin['inverseBindMatrices']).reshape(-1, 4, 4)
    bind_world_rot: Dict[int, np.ndarray] = {}
    bind_world_pos: Dict[int, np.ndarray] = {}
    for ji, ni in enumerate(skin['joints']):
        ibm = ibms[ji].T
        if abs(abs(float(np.linalg.det(ibm[:3, :3]))) - 1.0) < 0.05:
            bm = np.linalg.inv(ibm)
            bind_world_rot[ni] = mat3_to_quat(bm[:3, :3])
            bind_world_pos[ni] = bm[:3, 3]

    # Resolve parent bones whose IBM is 100*I via their zero-offset skinned child
    for parent_base, child_base in [
        ('Bip001', 'Bip001-Pelvis'),
        ('Bip001-L-UpperArm', 'Bone-L-UpperArm-Twist'),
        ('Bip001-R-UpperArm', 'Bone-R-UpperArm-Twist'),
    ]:
        p_idx = name_to_node[parent_base]
        c_idx = name_to_node[child_base]
        bind_world_rot[p_idx] = bind_world_rot[c_idx].copy()
        bind_world_pos[p_idx] = bind_world_pos[c_idx].copy()

    # Compute root_04 world rotation (from scene hierarchy above skeleton)
    def scene_world_rot(idx: int) -> np.ndarray:
        chain = []
        cur = idx
        while cur is not None:
            chain.append(cur)
            cur = parents.get(cur)
        r = np.eye(3, dtype=np.float64)
        for ni in reversed(chain):
            m = node_local_mat(nodes[ni])
            u, _, vt = np.linalg.svd(m[:3, :3])
            rot = u @ vt
            if np.linalg.det(rot) < 0:
                u[:, -1] *= -1
                rot = u @ vt
            r = r @ rot
        return mat3_to_quat(r)

    root04_idx = name_to_node['root']
    bip001_idx = name_to_node['Bip001']
    pelvis_idx = name_to_node['Bip001-Pelvis']
    root04_world_q = scene_world_rot(root04_idx)
    root04_world_m = quat_to_mat3(root04_world_q)

    # Character total height (bind mesh Y span ~ 1.54m)
    y_min, y_max = 1e9, -1e9
    for mesh in g['meshes']:
        acc = g['accessors'][mesh['primitives'][0]['attributes']['POSITION']]
        if 'min' in acc and 'max' in acc:
            y_min = min(y_min, acc['min'][1])
            y_max = max(y_max, acc['max'][1])
    char_height = max(1.0, y_max - y_min)

    anim = g['animations'][0]
    by_node: Dict[int, Dict[str, Tuple[np.ndarray, np.ndarray]]] = {}
    duration = 0.0
    for ch in anim['channels']:
        ni = ch['target'].get('node')
        path = ch['target']['path']
        if ni is None or path not in ('rotation', 'translation'):
            continue
        sampler = anim['samplers'][ch['sampler']]
        ts = read_accessor(g, data, bstart, sampler['input']).flatten()
        vs = read_accessor(g, data, bstart, sampler['output'])
        duration = max(duration, float(ts[-1]))
        by_node.setdefault(ni, {})[path] = (ts, vs)

    heading_rad = math.radians(HEADING_OFFSET_DEG)
    q_heading = np.array([0.0, math.sin(heading_rad / 2.0), 0.0, math.cos(heading_rad / 2.0)], dtype=np.float64)
    m_heading = quat_to_mat3(q_heading)

    # Dense uniform sample timeline at 48 Hz matching source clip
    def build_clip(t_start: float, t_end: float, blend_back_sec: float = 0.0) -> dict:
        step = 1.0 / 48.0
        sample_times: List[float] = []
        t = t_start
        while t < t_end - 1e-5:
            sample_times.append(t)
            t += step
        sample_times.append(t_end)
        rel_times = [st - t_start for st in sample_times]

        extra_times: List[float] = []
        if blend_back_sec > 0:
            n_extra = max(6, int(round(blend_back_sec * 30)))
            for k in range(1, n_extra + 1):
                extra_times.append((t_end - t_start) + blend_back_sec * k / n_extra)
        all_rel_times = rel_times + extra_times
        total_dur = round(all_rel_times[-1], 4)

        tracks = []

        # 1. Hips (combined Bip001 * Bip001-Pelvis, heading-aligned to face +Z)
        bip_rot_t, bip_rot_v = by_node[bip001_idx]['rotation']
        pel_rot_t, pel_rot_v = by_node[pelvis_idx]['rotation']
        pel_bind_inv = quat_conj(bind_world_rot[pelvis_idx])
        hips_quats: List[np.ndarray] = []
        for st in sample_times:
            q_bip = sample_quat_track(bip_rot_t, bip_rot_v, st)
            q_pel = sample_quat_track(pel_rot_t, pel_rot_v, st)
            w_anim = quat_mul(root04_world_q, quat_mul(q_bip, q_pel))
            delta = quat_norm(quat_mul(q_heading, quat_mul(w_anim, pel_bind_inv)))
            hips_quats.append(delta)
        if extra_times:
            end_q = hips_quats[-1]
            ident_q = np.array([0.0, 0.0, 0.0, 1.0], dtype=np.float64)
            for k in range(1, len(extra_times) + 1):
                u = k / len(extra_times)
                s = u * u * (3.0 - 2.0 * u)
                hips_quats.append(quat_slerp(end_q, ident_q, s))
        ht, hv = simplify_quat_track(all_rel_times, hips_quats, max_angle=0.005)
        tracks.append({'bone': 'hips', 'times': ht, 'values': hv, 'step': False})

        # 2. Root 3D displacement (Bip001 translation relative to bind Pelvis, normalized by height)
        bip_pos_t, bip_pos_v = by_node[bip001_idx]['translation']
        rest_pel_pos = bind_world_pos[pelvis_idx]
        root_vecs: List[np.ndarray] = []
        for st in sample_times:
            wp = root04_world_m @ sample_vec_track(bip_pos_t, bip_pos_v, st)
            dp = m_heading @ (wp - rest_pel_pos) / char_height
            # Keep vertical crouch/leap crisp and lateral sway bounded for desktop stage
            clamped = np.array([
                max(-0.30, min(0.30, float(dp[0]))),
                max(-0.22, min(0.24, float(dp[1]))),
                max(-0.25, min(0.25, float(dp[2]))),
            ], dtype=np.float64)
            root_vecs.append(clamped)
        if extra_times:
            end_v = root_vecs[-1]
            for k in range(1, len(extra_times) + 1):
                u = k / len(extra_times)
                s = u * u * (3.0 - 2.0 * u)
                root_vecs.append(end_v * (1.0 - s))
        rt, rv = simplify_vec_track(all_rel_times, root_vecs, tol=0.0015)
        tracks.append({'bone': 'rootPos', 'times': rt, 'values': rv, 'step': False})

        # 3. Remaining 21 humanoid bones relative to true bind pose
        for bone_key, gltf_base in BONE_NAME_MAP.items():
            ni = name_to_node.get(gltf_base)
            if ni is None or ni not in by_node or 'rotation' not in by_node[ni]:
                continue
            parent_idx = parents[ni]
            parent_bind_q = bind_world_rot[parent_idx]
            node_bind_inv = quat_conj(bind_world_rot[ni])
            ts, vs = by_node[ni]['rotation']
            quats: List[np.ndarray] = []
            for st in sample_times:
                q_local = sample_quat_track(ts, vs, st)
                delta = quat_norm(quat_mul(parent_bind_q, quat_mul(q_local, node_bind_inv)))
                quats.append(delta)
            if extra_times:
                end_q = quats[-1]
                ident_q = np.array([0.0, 0.0, 0.0, 1.0], dtype=np.float64)
                for k in range(1, len(extra_times) + 1):
                    u = k / len(extra_times)
                    s = u * u * (3.0 - 2.0 * u)
                    quats.append(quat_slerp(end_q, ident_q, s))
            bt, bv = simplify_quat_track(all_rel_times, quats, max_angle=0.005)
            tracks.append({'bone': bone_key, 'times': bt, 'values': bv, 'step': False})

        return {'duration': total_dur, 'tracks': tracks}

    output_dir.mkdir(parents=True, exist_ok=True)
    full_clip = build_clip(0.0, duration, blend_back_sec=0.0)
    spin_clip = build_clip(0.15, 3.25, blend_back_sec=0.45)

    for filename, clip in [
        ('nanally-extra-attack.json', full_clip),
        ('nanally-spin-strike.json', spin_clip),
    ]:
        out_path = output_dir / filename
        payload = json.dumps(clip, separators=(',', ':'))
        out_path.write_text(payload, encoding='utf-8')
        keys = sum(len(tr['times']) for tr in clip['tracks'])
        print(f'Wrote {out_path} ({len(payload)/1024:.1f} KB, {clip["duration"]}s, {len(clip["tracks"])} tracks, {keys} keys)')


if __name__ == '__main__':
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(r'D:\3d\nanally_coluccisre_-_neverness_to_everness.glb')
    dst = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(r'D:\code\2026\terpsi\src\assets\motions')
    extract_clips(src, dst)
