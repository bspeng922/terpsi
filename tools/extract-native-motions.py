"""Export full-skeleton native binary (.tmot) showcase motion clips from original GLBs.

Preserves EVERY animated bone from the source GLB (body, 30 fingers, corrective Twist/Elbow
bones, facial expression bones, hand-keyed hair/cloth/skirt/jacket bones) in a compact
quantized binary format (~250-450 KB per clip) with viewer-facing (+Z) heading alignment.

CALLING SPEC:
    python tools/extract-native-motions.py [output_dir]
    Inputs:  Original GLBs in D:\\3d\\ + bundled GLBs in src/assets/avatars/ (for bind rest reference)
    Outputs: nanally-extra-attack.tmot
             nanally-spin-strike.tmot
             lacrimosa-stand-show.tmot
             shibahu-dance-show.tmot
    Side effects: Writes four binary .tmot files into output_dir.
"""
from __future__ import annotations

import importlib.util
import math
import struct
import sys
from pathlib import Path
from typing import Dict, List, Optional, Set, Tuple

import numpy as np

_spec = importlib.util.spec_from_file_location('extract_nanally', Path(__file__).parent / 'extract-nanally-motions.py')
_mod = importlib.util.module_from_spec(_spec)  # type: ignore[arg-type]
_spec.loader.exec_module(_mod)  # type: ignore[union-attr]


def _scene_world_rot(nodes: list, parents: Dict[int, int], idx: int) -> np.ndarray:
    chain = []
    cur: Optional[int] = idx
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


def _node_rest_trs(node: dict) -> Tuple[np.ndarray, np.ndarray]:
    t = np.array(node.get('translation', [0.0, 0.0, 0.0]), dtype=np.float64)
    r = _mod.quat_norm(np.array(node.get('rotation', [0.0, 0.0, 0.0, 1.0]), dtype=np.float64))
    return t, r


def _simplify_quat_indices(times: List[float], quats: List[np.ndarray], max_angle: float) -> Tuple[List[float], List[np.ndarray]]:
    quats = _mod.ensure_continuity(quats)
    n = len(times)
    if n <= 2:
        return list(times), list(quats)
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
            interp = _mod.quat_slerp(qa, qb, alpha)
            err = _mod.quat_angle(interp, quats[i])
            if err > worst_err:
                worst_err = err
                worst_i = i
        if worst_i != -1:
            keep[worst_i] = True
            stack.append((start, worst_i))
            stack.append((worst_i, end))
    return [times[i] for i in range(n) if keep[i]], [quats[i] for i in range(n) if keep[i]]


def _simplify_vec_indices(times: List[float], vecs: List[np.ndarray], tol: float) -> Tuple[List[float], List[np.ndarray]]:
    n = len(times)
    if n <= 2:
        return list(times), list(vecs)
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
    return [times[i] for i in range(n) if keep[i]], [vecs[i] for i in range(n) if keep[i]]


def _write_tmot(dst: Path, duration: float, tracks: List[Tuple[str, int, List[float], List[np.ndarray]]]) -> None:
    out = bytearray()
    out.extend(b'TMOT')
    out.extend(struct.pack('<HHfI', 1, len(tracks), float(duration), 0))
    inv_dur = 65535.0 / max(duration, 1e-6)
    total_keys = 0
    for name, path_id, ts, vs in tracks:
        name_bytes = name.encode('utf-8')
        if len(name_bytes) > 255 or len(ts) > 65535:
            raise ValueError(f'Track {name} exceeds binary limits')
        out.extend(struct.pack('<B', len(name_bytes)))
        out.extend(name_bytes)
        out.extend(struct.pack('<BH', path_id, len(ts)))
        total_keys += len(ts)
        for t in ts:
            qt = max(0, min(65535, int(round(t * inv_dur))))
            out.extend(struct.pack('<H', qt))
        if path_id == 0:
            for q in vs:
                qn = _mod.quat_norm(q)
                vals = [max(-32767, min(32767, int(round(float(c) * 32767.0)))) for c in qn]
                out.extend(struct.pack('<4h', *vals))
        else:
            for v in vs:
                out.extend(struct.pack('<3f', float(v[0]), float(v[1]), float(v[2])))
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_bytes(bytes(out))
    rot_n = sum(1 for _, p, _, _ in tracks if p == 0)
    trn_n = sum(1 for _, p, _, _ in tracks if p == 1)
    print(f'Wrote {dst} ({len(out)/1024:.1f} KB | {duration:.3f}s | rot={rot_n}, trans={trn_n}, keys={total_keys})')


def export_native_clip(
    source_glb: Path,
    bundled_glb: Path,
    output_tmot: Path,
    root_motion_node: str,
    heading_deg: float,
    skip_trans_nodes: Set[str],
    t_start: float = 0.0,
    t_end: Optional[float] = None,
    blend_back_sec: float = 0.0,
    sample_hz: float = 48.0,
    max_angle_rad: float = 0.0035,
    trans_tol: float = 0.0005,
) -> None:
    g, data, bs = _mod.load_glb(source_glb)
    bg, _, _ = _mod.load_glb(bundled_glb)

    nodes = g['nodes']
    parents = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}
    bundled_rest: Dict[str, Tuple[np.ndarray, np.ndarray]] = {}
    for bn in bg['nodes']:
        nm = bn.get('name', '')
        if nm and nm not in bundled_rest:
            bundled_rest[nm] = _node_rest_trs(bn)

    skin_joints = set(g['skins'][0]['joints'])
    anim = g['animations'][0]
    by_node: Dict[int, Dict[str, Tuple[np.ndarray, np.ndarray]]] = {}
    full_dur = 0.0
    for ch in anim['channels']:
        ni = ch['target'].get('node')
        path = ch['target']['path']
        if ni is None or ni not in skin_joints or path not in ('rotation', 'translation'):
            continue
        sampler = anim['samplers'][ch['sampler']]
        ts = _mod.read_accessor(g, data, bs, sampler['input']).flatten()
        vs = _mod.read_accessor(g, data, bs, sampler['output'])
        full_dur = max(full_dur, float(ts[-1]))
        by_node.setdefault(ni, {})[path] = (ts, vs)

    end_time = full_dur if t_end is None else min(full_dur, t_end)
    step = 1.0 / sample_hz
    sample_times: List[float] = []
    t = t_start
    while t < end_time - 1e-5:
        sample_times.append(t)
        t += step
    sample_times.append(end_time)
    rel_times = [st - t_start for st in sample_times]

    extra_times: List[float] = []
    if blend_back_sec > 0:
        n_extra = max(8, int(round(blend_back_sec * 30)))
        extra_times = [(end_time - t_start) + blend_back_sec * k / n_extra for k in range(1, n_extra + 1)]
    all_times = rel_times + extra_times
    total_dur = all_times[-1]

    # Map root_motion_node from original GLB's parent frame into bundled GLB's parent frame
    # with viewer-facing (+Z) heading rotation in world space.
    heading_rad = math.radians(heading_deg)
    q_heading_world = np.array([0.0, math.sin(heading_rad / 2.0), 0.0, math.cos(heading_rad / 2.0)], dtype=np.float64)
    m_heading_world = _mod.quat_to_mat3(q_heading_world)

    root_idx = next(i for i, n in enumerate(nodes) if n.get('name') == root_motion_node)
    orig_parent_q = _scene_world_rot(nodes, parents, parents[root_idx])
    orig_parent_m = _mod.quat_to_mat3(orig_parent_q)

    bnodes = bg['nodes']
    bparents = {c: i for i, n in enumerate(bnodes) for c in n.get('children', [])}
    broot_idx = next(i for i, n in enumerate(bnodes) if n.get('name') == root_motion_node)
    bundled_parent_q = _scene_world_rot(bnodes, bparents, bparents[broot_idx])
    bundled_parent_m = _mod.quat_to_mat3(bundled_parent_q)

    # q_bundled = inv(bundled_parent_q) * q_heading_world * orig_parent_q * q_orig
    q_root_xform = _mod.quat_norm(
        _mod.quat_mul(_mod.quat_conj(bundled_parent_q), _mod.quat_mul(q_heading_world, orig_parent_q))
    )
    rest_root_t_bundled, _ = bundled_rest[root_motion_node]
    rest_root_world = bundled_parent_m @ rest_root_t_bundled

    tracks: List[Tuple[str, int, List[float], List[np.ndarray]]] = []

    for ni, channels in sorted(by_node.items()):
        name = nodes[ni].get('name', '')
        if not name or name not in bundled_rest:
            continue
        rest_t, rest_q = bundled_rest[name]
        is_root = name == root_motion_node

        # Rotation channel
        if 'rotation' in channels:
            ts, vs = channels['rotation']
            quats = [_mod.sample_quat_track(ts, vs, st) for st in sample_times]
            if is_root:
                quats = [_mod.quat_norm(_mod.quat_mul(q_root_xform, q)) for q in quats]
            if extra_times:
                end_q = quats[-1]
                for k in range(1, len(extra_times) + 1):
                    u = k / len(extra_times)
                    s = u * u * (3.0 - 2.0 * u)
                    quats.append(_mod.quat_slerp(end_q, rest_q, s))
            max_diff = max(_mod.quat_angle(q, rest_q) for q in quats)
            if max_diff > 0.002 or is_root:
                st_out, sq_out = _simplify_quat_indices(all_times, quats, max_angle_rad)
                tracks.append((name, 0, st_out, sq_out))

        # Translation channel (skip world-dash root node like root_04)
        if 'translation' in channels and name not in skip_trans_nodes:
            ts, vs = channels['translation']
            vecs = [_mod.sample_vec_track(ts, vs, st) for st in sample_times]
            if is_root:
                vecs = [
                    bundled_parent_m.T @ (rest_root_world + m_heading_world @ ((orig_parent_m @ v) - rest_root_world))
                    for v in vecs
                ]
            if extra_times:
                end_v = vecs[-1]
                for k in range(1, len(extra_times) + 1):
                    u = k / len(extra_times)
                    s = u * u * (3.0 - 2.0 * u)
                    vecs.append(end_v * (1.0 - s) + rest_t * s)
            # Keep only tracks that genuinely deviate from rest translation
            max_diff = max(float(np.linalg.norm(v - rest_t)) for v in vecs)
            if max_diff > trans_tol or is_root:
                st_out, sv_out = _simplify_vec_indices(all_times, vecs, trans_tol)
                tracks.append((name, 1, st_out, sv_out))

    _write_tmot(output_tmot, total_dur, tracks)


if __name__ == '__main__':
    out_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(r'D:\code\2026\terpsi\src\assets\motions')
    avatars_dir = Path(r'D:\code\2026\terpsi\src\assets\avatars')

    # 1. Nanally full 7.71s skill combo (all 255+ bones incl. 30 fingers, Twist, face, hair, cloth)
    export_native_clip(
        source_glb=Path(r'D:\3d\nanally_coluccisre_-_neverness_to_everness.glb'),
        bundled_glb=avatars_dir / 'nanally.glb',
        output_tmot=out_dir / 'nanally-extra-attack.tmot',
        root_motion_node='Bip001_05',
        heading_deg=40.0,
        skip_trans_nodes={'root_04'},
        sample_hz=48.0,
        max_angle_rad=0.0035,
        trans_tol=0.0005,
    )
    # 2. Nanally 3.55s aerial spin highlight (all 255+ bones + smooth blend-back)
    export_native_clip(
        source_glb=Path(r'D:\3d\nanally_coluccisre_-_neverness_to_everness.glb'),
        bundled_glb=avatars_dir / 'nanally.glb',
        output_tmot=out_dir / 'nanally-spin-strike.tmot',
        root_motion_node='Bip001_05',
        heading_deg=40.0,
        skip_trans_nodes={'root_04'},
        t_start=0.15,
        t_end=3.25,
        blend_back_sec=0.45,
        sample_hz=48.0,
        max_angle_rad=0.0035,
        trans_tol=0.0005,
    )
    # 3. Lacrimosa 13.23s showcase (all 269+ bones)
    export_native_clip(
        source_glb=Path(r'D:\3d\lacrimosa_animated_-_neverness_to_everness.glb'),
        bundled_glb=avatars_dir / 'lacrimosa.glb',
        output_tmot=out_dir / 'lacrimosa-stand-show.tmot',
        root_motion_node='Bip001_05',
        heading_deg=3.5,
        skip_trans_nodes={'root_04'},
        sample_hz=30.0,
        max_angle_rad=0.0035,
        trans_tol=0.0005,
    )
    # 4. Shibahu 10.63s dance showcase (all 203+ bones, cm units -> trans_tol=0.05 cm)
    export_native_clip(
        source_glb=Path(r'D:\3d\shibahu.glb'),
        bundled_glb=avatars_dir / 'shibahu.glb',
        output_tmot=out_dir / 'shibahu-dance-show.tmot',
        root_motion_node='Shibahu_Hips_00',
        heading_deg=-15.0,
        skip_trans_nodes=set(),
        t_start=0.65,
        t_end=10.75,
        blend_back_sec=0.55,
        sample_hz=30.0,
        max_angle_rad=0.0035,
        trans_tol=0.05,
    )
