import * as THREE from 'three';

// The Route 7 export batches whole carriageways into single 10 km long meshes.
// Reorder indices once along the longest axis (world Z in this export) so we can
// submit just the part inside the fog, without adding a draw call per district.
export function indexCorridor(mesh: THREE.Mesh, horizon = 1650) {
  const geo = mesh.geometry;
  const index = geo.index;
  if (!index || index.count < 9000 || mesh.position.lengthSq() > 0) return;
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox!;
  const step = 128;
  if (max.z - min.z < 2 * horizon) return;

  const z = geo.getAttribute('position');
  const bins = new Uint32Array(Math.ceil((max.z - min.z) / step) + 2);
  const bucket = (i: number) => Math.floor((z.getZ(index.getX(i)) - min.z) / step);
  let margin = 0;
  for (let i = 0; i < index.count; i += 3) {
    bins[bucket(i) + 1] += 3;
    const a = z.getZ(index.getX(i));
    margin = Math.max(margin, Math.abs(z.getZ(index.getX(i+1)) - a), Math.abs(z.getZ(index.getX(i+2)) - a));
  }
  for (let i = 1; i < bins.length; i++) bins[i] += bins[i - 1];
  const cursor = bins.slice();
  const sorted = index.clone();
  for (let i = 0; i < index.count; i += 3) {
    const b = bucket(i);
    sorted.setXYZ(cursor[b], index.getX(i), index.getX(i + 1), index.getX(i + 2));
    cursor[b] += 3;
  }
  geo.setIndex(sorted);

  const offset = (depth: number) => bins[THREE.MathUtils.clamp(Math.floor(depth / step), 0, bins.length - 1)];
  const select = (camera: THREE.Camera, range: number) => {
    const centre = (camera.parent ? camera.matrixWorld.elements[14] : camera.position.z) - min.z;
    const start = offset(centre - range - margin);
    const end = offset(centre + range + margin + step);
    geo.setDrawRange(start, end - start);
  };
  mesh.onBeforeRender = (_renderer, _scene, camera) => select(camera, horizon);
  mesh.onBeforeShadow = (_renderer, _scene, camera) => select(camera, 270);
}
