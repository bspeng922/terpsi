"""Optimize a Sketchfab/game-rigged GLB avatar for Terpsi desktop runtime.

CALLING SPEC:
    python tools/optimize-glb.py <input.glb> <output.glb> [--unlit] [--restore-bind-pose]
    Inputs:  input.glb — self-contained glTF 2.0 binary file
             output.glb — destination path for optimized binary GLB
             --unlit — convert materials to KHR_materials_unlit (matches anime cel-shaded models)
             --restore-bind-pose — reset skeleton nodes from skin inverseBindMatrices to symmetric A-pose
    Outputs: Compact, 4-byte-aligned GLB with unnamed morph targets, showcase animations,
             unused textures/bufferViews removed and images deduplicated.
    Side effects: Writes output.glb to disk.
"""
from __future__ import annotations

import hashlib
import io
import json
import math
import struct
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

import numpy as np
from PIL import Image


COMPONENT_BYTES = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
TYPE_COMPONENTS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT2': 4, 'MAT3': 9, 'MAT4': 16}


def quat_to_mat3(q: np.ndarray) -> np.ndarray:
    q = q / np.linalg.norm(q)
    x, y, z, w = q
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ], dtype=np.float64)


def mat3_to_quat(m: np.ndarray) -> List[float]:
    u, _, vt = np.linalg.svd(m)
    r = u @ vt
    if np.linalg.det(r) < 0:
        u[:, -1] *= -1
        r = u @ vt
    tr = float(r[0, 0] + r[1, 1] + r[2, 2])
    if tr > 0:
        s = math.sqrt(tr + 1.0) * 2.0
        w, x, y, z = 0.25 * s, (r[2, 1] - r[1, 2]) / s, (r[0, 2] - r[2, 0]) / s, (r[1, 0] - r[0, 1]) / s
    elif r[0, 0] > r[1, 1] and r[0, 0] > r[2, 2]:
        s = math.sqrt(1.0 + r[0, 0] - r[1, 1] - r[2, 2]) * 2.0
        w, x, y, z = (r[2, 1] - r[1, 2]) / s, 0.25 * s, (r[0, 1] + r[1, 0]) / s, (r[0, 2] + r[2, 0]) / s
    elif r[1, 1] > r[2, 2]:
        s = math.sqrt(1.0 + r[1, 1] - r[0, 0] - r[2, 2]) * 2.0
        w, x, y, z = (r[0, 2] - r[2, 0]) / s, (r[0, 1] + r[1, 0]) / s, 0.25 * s, (r[1, 2] + r[2, 1]) / s
    else:
        s = math.sqrt(1.0 + r[2, 2] - r[0, 0] - r[1, 1]) * 2.0
        w, x, y, z = (r[1, 0] - r[0, 1]) / s, (r[0, 2] + r[2, 0]) / s, (r[1, 2] + r[2, 1]) / s, 0.25 * s
    q = np.array([x, y, z, w], dtype=np.float64)
    q = q / np.linalg.norm(q)
    return [float(c) for c in q]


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


def decompose_trs(m: np.ndarray) -> Tuple[List[float], List[float], List[float]]:
    t = [float(m[0, 3]), float(m[1, 3]), float(m[2, 3])]
    cols = m[:3, :3]
    sx = float(np.linalg.norm(cols[:, 0]))
    sy = float(np.linalg.norm(cols[:, 1]))
    sz = float(np.linalg.norm(cols[:, 2]))
    if np.linalg.det(cols) < 0:
        sx = -sx
    rot = np.column_stack([
        cols[:, 0] / (sx if abs(sx) > 1e-12 else 1.0),
        cols[:, 1] / (sy if abs(sy) > 1e-12 else 1.0),
        cols[:, 2] / (sz if abs(sz) > 1e-12 else 1.0),
    ])
    return t, mat3_to_quat(rot), [sx, sy, sz]


def restore_bind_pose(g: dict, bin_data: bytes) -> None:
    skins = g.get('skins') or []
    if not skins:
        return
    nodes = g['nodes']
    parents: Dict[int, int] = {}
    for i, node in enumerate(nodes):
        for c in node.get('children', []):
            parents[c] = i

    def compute_world(idx: int) -> np.ndarray:
        chain = []
        cur: Optional[int] = idx
        while cur is not None:
            chain.append(cur)
            cur = parents.get(cur)
        w = np.eye(4, dtype=np.float64)
        for ni in reversed(chain):
            w = w @ node_local_mat(nodes[ni])
        return w

    skin = skins[0]

    acc = g['accessors'][skin['inverseBindMatrices']]
    bv = g['bufferViews'][acc['bufferView']]
    off = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    ibms = np.frombuffer(bin_data, dtype='<f4', count=acc['count'] * 16, offset=off).reshape(-1, 4, 4).astype(np.float64)

    base_map: Dict[str, int] = {}
    for i, node in enumerate(nodes):
        raw = node.get('name', '')
        bn = raw.rsplit('_', 1)[0] if '_' in raw and raw.rsplit('_', 1)[1].isdigit() else raw
        base_map.setdefault(bn, i)

    # 1. Exact world bind transforms for all weighted skin joints (glTF 2.0 IBMs are in world space)
    world_bind: Dict[int, np.ndarray] = {}
    weighted_joints: List[Tuple[int, np.ndarray]] = []
    for ji, ni in enumerate(skin['joints']):
        ibm = ibms[ji].T
        if abs(abs(float(np.linalg.det(ibm[:3, :3]))) - 1.0) < 0.05:
            world_bind[ni] = np.linalg.inv(ibm)
            weighted_joints.append((ni, ibm))

    # 2. Reset root_04 translation to origin while keeping its upright Y-up rotation
    root_idx = base_map.get('root')
    if root_idx is not None:
        nodes[root_idx]['translation'] = [0.0, 0.0, 0.0]
        world_bind[root_idx] = compute_world(root_idx)

    # 3. Resolve zero-offset unweighted parent joints from their skinned child
    for p_base, c_base in [
        ('Bip001', 'Bip001-Pelvis'),
        ('Bip001-L-UpperArm', 'Bone-L-UpperArm-Twist'),
        ('Bip001-R-UpperArm', 'Bone-R-UpperArm-Twist'),
    ]:
        pi = base_map.get(p_base)
        ci = base_map.get(c_base)
        if pi is not None and pi not in world_bind and ci is not None and ci in world_bind:
            world_bind[pi] = world_bind[ci].copy()

    # 4. Top-down pass: compute local TRS for every joint in world_bind
    # Sort by hierarchy depth so parents are resolved first
    def depth(idx: int) -> int:
        d, cur = 0, idx
        while cur in parents:
            d += 1
            cur = parents[cur]
        return d

    computed_world: Dict[int, np.ndarray] = {}
    for i in sorted(range(len(nodes)), key=depth):
        parent = parents.get(i)
        w_parent = computed_world[parent] if parent is not None else np.eye(4, dtype=np.float64)
        if i in world_bind and i != root_idx:
            local = np.linalg.inv(w_parent) @ world_bind[i]
            t, r, s = decompose_trs(local)
            nodes[i].pop('matrix', None)
            nodes[i]['translation'] = t
            nodes[i]['rotation'] = r
            # Preserve small scale corrections on long centimeter-scale feather chains.
            if any(abs(v - 1.0) > 1e-7 for v in s):
                nodes[i]['scale'] = s
            else:
                nodes[i].pop('scale', None)
            computed_world[i] = w_parent @ node_local_mat(nodes[i])
        else:
            computed_world[i] = w_parent @ node_local_mat(nodes[i])

    # 5. Verify glTF world-space skinning identity across all weighted joints
    max_err = 0.0
    for ni, ibm in weighted_joints:
        skin_mat = computed_world[ni] @ ibm
        err = float(np.max(np.abs(skin_mat - np.eye(4))))
        max_err = max(max_err, err)
    if max_err > 1e-3:
        raise RuntimeError(f'Bind pose verification failed: max skinning error = {max_err:.6f}')
    print(f'Restored exact bind pose for {len(weighted_joints)} weighted joints (max skin err: {max_err:.2e})')


def optimize_glb(
    src: Path,
    dst: Path,
    unlit: bool = True,
    restore_pose: bool = True,
    recompress_images: bool = True,
) -> None:
    raw = src.read_bytes()
    magic, version, total_len = struct.unpack_from('<3I', raw, 0)
    if magic != 0x46546C67 or version != 2:
        raise ValueError('Not a valid glTF 2.0 GLB')
    jlen = struct.unpack_from('<I', raw, 12)[0]
    g = json.loads(raw[20:20 + jlen].decode('utf-8'))
    blen = struct.unpack_from('<I', raw, 20 + jlen)[0]
    bin_data = raw[28 + jlen:28 + jlen + blen]

    if restore_pose:
        restore_bind_pose(g, bin_data)

    # Remove showcase animations
    g.pop('animations', None)

    # Remove unnamed morph targets (or all morph targets if none have targetNames)
    for mesh in g.get('meshes', []):
        target_names = mesh.get('extras', {}).get('targetNames')
        if not target_names:
            mesh.pop('weights', None)
            for prim in mesh.get('primitives', []):
                prim.pop('targets', None)

    # Convert materials to crisp KHR_materials_unlit (matching Lacrimosa)
    if unlit:
        new_mats = []
        for mat in g.get('materials', []):
            pbr = mat.get('pbrMetallicRoughness', {})
            clean_pbr: Dict[str, Any] = {'metallicFactor': 0}
            if 'baseColorTexture' in pbr:
                clean_pbr['baseColorTexture'] = pbr['baseColorTexture']
            if 'baseColorFactor' in pbr:
                clean_pbr['baseColorFactor'] = pbr['baseColorFactor']
            clean_mat: Dict[str, Any] = {
                'name': mat.get('name', ''),
                'pbrMetallicRoughness': clean_pbr,
                'extensions': {'KHR_materials_unlit': {}},
            }
            if mat.get('doubleSided'):
                clean_mat['doubleSided'] = True
            if 'alphaMode' in mat:
                clean_mat['alphaMode'] = mat['alphaMode']
            if 'alphaCutoff' in mat:
                clean_mat['alphaCutoff'] = mat['alphaCutoff']
            new_mats.append(clean_mat)
        g['materials'] = new_mats
        g['extensionsUsed'] = ['KHR_materials_unlit']
        g.pop('extensionsRequired', None)

        # Unlit materials only sample the base color UV set. Keep normals for
        # tools that inspect the mesh, but drop tangents and unused UV layers.
        for mesh in g['meshes']:
            for prim in mesh['primitives']:
                if 'material' not in prim:
                    continue
                pbr = new_mats[prim['material']]['pbrMetallicRoughness']
                uv = pbr.get('baseColorTexture', {}).get('texCoord', 0)
                attrs = prim['attributes']
                if not any('TANGENT' in target for target in prim.get('targets', [])):
                    attrs.pop('TANGENT', None)
                for key in list(attrs):
                    if key.startswith('TEXCOORD_') and key != f'TEXCOORD_{uv}':
                        del attrs[key]

    # Collect referenced textures -> images
    used_tex_indices: Set[int] = set()
    for mat in g.get('materials', []):
        pbr = mat.get('pbrMetallicRoughness', {})
        for key in ('baseColorTexture', 'metallicRoughnessTexture'):
            if key in pbr and 'index' in pbr[key]:
                used_tex_indices.add(pbr[key]['index'])
        for key in ('normalTexture', 'occlusionTexture', 'emissiveTexture'):
            if key in mat and 'index' in mat[key]:
                used_tex_indices.add(mat[key]['index'])

    old_textures = g.get('textures', [])
    old_images = g.get('images', [])
    old_bvs = g.get('bufferViews', [])
    old_accs = g.get('accessors', [])

    # Deduplicate and losslessly optimize referenced images
    hash_to_new_img: Dict[str, int] = {}
    new_images: List[dict] = []
    new_image_bytes: List[bytes] = []
    tex_remap: Dict[int, int] = {}
    new_textures: List[dict] = []

    for old_ti in sorted(used_tex_indices):
        tex = dict(old_textures[old_ti])
        old_ii = tex['source']
        img = old_images[old_ii]
        bv = old_bvs[img['bufferView']]
        off = bv.get('byteOffset', 0)
        img_raw = bin_data[off:off + bv['byteLength']]
        digest = hashlib.sha256(img_raw).hexdigest()
        if digest not in hash_to_new_img:
            if recompress_images and img.get('mimeType', 'image/png') == 'image/png':
                # Losslessly recompress PNG with max zlib compression (keeps exact pixels & alpha)
                im = Image.open(io.BytesIO(img_raw))
                buf = io.BytesIO()
                im.save(buf, format='PNG', optimize=True, compress_level=9)
                opt_raw = buf.getvalue()
                chosen = opt_raw if len(opt_raw) < len(img_raw) else img_raw
            else:
                chosen = img_raw
            hash_to_new_img[digest] = len(new_images)
            new_images.append({'mimeType': img.get('mimeType', 'image/png')})
            new_image_bytes.append(chosen)
        tex['source'] = hash_to_new_img[digest]
        tex_remap[old_ti] = len(new_textures)
        new_textures.append(tex)

    for mat in g.get('materials', []):
        pbr = mat.get('pbrMetallicRoughness', {})
        for key in ('baseColorTexture', 'metallicRoughnessTexture'):
            if key in pbr and 'index' in pbr[key]:
                pbr[key]['index'] = tex_remap[pbr[key]['index']]
        for key in ('normalTexture', 'occlusionTexture', 'emissiveTexture'):
            if key in mat and 'index' in mat[key]:
                mat[key]['index'] = tex_remap[mat[key]['index']]

    # Collect referenced accessors
    used_acc_indices: Set[int] = set()
    for mesh in g.get('meshes', []):
        for prim in mesh.get('primitives', []):
            if 'indices' in prim:
                used_acc_indices.add(prim['indices'])
            for ai in prim.get('attributes', {}).values():
                used_acc_indices.add(ai)
            for targ in prim.get('targets', []):
                for ai in targ.values():
                    used_acc_indices.add(ai)
    for skin in g.get('skins', []):
        if 'inverseBindMatrices' in skin:
            used_acc_indices.add(skin['inverseBindMatrices'])

    # Pack new binary buffer: first each referenced accessor tightly into its own bufferView, then images
    out_bin = bytearray()
    new_bvs: List[dict] = []
    new_accs: List[dict] = []
    acc_remap: Dict[int, int] = {}

    def append_chunk(chunk: bytes, target: Optional[int] = None) -> int:
        while len(out_bin) % 4 != 0:
            out_bin.append(0)
        offset = len(out_bin)
        out_bin.extend(chunk)
        bv_entry: Dict[str, Any] = {'buffer': 0, 'byteOffset': offset, 'byteLength': len(chunk)}
        if target is not None:
            bv_entry['target'] = target
        idx = len(new_bvs)
        new_bvs.append(bv_entry)
        return idx

    for old_ai in sorted(used_acc_indices):
        acc = dict(old_accs[old_ai])
        old_bv = old_bvs[acc['bufferView']]
        elem_size = COMPONENT_BYTES[acc['componentType']] * TYPE_COMPONENTS[acc['type']]
        count = acc['count']
        base_off = old_bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
        stride = old_bv.get('byteStride', elem_size)
        if stride == elem_size:
            raw_acc = bin_data[base_off:base_off + count * elem_size]
        else:
            buf = bytearray(count * elem_size)
            for k in range(count):
                s = base_off + k * stride
                buf[k * elem_size:(k + 1) * elem_size] = bin_data[s:s + elem_size]
            raw_acc = bytes(buf)
        new_bv_idx = append_chunk(raw_acc, old_bv.get('target'))
        acc['bufferView'] = new_bv_idx
        acc.pop('byteOffset', None)
        acc_remap[old_ai] = len(new_accs)
        new_accs.append(acc)

    for mesh in g.get('meshes', []):
        for prim in mesh.get('primitives', []):
            if 'indices' in prim:
                prim['indices'] = acc_remap[prim['indices']]
            for k, ai in list(prim.get('attributes', {}).items()):
                prim['attributes'][k] = acc_remap[ai]
            for targ in prim.get('targets', []):
                for k, ai in list(targ.items()):
                    targ[k] = acc_remap[ai]
    for skin in g.get('skins', []):
        if 'inverseBindMatrices' in skin:
            skin['inverseBindMatrices'] = acc_remap[skin['inverseBindMatrices']]

    for img_entry, img_bytes in zip(new_images, new_image_bytes):
        img_entry['bufferView'] = append_chunk(img_bytes)

    while len(out_bin) % 4 != 0:
        out_bin.append(0)

    g['accessors'] = new_accs
    g['bufferViews'] = new_bvs
    g['images'] = new_images
    g['textures'] = new_textures
    g['buffers'] = [{'byteLength': len(out_bin)}]
    g.setdefault('asset', {}).setdefault('extras', {})['modifications'] = (
        'Removed embedded showcase animation and unnamed morph targets, restored symmetric bind pose, '
        'deduplicated textures, and normalized unlit anime materials for the Terpsi desktop edition.'
    )

    json_bytes = json.dumps(g, separators=(',', ':'), ensure_ascii=False).encode('utf-8')
    while len(json_bytes) % 4 != 0:
        json_bytes += b' '

    total_size = 12 + 8 + len(json_bytes) + 8 + len(out_bin)
    dst.parent.mkdir(parents=True, exist_ok=True)
    with dst.open('wb') as f:
        f.write(struct.pack('<3I', 0x46546C67, 2, total_size))
        f.write(struct.pack('<2I', len(json_bytes), 0x4E4F534A))
        f.write(json_bytes)
        f.write(struct.pack('<2I', len(out_bin), 0x004E4942))
        f.write(out_bin)

    print(
        f'Optimized {src.name} ({len(raw)/1024/1024:.2f} MB) -> {dst} ({total_size/1024/1024:.2f} MB) | '
        f'images={len(new_images)}, accessors={len(new_accs)}, bufferViews={len(new_bvs)}'
    )


if __name__ == '__main__':
    if len(sys.argv) < 3:
        print('Usage: python tools/optimize-glb.py <input.glb> <output.glb> [--no-unlit] [--no-bind-pose]')
        sys.exit(1)
    args = sys.argv[1:]
    src_path = Path(args[0])
    dst_path = Path(args[1])
    use_unlit = '--no-unlit' not in args
    use_bind = '--no-bind-pose' not in args
    recompress = '--keep-images' not in args
    optimize_glb(src_path, dst_path, unlit=use_unlit, restore_pose=use_bind, recompress_images=recompress)
