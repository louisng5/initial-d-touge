import * as THREE from 'three';
import { WestboundRoute7 } from '../../physics/route7';
import { bridges, paint, randomStream } from './surface';

function skywalk(west: WestboundRoute7, retail: THREE.Texture, wall: THREE.Texture) {
  // Frame 295. Bow the glazing and the roof out over the shop entrances.
  // Keep the floor level with the exported walkway so the piers still meet it.
  const glass = paint(2048, 256, ctx => {
    const tint = ctx.createLinearGradient(0, 0, 0, 256);
    tint.addColorStop(0, '#243747');
    tint.addColorStop(0.42, '#41627a');
    tint.addColorStop(0.65, '#779da9');
    tint.addColorStop(1, '#1c485d');
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, 2048, 256);
    ctx.globalAlpha = .47;
    for (let i=0; i<4; i++) ctx.drawImage(retail.image, i*512, 13,512,260);
    ctx.globalAlpha = 1;
    for (let i = 0; i < 32; i++) {
      const x = i * 64;
      ctx.fillStyle = '#1e303e';
      ctx.fillRect(x, 8, 4, 246);
      ctx.fillStyle = '#d9eef424';
      ctx.fillRect(x + 4, 10, i % 3 ? 7 : 42, 226);
      ctx.strokeStyle = i % 4 === 0 ? '#d6daca98' : '#832739cd';
      ctx.lineWidth = 6;
      ctx.strokeRect(x + 6, i % 2 ? 112 : 140, 68, 62);
      ctx.strokeRect(x + 25, i % 2 ? 131 : 159, 30, 24);
    }
    ctx.fillStyle = '#cbc6b8';
    ctx.fillRect(0, 0, 2048, 19);
    ctx.fillRect(0, 227, 2048, 29);
    ctx.fillStyle = '#3d4148';
    ctx.fillRect(0, 19, 2048, 7);
    ctx.fillRect(0, 221, 2048, 6);
  });
  const geometry = new THREE.BoxGeometry(39, 3.88, 4.85, 48, 1, 1);
  const pos = geometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const arc = 1 - (pos.getX(i) / 19.5) ** 2;
    if (pos.getY(i) > 0) pos.setY(i, pos.getY(i) + 1.25 * arc);
    if (pos.getZ(i) > 0) pos.setZ(i, pos.getZ(i) + 1.65 * arc);
  }
  geometry.computeVertexNormals();
  const concrete = new THREE.MeshLambertMaterial({ color: 0xb4b3ac, map:wall });
  concrete.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      vec2 m = vMapUv*vec2(10.,1.);
      float pores = texture2D(map,m).g;
      float line = smoothstep(.0,.015,abs(fract(m.x+.5)-.5));
      diffuseColor.rgb *= (.41+pores*1.15)*(.6+.4*line);
    `);
  };
  const facade = new THREE.MeshLambertMaterial({map: glass, emissiveMap: glass, emissive: 0xffffff, emissiveIntensity: 0.38});
  const span = new THREE.Mesh(geometry, [concrete, concrete, concrete, concrete, facade, concrete]);
  // Recess glass behind the extruded aluminium frames. Each mullion
  // follows the bow and changing soffit height of the footbridge.
  const glazingBars = new THREE.InstancedMesh(new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial({color:0x768289,roughness:.34}),31);
  const matrix = new THREE.Matrix4();
  for (let i=1; i<32; i++) {
    const t = 2*i/32-1, arc = 1-t*t;
    matrix.makeScale(i%4 === 0 ? .115 : .057,3.68+1.25*arc,.105);
    matrix.setPosition(19.5*t,.625*arc,2.45+1.65*arc);
    glazingBars.setMatrixAt(i-1,matrix);
  }
  span.add(glazingBars);
  const p = west.east.sampleAtS(7115);
  span.rotation.y = -Math.atan2(p.fx, -p.fz) + Math.PI;
  span.position.set(p.centerX + 6.45 * p.rx, p.elevationY + 7.81, p.centerZ + 6.45 * p.rz);
  return span;
}

// Short sections follow the bank and grade. Each section uses one draw call,
// including the posts, glazing, panel joints and top rail.
function roadsideStrip(
  west: WestboundRoute7, from: number, to: number, lateral: number, bottom: number,
  height: number, period: number, material: THREE.Material,
) {
  const start = west.atStation(from), end = west.atStation(to);
  const rows = Math.ceil((end - start) / 2);
  const xyz: number[] = [], uv: number[] = [], indices: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const d = (end - start) * i / rows;
    const p = west.sampleAtS(start + d);
    for (const j of [0, 1]) {
      xyz.push(p.centerX + lateral * p.rx, p.elevationY - lateral * Math.sin(p.bank) + bottom + height * j,
        p.centerZ + lateral * p.rz);
      uv.push(d / period, j);
    }
    const k = i * 2;
    if (i) indices.push(k - 2, k - 1, k, k, k - 1, k + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return new THREE.Mesh(g, material);
}

function screen(red: boolean) {
  const map = paint(512, 512, ctx => {
    const tint = ctx.createLinearGradient(0, 0, 0, 512);
    tint.addColorStop(0, '#82b8bd');
    tint.addColorStop(0.56, '#55a8ad');
    tint.addColorStop(1, '#476d73');
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = '#f2ffff1a';
    ctx.beginPath();
    ctx.moveTo(153, 0);
    ctx.lineTo(287, 0);
    ctx.lineTo(112, 512);
    ctx.lineTo(-22, 512);
    ctx.fill();
    ctx.fillStyle = '#364550';
    ctx.fillRect(0, 0, 512, 16);
    ctx.fillRect(0, 246, 512, 18);
    ctx.fillRect(0, 480, 512, 32);
    ctx.fillRect(0, 0, 24, 512);
    ctx.fillStyle = red ? '#af3030' : '#8f968a';
    ctx.fillRect(0, 0, 512, 12);
    ctx.fillRect(0, 246, 512, 12);
    ctx.fillRect(0, 480, 512, 25);
    ctx.fillRect(1, 0, 18, 512);
    ctx.fillStyle = '#dbd8b9';
    ctx.fillRect(1, 0, 4, 512);
    ctx.fillRect(0, 246, 512, 3);
  });
  map.wrapS = THREE.RepeatWrapping;
  return new THREE.MeshLambertMaterial({ map, transparent: true, depthWrite: false, opacity: 0.86, side: THREE.DoubleSide });
}

function railing(colour: string) {
  const map = paint(512, 128, ctx => {
    ctx.fillStyle = colour;
    ctx.fillRect(0, 0, 512, 12);
    ctx.fillRect(0, 102, 512, 7);
    for (let x = 0; x < 512; x += 32) ctx.fillRect(x, 8, 6, 102);
    ctx.fillRect(0, 0, 14, 128);
    ctx.fillStyle = '#ffffff66';
    ctx.fillRect(0, 0, 512, 4);
    ctx.fillRect(0, 102, 512, 2);
  });
  map.wrapS = THREE.RepeatWrapping;
  return new THREE.MeshLambertMaterial({ map, alphaTest: 0.38, side: THREE.DoubleSide });
}

function floweringHedge() {
  const map = paint(1024, 128, ctx => {
    const rng = randomStream(283);
    for (let i = 0; i < 4400; i++) {
      const x = rng() * 1024;
      const y = 32 + 15 * Math.cos(x * 0.03) + 99 * rng();
      const flower = rng() > 0.66 && y < 86 && Math.sin(x / 25) > -0.15;
      ctx.fillStyle = flower ? (i % 2 ? '#cf275b' : '#fa586d') : (i % 2 ? '#385325' : '#608339');
      ctx.beginPath();
      ctx.ellipse(x, y, 7, 4, rng() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  map.wrapS = THREE.RepeatWrapping;
  return new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide, alphaTest: 0.4 });
}

export function westboundLandmarks(west: WestboundRoute7, retail: THREE.Texture, wall: THREE.Texture) {
  const group = new THREE.Group();
  group.name = 'Route7_Landmarks';
  const blueGlass = screen(false), gold = railing('#d6ac49');
  group.add(
    skywalk(west, retail, wall),
    roadsideStrip(west, 7958, 7690, -7.3, .83, 1.24, 3.4, railing('#707776')),
    roadsideStrip(west, 9670, 9300, -8.7, .32, 1.46, 3.6, railing('#797972')),
    roadsideStrip(west, 8730, 8150, -6, 0.9, 0.78, 3.7, railing('#c44437')),
    roadsideStrip(west, 7750, 7060, 6.27, 0.81, 1.02, 8, floweringHedge()),
    roadsideStrip(west, 5530, 4890, -6, 0.85, 3.35, 4.5, blueGlass),
    roadsideStrip(west, 5530, 4460, 6.05, 0.9, 0.85, 3.4, gold),
    roadsideStrip(west, 4000, 3710, -6, 0.85, 3.35, 4.5, blueGlass),
    roadsideStrip(west, 3970, 3100, 6.05, 0.9, 0.85, 3.4, gold),
    roadsideStrip(west, 2730, 2395, -6, 0.85, 3.35, 4.5, screen(true)),
  );

  const obj = new THREE.Object3D();
  const beams: THREE.Matrix4[] = [], colours: number[] = [];
  for (const [s] of bridges) {
    if (s > 9700 || s === 7115) continue;
    const p = west.east.sampleAtS(s);
    const colour = s === 7942 ? 0xffc32e : s === 8635 ? 0x72ac98 : 0xbec9c9;
    const beam = (x: number, y: number, width: number, height: number, angle = 0) => {
      obj.position.set(p.centerX + p.rx * x + p.fx * 2.09, p.elevationY + y, p.centerZ + p.rz * x + p.fz * 2.09);
      obj.rotation.set(0, -Math.atan2(p.fx, -p.fz), angle, 'YXZ');
      obj.scale.set(width, height, 0.22);
      obj.updateMatrix();
      beams.push(obj.matrix.clone());
      colours.push(colour);
    };
    for (let k = 0; k < 16; k++) {
      beam(-8.9 + k * 2, 7.72, 0.13, 2.73);
      beam(-7.9 + k * 2, 7.72, 0.19, 3.28, k % 2 ? 0.66 : -0.66);
    }
    beam(6.7, 6.43, 33, 0.24);
    beam(6.7, 9.06, 33, 0.27);
  }
  const truss = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial(), beams.length);
  beams.forEach((m, i) => {
    truss.setMatrixAt(i, m);
    truss.setColorAt(i, new THREE.Color(colours[i]));
  });
  group.add(truss);
  return group;
}
