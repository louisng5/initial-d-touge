import * as THREE from 'three';
import { Facade } from './blocks';
import type { TougeTrack } from '../../physics/track';

// Each vertical wall in the GLB has two triangles. Read the lower UV edge
// only once, in increasing U, regardless of the triangulator's winding.
export function forEachWall(g: THREE.BufferGeometry, emit: (a: THREE.Vector3, b: THREE.Vector3, height: number, corner: number) => void) {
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
    if (h > 3 && a.distanceTo(b) >= 4.5) emit(a,b,h,left);
  }
}

// Share geometry and materials across the corridor. LOD keeps individual
// slab edges, downpipes and projecting bays within a few blocks of the car.
export function streetElevations(scene: THREE.Group, track: TougeTrack) {
  const blocks = new Map<number, { origin: THREE.Vector3, parts: THREE.Matrix4[], colours: number[] }>();
  const detail = new THREE.Object3D();
  for (const id of ['HousingCream','HousingKhaki','Commercial','ChoiHung']) {
    const wall = scene.getObjectByName('HK_Buildings_' + id) as THREE.Mesh;
    const labels = wall.geometry.getAttribute('building');
    forEachWall(wall.geometry,(a,b,height,corner) => {
      const kind:Facade = labels.getX(corner);
      const seed = labels.getY(corner);
      const office = kind === Facade.Curtain || kind === Facade.Ribbon;
      const finish = office ? 0x8f9ca0 : kind===Facade.Balcony ? 0xb6c6bb : seed<.42 ? 0xc6b298 : 0xddd7c8;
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
      const step = office ? 3.46 : 34/12;
      const centre = (height+start)/2;
      const rise = height-start;
      add(w/2,height,w+.035,.47,.61,finish);
      const upright = (x:number,width:number,depth:number,c=finish) => {
        if(x>=width/2 && x<w-width/2) add(x,centre,width,rise,depth,c);
      };
      if (kind===Facade.Bay) {
        for (let x=.4; x<w; x+=3.6) {
          upright(x,.76,.74);
          upright(x+.405,.105,.81,seed<.5 ? 0x996044 : 0x77594a);
        }
        for (let y=height-4*step; y>start; y-=6*step) add(w/2,y,w,.21,.64,finish);
      } else if (kind===Facade.Balcony) {
        // Drain stack and balcony edge at the corresponding atlas positions.
        for(let x=0; x<w; x+=13.8) {
          upright(x+7.18,.68,.34,0x789584);
          upright(x+7.62,.145,.51,0xded6bc);
          upright(x+3.08,.21,.73);
          if (x+6.12>w) continue;
          for(let y=height-step; y>start; y-=step) {
            add(x+4.61,y,3.04,.22,.89,finish);
            add(x+4.61,y+.21,3.04,.19,.79,0x96b4a8);
          }
        }
      } else if (kind===Facade.Slab || kind===Facade.ChoiHung) {
        const pitch=kind===Facade.ChoiHung ? 14.5 : 7.25;
        for(let x=.32; x<w; x+=pitch) {
          upright(x,.54,.52);
          upright(x+.35,.1,.58,0x887765);
        }
        for(let y=height-step; y>start; y-=step) add(w/2,y,w,.11,.28,finish);
      } else {
        const floors = kind===Facade.Curtain ? 3 : 1;
        for(let y=height-floors*step; y>start; y-=floors*step) {
          add(w/2,y,w,office ? .11:.14,office ? .22:.38,kind===Facade.Ribbon ? 0x95786c : finish);
        }
        const bay = kind===Facade.Ribbon ? 17 : office ? 4.5 : 5.2;
        for(let x=.25; x<w; x+=bay) {
          upright(x,office ? .18:.39,office ? .23:.52);
          if(!office) upright(x+.28,.12,.57,0x7e7872);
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
