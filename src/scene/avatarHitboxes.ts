import { CylinderGeometry, Matrix4, Mesh, MeshBasicMaterial, SphereGeometry, Vector3, type BufferGeometry, type Group, type Object3D } from 'three';
import type { HumanoidRig } from './avatarBuilder';

export type PetRegion = 'head' | 'body' | 'arm' | 'leg';
export type PetInteraction = PetRegion | 'double_click' | 'ctrl_click' | 'drag_start' | 'drag_end';

export function createAvatarHitboxes(parent: Group) {
  const sphere = new SphereGeometry(1, 10, 8);
  const cylinder = new CylinderGeometry(1, 1, 1, 8);
  const material = new MeshBasicMaterial({ visible: false });
  const regions = new Map<Object3D, PetRegion>();
  const objects: Mesh[] = [];
  function hitbox(region: PetRegion, geometry: BufferGeometry = cylinder) {
    const mesh = new Mesh(geometry, material);
    mesh.layers.set(1);
    parent.add(mesh);
    regions.set(mesh, region);
    objects.push(mesh);
    return mesh;
  }
  const head = hitbox('head', sphere);
  const body = hitbox('body');
  const limbs = [hitbox('arm'), hitbox('arm'), hitbox('arm'), hitbox('arm'),
    hitbox('leg'), hitbox('leg'), hitbox('leg'), hitbox('leg')];
  const up = new Vector3(0, 1, 0);
  const from = new Vector3();
  const to = new Vector3();
  const direction = new Vector3();
  const parentInverse = new Matrix4();
  function localPoint(node: HumanoidRig['head'], target: Vector3) {
    return node.getWorldPosition(target).applyMatrix4(parentInverse);
  }
  function placeSegment(mesh: Mesh, a: Vector3, b: Vector3, radius: number) {
    direction.subVectors(b, a);
    const length = direction.length();
    mesh.position.lerpVectors(a, b, 0.5);
    mesh.scale.set(radius, length + radius * 0.7, radius);
    if (length > 0.001) mesh.quaternion.setFromUnitVectors(up, direction.divideScalar(length));
    mesh.updateMatrixWorld();
  }
  function placeLimb(mesh: Mesh, radius: number, a?: HumanoidRig['head'], b?: HumanoidRig['head']) {
    if (!a?.parent || !b?.parent) {
      mesh.layers.disable(1);
      return;
    }
    mesh.layers.enable(1);
    placeSegment(mesh, localPoint(a, from), localPoint(b, to), radius);
  }
  return {
    objects,
    regionFor: (object: Object3D) => regions.get(object),
    update(rig: HumanoidRig) {
      const metrics = rig.metrics;
      parent.updateWorldMatrix(true, false);
      parentInverse.copy(parent.matrixWorld).invert();
      if (rig.head.parent) localPoint(rig.head, head.position);
      else head.position.set(0, metrics.headCenterY, 0);
      head.position.y += metrics.headRadius * 0.18;
      head.scale.set(metrics.headRadius * 1.25, metrics.headRadius * 1.4, metrics.headRadius * 1.25);
      head.updateMatrixWorld();
      if (rig.hips.parent) localPoint(rig.hips, from);
      else from.set(0, metrics.bodyCenterY * 0.75, 0);
      from.y -= 0.1;
      to.copy(head.position);
      to.y -= metrics.headRadius * 1.32;
      placeSegment(body, from, to, metrics.bodyRadius * 0.69);
      placeLimb(limbs[0], 0.092, rig.leftUpperArm, rig.leftLowerArm);
      placeLimb(limbs[1], 0.09, rig.leftLowerArm, rig.leftHand);
      placeLimb(limbs[2], 0.092, rig.rightUpperArm, rig.rightLowerArm);
      placeLimb(limbs[3], 0.09, rig.rightLowerArm, rig.rightHand);
      placeLimb(limbs[4], 0.11, rig.leftUpperLeg, rig.leftLowerLeg);
      placeLimb(limbs[5], 0.105, rig.leftLowerLeg, rig.leftFoot);
      placeLimb(limbs[6], 0.11, rig.rightUpperLeg, rig.rightLowerLeg);
      placeLimb(limbs[7], 0.105, rig.rightLowerLeg, rig.rightFoot);
    },
    dispose() {
      material.dispose();
      sphere.dispose();
      cylinder.dispose();
    },
  };
}
