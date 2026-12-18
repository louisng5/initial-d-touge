import * as THREE from 'three';
import { TougeTrack } from '../../physics/track';
import { bridges, paint, randomStream } from './surface';

// Build clustered, shaded leaf crowns once. Each stand is two intersecting
// cutouts with independent sizes and bearings, batched by stretch of road.
function canopy() {
  return paint(512, 512, ctx => {
    const rng = randomStream(439);
    ctx.lineCap = 'round';
    const branch = (x: number, y: number, dx: number, dy: number, width: number) => {
      ctx.strokeStyle = '#423c32';
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 0.35 * dx, y + 0.82 * dy, x + dx, y + dy);
      ctx.stroke();
    };
    branch(256, 512, -5, -221, 16);
    for (let i = 0; i < 24; i++) branch(252, 404 - rng() * 80, rng() * 336 - 168, -165, 4 + 6 * rng());
    for (let i = 0; i < 145; i++) {
      const a = rng() * Math.PI * 2;
      const d = Math.sqrt(rng());
      const x = 256 + 184 * Math.cos(a) * d;
      const y = 187 + 125 * Math.sin(a) * d;
      const r = 24 + rng() * 41;
      const hue = 83 + 33 * rng();
      const l = 15 + rng() * 11 + (190 - y) * 0.06;
      ctx.fillStyle = `hsl(${hue}, 33%, ${l - 7}%)`;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 0.84, r * 0.68, 0, 0, Math.PI * 2);
      ctx.fill();
      for (let k = 0; k < 160; k++) {
        const theta = rng() * Math.PI * 2;
        const radius = Math.sqrt(rng()) * r;
        const dy = radius * Math.sin(theta);
        const lum = l + 12 * rng() - 13 * dy / r;
        ctx.fillStyle = `hsl(${hue}, 29%, ${lum}%)`;
        ctx.beginPath();
        ctx.ellipse(x + Math.cos(theta) * radius, y + dy * 0.86, 2 + rng() * 6, 2 + rng() * 3, theta, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
}

export function roadsideTrees(track: TougeTrack) {
  const rng = randomStream(1927);
  const trees = new THREE.Group();
  trees.name = 'Route7_Banyans';
  const geometry = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  // Baked crown shading avoids a sharp change in brightness between planes.
  const material = new THREE.MeshBasicMaterial({ map: canopy(), side: THREE.DoubleSide, alphaTest: 0.44 });
  const obj = new THREE.Object3D();
  const tint = new THREE.Color();
  for (let start = 0; start < track.data.totalLength; start += 400) {
    const matrices: THREE.Matrix4[] = [];
    const plant = (s: number, lat: number, lift: number, height: number) => {
      const p = track.sampleAtS(s);
      obj.position.set(p.centerX + lat * p.rx, p.elevationY - lat * Math.sin(p.bank) + lift, p.centerZ + lat * p.rz);
      obj.scale.set(height * (0.85 + rng() * 0.32), height, 1);
      obj.rotation.y = Math.PI * rng();
      for (let k = 0; k < 2; k++) {
        obj.updateMatrix();
        matrices.push(obj.matrix.clone());
        obj.rotation.y += Math.PI / 2;
      }
    };
    for (let s = start + 3; s < Math.min(start + 400, track.data.totalLength); s += 5 + 5 * rng()) {
      if (bridges.some(([b]) => Math.abs(s - b) < 8)) continue;
      const slope = s >= 2391 && s <= 6310;
      // Leave gaps for the Wong Tai Sin shopping frontage and the railway.
      if (slope) {
        plant(s, -20 - rng() * 4, 6, 9 + rng() * 9);
        plant(s, -30 - rng() * 17, 12, 12 + rng() * 13);
        plant(s, -58 - rng() * 22, 28, 15 + rng() * 12);
      } else if ((s < 6380 || s > 6810) && rng() < 0.85) {
        plant(s, -14.5 - rng() * 3, -1, 8 + rng() * 7);
      }
      if (s < 9300 && rng() < (slope ? 0.22 : 0.78)) plant(s, 27 + rng() * 4, -3, 9 + rng() * 9);
    }
    const stand = new THREE.InstancedMesh(geometry, material, matrices.length);
    matrices.forEach((matrix, i) => {
      stand.setMatrixAt(i, matrix);
      if (i % 2 === 0) tint.setRGB(0.6 + rng() * 0.45, 0.58 + rng() * 0.4, 0.56 + rng() * 0.35);
      stand.setColorAt(i, tint);
    });
    trees.add(stand);
  }
  return { trees, setDay: (day: boolean) => material.color.setHex(day ? 0xe5efee : 0x343f59) };
}

function signTexture(en: string, zh: string) {
  return paint(768, 192, ctx => {
    ctx.fillStyle = '#064a96';
    ctx.fillRect(0, 0, 768, 192);
    ctx.fillStyle = ctx.strokeStyle = '#f1f5f8';
    ctx.lineWidth = 5;
    ctx.strokeRect(4, 4, 760, 184);
    ctx.textAlign = 'center';
    ctx.font = 'bold 63px Arial, sans-serif';
    ctx.fillText(en, 434, 78, 592);
    ctx.font = 'bold 73px "Noto Sans CJK HK", "PingFang HK", sans-serif';
    ctx.fillText(zh, 434, 158, 600);
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(79, 149);
    ctx.lineTo(79, 43);
    ctx.moveTo(38, 88);
    ctx.lineTo(79, 43);
    ctx.lineTo(120, 88);
    ctx.stroke();
  });
}

/** Covered footways, district signs and the street-level retail edge at Wong Tai Sin. */
export function roadsideStructures(track: TougeTrack) {
  const root = new THREE.Group();
  root.name = 'Route7_Frontages';
  const frames: THREE.Matrix4[] = [];
  const box = new THREE.Object3D();
  const panel = new THREE.PlaneGeometry(1, 1);
  for (const [s, en, zh] of bridges) {
    const p = track.sampleAtS(s);
    const yaw = -Math.atan2(p.fx, -p.fz);
    const frame = (lat: number, h: number, w: number, height: number, tilt = 0) => {
      box.position.set(p.centerX + lat*p.rx - 1.84*p.fx, p.elevationY + h, p.centerZ + lat*p.rz - 1.84*p.fz);
      box.rotation.set(0, yaw, tilt, 'YXZ');
      box.scale.set(w, height, 0.17);
      box.updateMatrix();
      frames.push(box.matrix.clone());
    };
    for (let k = 0; k < 16; k++) {
      frame(-8.9 + k * 2, 7.73, 0.15, 2.55);
      frame(-7.9 + k * 2, 7.73, 0.12, 3.1, k % 2 ? 0.70 : -0.70);
    }
    frame(6.7, 7.04, 32.8, 0.11);
    if (!en) continue;
    const map = signTexture(en, zh);
    const sign = new THREE.Mesh(panel, new THREE.MeshLambertMaterial({
      map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.53,
    }));
    sign.position.set(p.centerX - 2.12*p.fx, p.elevationY + 7.42, p.centerZ - 2.12*p.fz);
    sign.rotation.y = yaw;
    sign.scale.set(7.8, 1.95, 1);
    root.add(sign);
  }
  const truss = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial({color: 0xcdd7d8}), frames.length);
  frames.forEach((matrix, i) => truss.setMatrixAt(i, matrix));
  root.add(truss);

  const mall = paint(2048, 512, ctx => {
    ctx.fillStyle = '#646165';
    ctx.fillRect(0, 0, 2048, 512);
    for (let i = 0; i < 24; i++) {
      const x = i * 86;
      ctx.fillStyle = '#293944';
      ctx.fillRect(x, 0, 79, 186);
      ctx.fillStyle = '#8eabb5';
      ctx.fillRect(x + 2, 2, 73, 94);
      ctx.fillStyle = '#223345';
      ctx.fillRect(x, 260, 79, 252);
      ctx.fillStyle = '#f7cc8e';
      ctx.fillRect(x + 2, 284, 74, 17);
      ctx.fillStyle = '#d5d2c9';
      ctx.fillRect(x, 118, 79, 40);
    }
    ctx.fillStyle = '#ab3028';
    ctx.fillRect(0, 180, 2048, 106);
    ctx.fillStyle = '#fff1d7';
    ctx.textAlign = 'center';
    ctx.font = 'bold 68px "Noto Sans CJK HK", sans-serif';
    ctx.fillText('黃 大 仙 中 心     TEMPLE MALL', 1024, 255);
  });
  const shop = new THREE.MeshLambertMaterial({map: mall, emissive: 0xffcfab, emissiveMap: mall, emissiveIntensity: 0.32});
  const arcade = new THREE.InstancedMesh(new THREE.BoxGeometry(), shop, 4);
  for (let i = 0; i < 4; i++) {
    const p = track.sampleAtS(6610 + i * 40);
    box.rotation.set(0, -Math.atan2(p.fx, -p.fz) + Math.PI/2, 0);
    box.scale.set(40.5, 13, 9);
    box.position.set(p.centerX - 20*p.rx, p.elevationY + 4.3, p.centerZ - 20*p.rz);
    box.updateMatrix();
    arcade.setMatrixAt(i, box.matrix);
  }
  root.add(arcade);
  return root;
}
