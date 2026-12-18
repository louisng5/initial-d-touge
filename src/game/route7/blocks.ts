import * as THREE from 'three';
import type { TougeTrack } from '../../physics/track';

// The four crops in districts.webp, followed by the full-size building maps.
// Shared by the wall shader and the geometry on the street-facing elevations.
export enum Facade { Slab, Bay, Balcony, Ribbon, Estate, Curtain, ChoiHung }

export function designFor(name:string, s:number, height:number, span:number, seed:number) {
  const {Slab,Bay,Balcony,Ribbon,Estate,Curtain,ChoiHung} = Facade;
  if (name.endsWith('ChoiHung')) return span>60 && height>50 ? ChoiHung : seed<.55 ? Slab : Balcony;
  if (name.includes('Hero')) return Curtain;
  if (name.includes('Commercial') || name.includes('SeaGlass')) {
    // The exporter groups the tall Diamond Hill apartment towers with offices.
    if (s>7470 && s<8250 && height>85) return seed<.83 ? Bay : Balcony;
    return height<85 || seed<.38 ? Ribbon : Curtain;
  }
  if (s>8220 && s<9170 && span>38) return Slab;
  if (s>6178 && s<7420) return height>80 ? (seed<.53 ? Balcony : Estate) : Slab;
  if (s>7450 && s<8250) return height<65 ? Balcony : Bay;
  if (s>9200 && span>44 && height<76) return Ribbon;
  if (height<40) return seed<.55 ? Slab : Balcony;
  return seed<.27 ? Estate : seed<.5 ? Balcony : seed<.72 ? Slab : Bay;
}

// glTF splits the vertices at every UV seam. Reconnect coincident corners
// in a temporary index so an entire building shares one style and roofline.
// The actual normals, wall UVs and indexed batches are left untouched.
export function labelBuildings(g:THREE.BufferGeometry, name:string, track:TougeTrack) {
  const p=g.getAttribute('position'), idx=g.index!;
  const parents = new Uint32Array(p.count);
  const corner = new Map<string,number>();
  function root(k:number) {
    while (parents[k] !== k) {
      parents[k] = parents[parents[k]];
      k = parents[k];
    }
    return k;
  }
  for (let i=0;i<p.count;i++) {
    const key = p.getX(i)+'/'+p.getY(i)+'/'+p.getZ(i);
    parents[i] = corner.get(key) ?? i;
    corner.set(key,parents[i]);
  }
  for (let i=0;i<idx.count;i+=3) {
    const a=root(idx.getX(i));
    parents[root(idx.getX(i+1))]=a;
    parents[root(idx.getX(i+2))]=a;
  }
  const buildings = new Map<number,THREE.Box3>();
  const point=new THREE.Vector3();
  for (let i=0;i<p.count;i++) {
    const k=root(i);
    if (!buildings.has(k)) buildings.set(k,new THREE.Box3());
    buildings.get(k)!.expandByPoint(point.fromBufferAttribute(p,i));
  }
  const ids=new Map<number,THREE.Vector4>();
  for (const [k,box] of buildings) {
    const {x,z}=box.getCenter(point);
    const size=box.getSize(point);
    const hash=Math.sin(x*.431+z*.796+box.max.y*.21)*1431.31;
    const seed=hash-Math.floor(hash);
    const type=designFor(name,track.project(x,z).s,size.y,Math.max(size.x,size.z),seed);
    ids.set(k,new THREE.Vector4(type,seed,box.max.y,size.y));
  }
  const attr=new THREE.BufferAttribute(new Float32Array(p.count*4),4);
  for (let i=0;i<p.count;i++) {
    const v=ids.get(root(i))!;
    attr.setXYZW(i,v.x,v.y,v.z,v.w);
  }
  g.setAttribute('building',attr);
  return ids.size;
}

// Fit lift houses and water tanks inside a roof triangle. Using its incircle
// avoids placing a structure over a courtyard on concave footprints.
export function rooftopDetails(scene:THREE.Group, meshes:THREE.Mesh[]) {
  const parts:THREE.Matrix4[]=[], colours:number[]=[];
  const box=new THREE.Object3D();
  const add=(x:number,y:number,z:number,w:number,h:number,d:number,c:number)=>{
    box.position.set(x,y+h/2,z);
    box.scale.set(w,h,d);
    box.updateMatrix();
    parts.push(box.matrix.clone());
    colours.push(c);
  };
  const a=new THREE.Vector3(), b=a.clone(), c=a.clone();
  for (const {geometry:g} of meshes) {
    const p=g.getAttribute('position'),idx=g.index!,label=g.getAttribute('building');
    const roofs = new Map<number,{centre:THREE.Vector3,r:number,style:Facade}>();
    for(let i=0;i<idx.count;i+=3) {
      const k=idx.getX(i);
      if(label.getW(k)<35) continue;
      a.fromBufferAttribute(p,k);
      b.fromBufferAttribute(p,idx.getX(i+1));
      c.fromBufferAttribute(p,idx.getX(i+2));
      if(a.y!==b.y || b.y!==c.y || a.y!==label.getZ(k)) continue;
      const u=b.distanceTo(c),v=c.distanceTo(a),w=a.distanceTo(b);
      const perimeter=u+v+w;
      const id=label.getY(k);
      const r=Math.abs((a.x-b.x)*(c.z-b.z)-(a.z-b.z)*(c.x-b.x))/perimeter;
      if(!(r>(roofs.get(id)?.r ?? 1.7))) continue;
      const centre=a.clone().multiplyScalar(u).addScaledVector(b,v).addScaledVector(c,w).divideScalar(perimeter);
      roofs.set(id,{centre,r,style:label.getX(k)});
    }
    for(const [seed,{centre:{x,y,z},r,style}] of roofs) {
      const w=Math.min(r*1.35,11),h=2.5+seed*3.8;
      const colour=style===Facade.Bay ? 0xb39278 : style===Facade.Curtain ? 0x71848e : 0xbab3a1;
      add(x,y-.06,z,w,h,w*.85,colour);
      add(x,y+h-.06,z,w+.33,.29,w*.85+.29,0xe4dfcf);
      if(seed<.35) add(x,y+h+.22,z,w*.74,1.55,w*.57,0x657171);
      if(seed>.62) {
        add(x,y+h+.21,z,.12,3+seed*6,.12,0x777473);
        add(x+w*.3,y+h+.21,z,.21,3,.21,0x949596);
      }
    }
  }
  const roof=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshLambertMaterial(),parts.length);
  const colour=new THREE.Color();
  parts.forEach((m,i)=>{roof.setMatrixAt(i,m);roof.setColorAt(i,colour.setHex(colours[i]));});
  roof.name='HK_Vista_Rooftops';
  scene.add(roof);
}
