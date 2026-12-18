import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import type { TrackProjection } from '../../physics/types';

// The solar disc in the equirectangular HDR is at (0.600, 0.261) from top left.
const skyYaw = -1.19;
const sunlight = new THREE.Vector3(Math.cos(0.2 * Math.PI), Math.tan(0.239 * Math.PI), -Math.sin(0.2 * Math.PI))
  .applyAxisAngle(new THREE.Vector3(0, 1, 0), skyYaw).normalize();
const across = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), sunlight).normalize();
const up = new THREE.Vector3().crossVectors(sunlight, across);

export async function daylight() {
  const sky = await new RGBELoader().loadAsync('/route7/day.hdr');
  sky.wrapS = THREE.RepeatWrapping;
  sky.colorSpace = THREE.LinearSRGBColorSpace;
  return { sky, skyYaw };
}

export function castShadows(scene: THREE.Group) {
  scene.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.receiveShadow = true;
    // Huge distant meshes cannot shade the road. Keep the sun pass local.
    obj.castShadow = !/Ground|Vista_|ValleyCity|Asphalt|Terrain|Landmark_|Harbour|Approaches|Building_Windows/.test(obj.name)
      && !obj.material.transparent;
  });
}

// Snap the shadow centre to shadow texels in light space. This prevents
// stationary rails and foliage from shimmering as the chase camera moves.
const span = 158;
const texel = span / 2048;
export function followRoad(light: THREE.DirectionalLight, p: TrackProjection) {
  const target = light.target.position;
  target.set(p.centerX + p.fx * 46, p.elevationY + 3, p.centerZ + p.fz * 46);
  for (const axis of [across, up]) {
    const d = target.dot(axis);
    target.addScaledVector(axis, Math.round(d / texel) * texel - d);
  }
  light.target.updateMatrixWorld();
  light.position.copy(target).addScaledVector(sunlight, 185);
}

export function configureSun(light: THREE.DirectionalLight) {
  const shadow = light.shadow;
  shadow.mapSize.set(2048, 2048);
  const half = span / 2;
  Object.assign(shadow.camera, {left: -half, right: half, bottom: -half, top: half, near: 1, far: 295});
  shadow.camera.updateProjectionMatrix();
  shadow.bias = -0.00016;
  shadow.normalBias = 0.045;
  shadow.radius = 1.6;
}
