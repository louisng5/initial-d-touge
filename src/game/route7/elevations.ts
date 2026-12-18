import * as THREE from 'three';
import type { TougeTrack } from '../../physics/track';

// Each vertical wall in the GLB has two triangles. Read the lower UV edge
// only once, in increasing U, regardless of the triangulator's winding.
export function forEachWall(g: THREE.BufferGeometry, emit: (a: THREE.Vector3, b: THREE.Vector3, height: number) => void) {
  const pos = g.getAttribute('position'), uv = g.getAttribute('uv'), idx = g.index;
  if (!idx || !uv) return;
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0; i < idx.count; i += 3) {
    let left = -1, right = -1, high = -1;
    for (let j = 0; j < 3; j++) {
      const k = idx.getX(i + j);
      if (uv.getY(k) < .999) high = k;
      else if (uv.getX(k) < .001) left = k;
      else right = k;
    }
    if (left < 0 || right < 0 || high < 0) continue;
    a.fromBufferAttribute(pos,left);
    b.fromBufferAttribute(pos,right);
    const h = pos.getY(high) - a.y;
    if (h > 3 && a.distanceTo(b) >= 4.5) emit(a,b,h);
  }
}

// Share geometry and materials across the corridor. LOD keeps individual
// slab edges, downpipes and projecting bays within a few blocks of the car.
export function streetElevations(scene: THREE.Group, track: TougeTrack) {
  const blocks = new Map<number, { origin: THREE.Vector3, parts: THREE.Matrix4[], colours: number[] }>();
  const detail = new THREE.Object3D();
  for (const id of ['HousingCream','HousingKhaki','Commercial','ChoiHung']) {
    const wall = scene.getObjectByName('HK_Buildings_' + id) as THREE.Mesh;
    const office = id === 'Commercial';
    const finish = office ? 0x8f9ca0 : id === 'HousingKhaki' ? 0xb9a78e : 0xccc4b6;
    forEachWall(wall.geometry,(a,b,height) => {
      const w = a.distanceTo(b);
      const dx = (b.x-a.x)/w, dz = (b.z-a.z)/w;
      const mx = (a.x+b.x)/2, mz = (a.z+b.z)/2;
      const p = track.project(mx,mz);
      if (Math.abs(p.lateralOffset-7) > 91 || height < 10) return;
      const side = Math.sign((p.centerZ-mz)*dx - (p.centerX-mx)*dz);
      // Do not add deep trim on the acute returns at an estate corner.
      const reach = Math.abs((p.centerZ-mz)*dx - (p.centerX-mx)*dz);
      if (reach < 10) return;
      const section = Math.floor(p.s/165);
      let block = blocks.get(section);
      if (!block) {
        const c = track.sampleAtS((section+.5)*165);
        block = { origin: new THREE.Vector3(c.centerX, c.elevationY, c.centerZ), parts: [], colours: [] };
        blocks.set(section,block);
      }
      detail.rotation.y = -Math.atan2(dz,dx);
      const add = (x:number,y:number,width:number,h:number,d:number,colour:number) => {
        const depth = side * (d/2-.026);
        detail.position.set(a.x+x*dx-depth*dz, a.y+y, a.z+x*dz+depth*dx).sub(block.origin);
        detail.scale.set(width,h,d);
        detail.updateMatrix();
        block.parts.push(detail.matrix.clone());
        block.colours.push(colour);
      };
      // The Temple Mall podium sits forward of the apartments above it.
      const start = Math.abs(p.s-7115)<122 ? Math.max(0,p.elevationY+13-a.y) : 0;
      if (start >= height) return;
      const step = 34/12;
      const band = id === 'ChoiHung' ? 4 : office ? 2 : 1;
      for (let y=height; y>start; y-=band*step) {
        const roof = y === height;
        add(w/2,y,w+.035,roof ? .44 : .14,roof ? .56 : office ? .26 : .38,finish);
      }
      const bay = office ? 4.5 : 5.2;
      for (let x=.18; x<w-.16; x+=bay) {
        const spine = x<1 || Math.round(x/bay)%3 === 0;
        add(x,(height+start)/2,spine ? .47 : .16,height-start,spine ? .69 : .27, finish);
        if (spine && x+.45<w) {
          add(x+.32,(height+start)/2,.12,height-start,.53,0x655e53);
          add(x+.415,(height+start)/2,.069,height-start,.6,0xa89c85);
        }
      }
    });
  }
  const box = new THREE.BoxGeometry(), material = new THREE.MeshLambertMaterial();
  const colour = new THREE.Color();
  for (const {origin,parts,colours} of blocks.values()) {
    const mesh = new THREE.InstancedMesh(box,material,parts.length);
    parts.forEach((m,i) => {
      mesh.setMatrixAt(i,m);
      mesh.setColorAt(i,colour.setHex(colours[i]));
    });
    const lod = new THREE.LOD();
    lod.position.copy(origin);
    lod.addLevel(mesh,0);
    lod.addLevel(new THREE.Group(),365,.08);
    scene.add(lod);
  }
}
