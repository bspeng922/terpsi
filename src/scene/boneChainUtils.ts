/**
 * BoneChainUtils — Minimal depth-ordered ancestor matrix updates for targeted IK and spring chains.
 * Avoids expensive recursive `root.updateMatrixWorld(true)` traversals across full 200+ node rigs.
 *
 * CALLING SPEC:
 *   collectChainAncestors(root: Object3D, leaves: readonly Object3D[]) -> Object3D[]
 *   updateOrderedMatrices(root: Object3D, nodes: readonly Object3D[]) -> void
 *   Side effects: Updates local `.matrix` and world `.matrixWorld` on the ordered chain nodes only.
 */
import type * as THREE from 'three';

const _parentStack: THREE.Object3D[] = [];

function depthOf(node: THREE.Object3D): number {
  let depth = 0;
  for (let p = node.parent; p; p = p.parent) depth++;
  return depth;
}

export function collectChainAncestors(
  root: THREE.Object3D,
  leaves: readonly (THREE.Object3D | undefined | null)[],
): THREE.Object3D[] {
  const seen = new Set<THREE.Object3D>();
  for (const leaf of leaves) {
    for (let cur = leaf ?? null; cur; cur = cur.parent) {
      seen.add(cur);
      if (cur === root) break;
    }
  }
  const ordered = Array.from(seen);
  ordered.sort((a, b) => depthOf(a) - depthOf(b));
  return ordered;
}

export function updateOrderedMatrices(root: THREE.Object3D, nodes: readonly THREE.Object3D[]): void {
  if (root.parent) {
    _parentStack.length = 0;
    for (let p: THREE.Object3D | null = root.parent; p; p = p.parent) {
      _parentStack.push(p);
    }
    for (let i = _parentStack.length - 1; i >= 0; i--) {
      const parent = _parentStack[i];
      if (parent.matrixAutoUpdate) parent.updateMatrix();
      if (parent.parent) parent.matrixWorld.multiplyMatrices(parent.parent.matrixWorld, parent.matrix);
      else parent.matrixWorld.copy(parent.matrix);
    }
    _parentStack.length = 0;
  }
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.matrixAutoUpdate) node.updateMatrix();
    if (node.parent) node.matrixWorld.multiplyMatrices(node.parent.matrixWorld, node.matrix);
    else node.matrixWorld.copy(node.matrix);
  }
}
