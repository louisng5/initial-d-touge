import * as THREE from 'three';
import { WestboundRoute7 } from '../../physics/route7';
import { approachMarkings, markingGeometry, paint } from './surface';

type Panel = [en: string, zh: string, route?: number, exit?: string];
interface Gantry {
  station: number;
  panels: Panel[];
  top?: Panel;
}

// Destinations in travel order. The stations are estimates on the shipped
// eastbound alignment, not surveyed gantry coordinates.
const signs: Gantry[] = [
  { station: 9571, panels: [['Choi Hung', '彩虹'], ['Wong Tai Sin', '黃大仙', 7]] },
  { station: 8638, panels: [['Sai Kung', '西貢', undefined, '8'], ['Wong Tai Sin & Kwai Chung', '黃大仙及葵涌', 7]] },
  // Frame 241, 14:39:17. Separate Sha Tin and Route 7 through panels.
  { station: 7968, panels: [['San Po Kong / Tsz Wan Shan', '新蒲崗及慈雲山', undefined, '9'],
    ['Sha Tin', '沙田', 2, '9'], ['Wong Tai Sin & Kwai Chung', '黃大仙及葵涌', 7]],
    top: ['Wong Tai Sin', '黃大仙', 7] },
  { station: 6313, panels: [['Sha Tin', '沙田', 1], ['Kwai Chung', '葵涌', 7]] },
  // Frames 390, 402, 436 and 488. Smaller boards sit over the left exit.
  { station: 4600, panels: [['Tai Po Road', '大埔道'], ['Lai Chi Kok & Kwai Chung', '荔枝角及葵涌', 7]],
    top: ['Shek Kip Mei', '石硤尾'] },
  { station: 4245, panels: [['Lai Chi Kok & Kwai Chung', '荔枝角及葵涌', 7]],
    top: ['Shek Kip Mei', '石硤尾', undefined, '13B'] },
  { station: 3315, panels: [['Kwai Chung', '葵涌', 7], ['Sha Tin via Tai Po Road', '沙田（經大埔道）']] },
  { station: 1885, panels: [['Tsing Yi', '青衣'], ['Kwai Chung', '葵涌', 7]], top: ['Lai Chi Kok', '荔枝角'] },
  { station: 1085, panels: [['Chek Lap Kok & Lantau', '赤鱲角及大嶼山'], ['Kwai Chung Container Port', '葵涌貨櫃碼頭'],
    ['Lai King / Kwai Chung', '荔景及葵涌', 5]], top: ['Sha Tin', '沙田'] },
];

function boardTexture(panels: Panel[], small = false) {
  // Render bilingual lettering at print resolution for oblique mip levels.
  const width = small ? 768 : 2048;
  return paint(width, 384, ctx => {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#004996';
    ctx.fillRect(0, 0, width, 384);
    const lanes = panels.length === 3 ? [0, 0.32, 0.57, 1] : panels.length === 2 ? [0, 0.38, 1] : [0, 1];
    panels.forEach(([en, zh, route, exit], i) => {
      const left = lanes[i] * width;
      const w = (lanes[i + 1] - lanes[i]) * width;
      const x = left + w / 2;
      ctx.strokeStyle = '#cee1ee';
      ctx.lineWidth = 6;
      ctx.strokeRect(left + 3, 3, w - 6, 378);
      ctx.fillStyle = '#fff';
      const lines = en.split(' / ');
      ctx.font = 'bold 79px Arial, sans-serif';
      lines.forEach((line, j) => ctx.fillText(line, x, lines.length === 1 ? 79 : 50 + j * 74, w - 58));
      ctx.font = 'bold 103px "Noto Sans CJK HK", "PingFang HK", sans-serif';
      ctx.fillText(zh, x, lines.length === 1 ? 196 : 222, w - 55);
      if (exit) {
        ctx.fillStyle = '#142236';
        ctx.fillRect(left + 12, 278, 132, 94);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 72px Arial';
        ctx.fillText(exit, left + 78, 329, 122);
      }
      for (const fraction of w > 970 ? [0.27, 0.74] : [0.5]) {
        ctx.save();
        ctx.translate(left + w * fraction, 317);
        ctx.fillStyle = 'white';
        if (small) ctx.rotate(3 * Math.PI / 4);
        ctx.fillRect(-14, -45, 28, 58);
        ctx.beginPath();
        ctx.moveTo(-47, 0);
        ctx.lineTo(0, 47);
        ctx.lineTo(47, 0);
        ctx.fill();
        ctx.restore();
        if (route) {
          const cx = left + w * fraction + 100;
          ctx.fillStyle = '#ffbe24';
          ctx.beginPath();
          ctx.roundRect(cx - 43, 273, 86, 90, [7, 7, 42, 42]);
          ctx.fill();
          ctx.fillStyle = '#111b29';
          ctx.font = 'bold 74px Arial';
          ctx.fillText(String(route), cx, 322);
        }
      }
    });
  });
}

export function westboundSigns(west: WestboundRoute7) {
  const root = new THREE.Group();
  root.name = 'Route7_WestboundSigns';
  const metal = new THREE.MeshLambertMaterial({ color: 0xb7b7ab });
  const backing = new THREE.MeshLambertMaterial({ color: 0x576470 });
  const cube = new THREE.BoxGeometry();
  const face = new THREE.PlaneGeometry();
  for (const { station, panels, top } of signs) {
    const p = west.sampleAtS(west.atStation(station));
    const gantry = new THREE.Group();
    gantry.position.set(p.centerX, p.elevationY, p.centerZ);
    gantry.rotation.y = -Math.atan2(p.fx, -p.fz);
    const box = (x: number, y: number, w: number, h: number, d: number, mat = metal) => {
      const part = new THREE.Mesh(cube, mat);
      part.position.set(x, y, 0);
      part.scale.set(w, h, d);
      gantry.add(part);
    };
    const onBridge = station === 8638 || station === 6313;
    if (!onBridge) {
      for (const x of [-6.36, 6.48]) box(x, 3.18, 0.26, 6.5, 0.42);
      box(0, 5.94, 13.2, 0.55, 0.75);
    }
    const board = (labels: Panel[], x: number, y: number, w: number, h: number, small: boolean) => {
      const map = boardTexture(labels, small);
      const plate = new THREE.Mesh(face, new THREE.MeshLambertMaterial({
        map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.44,
      }));
      plate.position.set(x, y, 0.44);
      plate.scale.set(w, h, 1);
      gantry.add(plate);
      box(x, y, w + 0.06, h + 0.06, 0.3, backing);
    };
    board(panels, 0, onBridge ? 7.45 : 7.25, 12.6, 2.45, false);
    if (top) {
      const x = station === 7968 ? 0 : -3.85;
      for (const dx of [-1.3, 1.3]) box(x + dx, 8.68, 0.12, 0.8, 0.16);
      board([top], x, 9.88, 4.55, 2.22, true);
    }
    root.add(gantry);
  }
  const finish = west.sampleAtS(west.data.finishS);
  const banner = paint(1536, 192, ctx => {
    ctx.fillStyle = '#111a27';
    ctx.fillRect(0, 0, 1536, 192);
    ctx.fillStyle = '#f43c32';
    ctx.fillRect(0, 172, 1536, 20);
    ctx.fillStyle = '#f6f6ee';
    ctx.font = 'italic bold 107px "Noto Sans CJK HK", "PingFang HK", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('葵涌   /   FINISH', 768, 126);
    for (const start of [0, 1296]) for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) {
      if ((i + j) % 2) ctx.fillRect(start + 40 * i, 43 * j, 40, 43);
    }
  });
  const gate = new THREE.Group();
  gate.position.set(finish.centerX, finish.elevationY, finish.centerZ);
  gate.rotation.y = -Math.atan2(finish.fx, -finish.fz);
  const fascia = new THREE.Mesh(face, new THREE.MeshBasicMaterial({map: banner}));
  fascia.scale.set(13.1, 1.65, 1);
  fascia.position.set(0, 6.65, 0.2);
  gate.add(fascia);
  for (const x of [-6.23, 6.23]) {
    const post = new THREE.Mesh(cube, metal);
    post.scale.set(0.24, 7.4, 0.32);
    post.position.set(x, 3.68, 0);
    gate.add(post);
  }
  root.add(gate);
  return root;
}

export function westboundMarkings(west: WestboundRoute7) {
  const root = new THREE.Group();
  const at = (s: number) => west.atStation(s);
  const kwai: [string, string] = ['KWAI CHUNG', '葵涌'];
  const sha: [string, string] = ['SHA TIN', '沙田'];
  root.add(
    approachMarkings(west, [7000, 6005, 4890, 3500, 2200, 660].map(at)),
    approachMarkings(west, [8670, 7992, 6344].map(at), [sha, sha, kwai]),
    approachMarkings(west, [4278, 1918].map(at), [['LAI CHI KOK', '荔枝角'], kwai, kwai]),
  );
  const finish = paint(1024, 128, ctx => {
    for (let i = 0; i < 32; i++) {
      for (let j = 0; j < 4; j++) {
        ctx.fillStyle = (i + j) % 2 ? '#faf7ed' : '#171e27';
        ctx.fillRect(i * 32, j * 32, 32, 32);
      }
    }
  });
  root.add(new THREE.Mesh(markingGeometry(west, [west.data.finishS], 1.4),
    new THREE.MeshLambertMaterial({map: finish, polygonOffset: true, polygonOffsetFactor: -1})));
  return root;
}

// The right bend in frame 488 has black-and-white chevrons on the outside.
// Reuse the signposts for the speed-limit pair on the Kowloon Bay approach.
export function roadsideSigns(west: WestboundRoute7) {
  const group = new THREE.Group();
  const bend = paint(256, 256, ctx => {
    ctx.fillStyle = '#101419';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 7;
    ctx.strokeRect(4, 4, 248, 248);
    ctx.lineWidth = 53;
    ctx.beginPath();
    ctx.moveTo(65, 21);
    ctx.lineTo(183, 128);
    ctx.lineTo(65, 235);
    ctx.stroke();
  });
  const limit = paint(256, 256, ctx => {
    ctx.fillStyle = 'white';
    ctx.strokeStyle = '#bd1423';
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.arc(128, 128, 114, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#111';
    ctx.textAlign = 'center';
    ctx.font = 'bold 147px Arial';
    ctx.fillText('70', 128, 178);
  });
  const marker = (points: [number, number][], map: THREE.Texture, h: number) => {
    const faces = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.2, 1.2),
      new THREE.MeshLambertMaterial({map, alphaTest: 0.5, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.4}), points.length);
    const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, h, 0.07),
      new THREE.MeshLambertMaterial({color: 0x96999b}), points.length);
    const obj = new THREE.Object3D();
    points.forEach(([s, lat], i) => {
      const p = west.sampleAtS(west.atStation(s));
      obj.rotation.y = -Math.atan2(p.fx, -p.fz);
      obj.position.set(p.centerX + lat*p.rx, p.elevationY + h/2, p.centerZ + lat*p.rz);
      obj.updateMatrix();
      posts.setMatrixAt(i, obj.matrix);
      obj.position.y += h/2;
      obj.translateZ(0.06);
      obj.updateMatrix();
      faces.setMatrixAt(i, obj.matrix);
    });
    group.add(posts, faces);
  };
  marker(Array.from({length: 8}, (_, i) => [1802 - 15*i, -6.45]), bend, 1.72);
  marker([[9460, -6.38], [9460, 6.5]], limit, 3.05);
  return group;
}
