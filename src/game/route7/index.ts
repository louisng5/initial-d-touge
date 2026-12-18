import * as THREE from 'three';
import { TougeTrack } from '../../physics/track';
import { approachMarkings, surfaceLighting } from './surface';
import { roadsideStructures, roadsideTrees } from './streetscape';
import { coastalSky, lampHalos } from './sky';
import { indexCorridor } from './visibility';

export function dressRoute7(scene: THREE.Group, track: TougeTrack) {
  const mesh = (name: string) => scene.getObjectByName(name) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
  const road = mesh('Touge_Road_Asphalt');
  const lightRoad = surfaceLighting(road, track);
  const {trees, setDay} = roadsideTrees(track);
  // Sections with a low divider allow views across both carriageways.
  const hedge = mesh('HK_Median_Hedge');
  const pos = hedge.geometry.getAttribute('position');
  let hint = -1;
  for (let i = 0; i < pos.count; i++) {
    const p = track.project(pos.getX(i), pos.getZ(i), hint);
    hint = p.index;
    const h = pos.getY(i) - p.elevationY;
    const urban = p.s >= 6178 && p.s < 8900;
    pos.setY(i, p.elevationY + 0.85 + (h - 0.85) * (urban ? 0.15 : 0.65));
  }
  hedge.geometry.computeVertexNormals();
  for (const name of ['Touge_TreeTrunks','Touge_TreeFoliageA','Touge_TreeFoliageB']) {
    mesh(name).visible = false;
  }
  // Two gantries share a station with a covered footway in the source GLB.
  // Mount their faces on the leading edge instead of inside the glass.
  for (const name of ['HK_Gantry_KowloonBay', 'HK_Gantry_KwunTong']) {
    const sign = mesh(name);
    sign.geometry.computeBoundingSphere();
    const {x, z} = sign.geometry.boundingSphere!.center;
    const p = track.project(x, z);
    sign.position.set(-1.85 * p.fx, 0.7, -1.85 * p.fz);
  }
  scene.traverse(obj => {
    if (obj instanceof THREE.Mesh && obj.visible) indexCorridor(obj);
  });
  const halos = lampHalos(track);
  scene.add(trees, roadsideStructures(track), approachMarkings(track), halos);
  const setLighting = (day: boolean) => {
    halos.visible = !day;
    lightRoad(day);
    setDay(day);
    hedge.material.color.setHex(day ? 0x416332 : 0x374831);
    mesh('Touge_Mountain_Terrain').material.color.setHex(day ? 0x48614a : 0x263f3a);
    mesh('HK_GEO_RetainingWalls').material.color.setHex(day ? 0xc4c8c9 : 0x858895);
    mesh('HK_NoiseBarrier_Panels').material.opacity = 0.32;
    mesh('HK_Footbridges_Glass').material.opacity = 0.68;
    mesh('Touge_Guardrails').material.color.setHex(day ? 0x96968e : 0x86817c);
  };
  return { setLighting, sky: coastalSky() };
}
