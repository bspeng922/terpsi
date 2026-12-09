"""Extract Lacrimosa and Shibahu original GLB showcase animations into Terpsi MotionContent JSON.

CALLING SPEC:
    python tools/extract-showcase-motions.py [output_dir]
    Inputs:  D:\\3d\\lacrimosa_animated_-_neverness_to_everness.glb (13.23s stand showcase)
             D:\\3d\\shibahu.glb (11.33s Take 001 dance showcase)
    Outputs: lacrimosa-stand-show.json
             shibahu-dance-show.json
    Side effects: Writes two validated SLERP-compressed JSON motion files into output_dir.
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np

# Reuse deterministic quaternion/simplification primitives from extract-nanally-motions.py
sys.path.insert(0, str(Path(__file__).parent))
import importlib.util

_spec = importlib.util.spec_from_file_location('extract_nanally', Path(__file__).parent / 'extract-nanally-motions.py')
_mod = importlib.util.module_from_spec(_spec)  # type: ignore[arg-type]
_spec.loader.exec_module(_mod)  # type: ignore[union-attr]

BIP001_MAP: Dict[str, str] = _mod.BONE_NAME_MAP

SHIBAHU_MAP: Dict[str, str] = {
    'spine': 'Shibahu_Spine',
    'chest': 'Shibahu_Spine1',
    'upperChest': 'Shibahu_Spine2',
    'neck': 'Shibahu_Neck',
    'head': 'Shibahu_Head',
    'leftShoulder': 'Shibahu_RightShoulder',
    'rightShoulder': 'Shibahu_LeftShoulder',
    'leftUpperArm': 'Shibahu_RightArm',
    'rightUpperArm': 'Shibahu_LeftArm',
    'leftLowerArm': 'Shibahu_RightForeArm',
    'rightLowerArm': 'Shibahu_LeftForeArm',
    'leftHand': 'Shibahu_RightHand',
    'rightHand': 'Shibahu_LeftHand',
    'leftUpperLeg': 'Shibahu_RightUpLeg',
    'rightUpperLeg': 'Shibahu_LeftUpLeg',
    'leftLowerLeg': 'Shibahu_RightLeg',
    'rightLowerLeg': 'Shibahu_LeftLeg',
    'leftFoot': 'Shibahu_RightFoot',
    'rightFoot': 'Shibahu_LeftFoot',
    'leftToes': 'Shibahu_RightToeBase',
    'rightToes': 'Shibahu_LeftToeBase',
}


def _base_name(raw: str) -> str:
    return raw.rsplit('_', 1)[0] if '_' in raw and raw.rsplit('_', 1)[1].isdigit() else raw


def _scene_world_rot(nodes: list, parents: Dict[int, int], idx: int) -> np.ndarray:
    chain = []
    cur = idx
    while cur is not None:
        chain.append(cur)
        cur = parents.get(cur)
    r = np.eye(3, dtype=np.float64)
    for ni in reversed(chain):
        m = _mod.node_local_mat(nodes[ni])
        u, _, vt = np.linalg.svd(m[:3, :3])
        rot = u @ vt
        if np.linalg.det(rot) < 0:
            u[:, -1] *= -1
            rot = u @ vt
        r = r @ rot
    return _mod.mat3_to_quat(r)


def _read_anim_channels(g: dict, data: bytes, bstart: int) -> Tuple[Dict[int, Dict[str, Tuple[np.ndarray, np.ndarray]]], float]:
    anim = g['animations'][0]
    by_node: Dict[int, Dict[str, Tuple[np.ndarray, np.ndarray]]] = {}
    duration = 0.0
    for ch in anim['channels']:
        ni = ch['target'].get('node')
        path = ch['target']['path']
        if ni is None or path not in ('rotation', 'translation'):
            continue
        sampler = anim['samplers'][ch['sampler']]
        ts = _mod.read_accessor(g, data, bstart, sampler['input']).flatten()
        vs = _mod.read_accessor(g, data, bstart, sampler['output'])
        duration = max(duration, float(ts[-1]))
        by_node.setdefault(ni, {})[path] = (ts, vs)
    return by_node, duration


def _build_bind_maps(g: dict, data: bytes, bstart: int) -> Tuple[Dict[int, np.ndarray], Dict[int, np.ndarray]]:
    skin = g['skins'][0]
    ibms = _mod.read_accessor(g, data, bstart, skin['inverseBindMatrices']).reshape(-1, 4, 4)
    bind_rot: Dict[int, np.ndarray] = {}
    bind_pos: Dict[int, np.ndarray] = {}
    for ji, ni in enumerate(skin['joints']):
        ibm = ibms[ji].T
        if abs(abs(float(np.linalg.det(ibm[:3, :3]))) - 1.0) < 0.05:
            bm = np.linalg.inv(ibm)
            bind_rot[ni] = _mod.mat3_to_quat(bm[:3, :3])
            bind_pos[ni] = bm[:3, 3]
    return bind_rot, bind_pos


def extract_lacrimosa(src: Path, dst: Path) -> None:
    g, data, bstart = _mod.load_glb(src)
    nodes = g['nodes']
    parents = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}
    name_to_node: Dict[str, int] = {}
    for i, n in enumerate(nodes):
        name_to_node.setdefault(_base_name(n.get('name', '')), i)

    bind_rot, bind_pos = _build_bind_maps(g, data, bstart)
    for p_base, c_base in [
        ('Bip001', 'Bip001-Pelvis'),
        ('Bip001-L-UpperArm', 'Bone-L-UpperArm-Twist'),
        ('Bip001-R-UpperArm', 'Bone-R-UpperArm-Twist'),
    ]:
        pi, ci = name_to_node.get(p_base), name_to_node.get(c_base)
        if pi is not None and pi not in bind_rot and ci is not None and ci in bind_rot:
            bind_rot[pi] = bind_rot[ci].copy()
            bind_pos[pi] = bind_pos[ci].copy()

    root04_idx = name_to_node['root']
    bip001_idx = name_to_node['Bip001']
    pelvis_idx = name_to_node['Bip001-Pelvis']
    root04_q = _scene_world_rot(nodes, parents, root04_idx)
    root04_m = _mod.quat_to_mat3(root04_q)

    y_min, y_max = 1e9, -1e9
    for mesh in g['meshes']:
        acc = g['accessors'][mesh['primitives'][0]['attributes']['POSITION']]
        if 'min' in acc and 'max' in acc:
            y_min = min(y_min, acc['min'][1])
            y_max = max(y_max, acc['max'][1])
    char_height = max(1.0, y_max - y_min)

    by_node, duration = _read_anim_channels(g, data, bstart)
    # Combined Bip001 * Pelvis already faces straight +Z throughout her 13.23s showcase
    heading_rad = math.radians(3.5)
    q_heading = np.array([0.0, math.sin(heading_rad / 2.0), 0.0, math.cos(heading_rad / 2.0)], dtype=np.float64)
    m_heading = _mod.quat_to_mat3(q_heading)

    step = 1.0 / 30.0
    sample_times: List[float] = []
    t = 0.0
    while t < duration - 1e-5:
        sample_times.append(t)
        t += step
    sample_times.append(duration)
    total_dur = round(sample_times[-1], 4)

    tracks = []
    bip_rt, bip_rv = by_node[bip001_idx]['rotation']
    pel_rt, pel_rv = by_node[pelvis_idx]['rotation']
    pel_bind_inv = _mod.quat_conj(bind_rot[pelvis_idx])
    hips_quats = []
    for st in sample_times:
        q_bip = _mod.sample_quat_track(bip_rt, bip_rv, st)
        q_pel = _mod.sample_quat_track(pel_rt, pel_rv, st)
        w_anim = _mod.quat_mul(root04_q, _mod.quat_mul(q_bip, q_pel))
        hips_quats.append(_mod.quat_norm(_mod.quat_mul(q_heading, _mod.quat_mul(w_anim, pel_bind_inv))))
    ht, hv = _mod.simplify_quat_track(sample_times, hips_quats, max_angle=0.005)
    tracks.append({'bone': 'hips', 'times': ht, 'values': hv, 'step': False})

    bip_pt, bip_pv = by_node[bip001_idx]['translation']
    rest_pel = bind_pos[pelvis_idx]
    root_vecs = []
    for st in sample_times:
        wp = root04_m @ _mod.sample_vec_track(bip_pt, bip_pv, st)
        dp = m_heading @ (wp - rest_pel) / char_height
        root_vecs.append(np.array([
            max(-0.25, min(0.25, float(dp[0]))),
            max(-0.18, min(0.18, float(dp[1]))),
            max(-0.20, min(0.20, float(dp[2]))),
        ], dtype=np.float64))
    rt, rv = _mod.simplify_vec_track(sample_times, root_vecs, tol=0.0015)
    tracks.append({'bone': 'rootPos', 'times': rt, 'values': rv, 'step': False})

    for bone_key, gltf_base in BIP001_MAP.items():
        ni = name_to_node.get(gltf_base)
        if ni is None or ni not in by_node or 'rotation' not in by_node[ni]:
            continue
        p_idx = parents[ni]
        p_bind_q = bind_rot[p_idx]
        n_bind_inv = _mod.quat_conj(bind_rot[ni])
        ts, vs = by_node[ni]['rotation']
        quats = [
            _mod.quat_norm(_mod.quat_mul(p_bind_q, _mod.quat_mul(_mod.sample_quat_track(ts, vs, st), n_bind_inv)))
            for st in sample_times
        ]
        bt, bv = _mod.simplify_quat_track(sample_times, quats, max_angle=0.005)
        tracks.append({'bone': bone_key, 'times': bt, 'values': bv, 'step': False})

    clip = {'duration': total_dur, 'tracks': tracks}
    payload = json.dumps(clip, separators=(',', ':'))
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text(payload, encoding='utf-8')
    keys = sum(len(tr['times']) for tr in tracks)
    print(f'Wrote {dst} ({len(payload)/1024:.1f} KB, {total_dur}s, {len(tracks)} tracks, {keys} keys)')


def extract_shibahu(src: Path, dst: Path) -> None:
    g, data, bstart = _mod.load_glb(src)
    nodes = g['nodes']
    parents = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}
    name_to_node: Dict[str, int] = {}
    for i, n in enumerate(nodes):
        name_to_node.setdefault(_base_name(n.get('name', '')), i)

    bind_rot, bind_pos = _build_bind_maps(g, data, bstart)
    hips_idx = name_to_node['Shibahu_Hips']
    hips_parent_q = _scene_world_rot(nodes, parents, parents[hips_idx])
    hips_parent_m = _mod.quat_to_mat3(hips_parent_q)

    # Measure character height in the same coordinate units (cm) as bind_pos
    head_y = float(bind_pos[name_to_node['Shibahu_Head']][1])
    foot_y = float(bind_pos[name_to_node['Shibahu_LeftFoot']][1])
    char_height = max(1.0, (head_y - foot_y) * 1.18)

    by_node, duration = _read_anim_channels(g, data, bstart)
    hips_rt, hips_rv = by_node[hips_idx]['rotation']
    hips_pt, hips_pv = by_node[hips_idx]['translation']
    t_start = max(float(hips_rt[0]), 0.65)
    t_end = min(duration, 10.75)
    blend_back = 0.55

    step = 1.0 / 30.0
    sample_times: List[float] = []
    t = t_start
    while t < t_end - 1e-5:
        sample_times.append(t)
        t += step
    sample_times.append(t_end)
    rel_times = [st - t_start for st in sample_times]

    n_extra = max(8, int(round(blend_back * 30)))
    extra_times = [(t_end - t_start) + blend_back * k / n_extra for k in range(1, n_extra + 1)]
    all_times = rel_times + extra_times
    total_dur = round(all_times[-1], 4)

    tracks = []
    hips_bind_inv = _mod.quat_conj(bind_rot[hips_idx])
    ident_q = np.array([0.0, 0.0, 0.0, 1.0], dtype=np.float64)
    heading_rad = math.radians(-15.0)
    q_heading = np.array([0.0, math.sin(heading_rad / 2.0), 0.0, math.cos(heading_rad / 2.0)], dtype=np.float64)
    m_heading = _mod.quat_to_mat3(q_heading)

    hips_quats = []
    for st in sample_times:
        q_local = _mod.sample_quat_track(hips_rt, hips_rv, st)
        w_anim = _mod.quat_mul(hips_parent_q, q_local)
        hips_quats.append(_mod.quat_norm(_mod.quat_mul(q_heading, _mod.quat_mul(w_anim, hips_bind_inv))))
    end_hq = hips_quats[-1]
    for k in range(1, n_extra + 1):
        u = k / n_extra
        hips_quats.append(_mod.quat_slerp(end_hq, ident_q, u * u * (3.0 - 2.0 * u)))
    ht, hv = _mod.simplify_quat_track(all_times, hips_quats, max_angle=0.005)
    tracks.append({'bone': 'hips', 'times': ht, 'values': hv, 'step': False})

    rest_hips = bind_pos[hips_idx]
    root_vecs = []
    for st in sample_times:
        wp = hips_parent_m @ _mod.sample_vec_track(hips_pt, hips_pv, st)
        dp = m_heading @ (wp - rest_hips) / char_height
        root_vecs.append(np.array([
            max(-0.28, min(0.28, float(dp[0]))),
            max(-0.20, min(0.20, float(dp[1]))),
            max(-0.22, min(0.22, float(dp[2]))),
        ], dtype=np.float64))
    end_rv = root_vecs[-1]
    for k in range(1, n_extra + 1):
        u = k / n_extra
        root_vecs.append(end_rv * (1.0 - u * u * (3.0 - 2.0 * u)))
    rt, rv = _mod.simplify_vec_track(all_times, root_vecs, tol=0.0015)
    tracks.append({'bone': 'rootPos', 'times': rt, 'values': rv, 'step': False})

    for bone_key, gltf_base in SHIBAHU_MAP.items():
        ni = name_to_node.get(gltf_base)
        if ni is None or ni not in by_node or 'rotation' not in by_node[ni]:
            continue
        p_idx = parents[ni]
        p_bind_q = bind_rot[p_idx]
        n_bind_inv = _mod.quat_conj(bind_rot[ni])
        ts, vs = by_node[ni]['rotation']
        quats = [
            _mod.quat_norm(_mod.quat_mul(p_bind_q, _mod.quat_mul(_mod.sample_quat_track(ts, vs, st), n_bind_inv)))
            for st in sample_times
        ]
        end_q = quats[-1]
        for k in range(1, n_extra + 1):
            u = k / n_extra
            quats.append(_mod.quat_slerp(end_q, ident_q, u * u * (3.0 - 2.0 * u)))
        bt, bv = _mod.simplify_quat_track(all_times, quats, max_angle=0.005)
        tracks.append({'bone': bone_key, 'times': bt, 'values': bv, 'step': False})

    clip = {'duration': total_dur, 'tracks': tracks}
    payload = json.dumps(clip, separators=(',', ':'))
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text(payload, encoding='utf-8')
    keys = sum(len(tr['times']) for tr in tracks)
    print(f'Wrote {dst} ({len(payload)/1024:.1f} KB, {total_dur}s, {len(tracks)} tracks, {keys} keys)')


if __name__ == '__main__':
    out_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(r'D:\code\2026\terpsi\src\assets\motions')
    extract_lacrimosa(
        Path(r'D:\3d\lacrimosa_animated_-_neverness_to_everness.glb'),
        out_dir / 'lacrimosa-stand-show.json',
    )
    extract_shibahu(
        Path(r'D:\3d\shibahu.glb'),
        out_dir / 'shibahu-dance-show.json',
    )
