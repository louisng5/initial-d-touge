import * as THREE from 'three';
import { TougeTrack } from '../../physics/track';

// Centre of each existing covered footbridge / flyover, in metres along the
// shipped spline. The last two bridges already carry a full-width gantry.
export const bridges = [
  [615, 'Mei Foo', '美孚'], [2114, 'Lai Chi Kok', '荔枝角'],
  [3198, 'Ching Cheung Road', '呈祥道'], [4840, 'Lung Cheung Road', '龍翔道'],
  [6310, 'Wong Tai Sin', '黃大仙'], [7115, 'Diamond Hill', '鑽石山'],
  [7942, 'Choi Hung', '彩虹'], [8635, 'Kowloon Bay', '九龍灣'],
  [11260, '', ''], [12183, '', ''],
] as const;
const flyovers = [1307, 4105, 5861, 8762, 11628];

export function randomStream(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function paint(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  draw(c.getContext('2d')!);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function asphalt() {
  // A 30 m repeat, five sets of broken lines. Arrows and slow warnings
  // are separate decals at actual approaches, never tiled across the road.
  const tex = paint(768, 1536, ctx => {
    const rng = randomStream(702);
    const img = ctx.createImageData(768, 1536);
    for (let x = 0; x < 768; x++) {
      const lateral = (x - 384) / 51.2;
      const rut = Math.abs(Math.abs(lateral - Math.round(lateral / 5) * 5) - 0.84);
      const edge = Math.max(0, Math.abs(lateral) - 6.4);
      const level = 101 - 12 * Math.exp(-7 * rut * rut) - 30 * edge + rng() * 4;
      for (let y = 0; y < 1536; y++) {
        const i = 4 * (768 * y + x);
        const value = level + 25 * (rng() - 0.5) + 7 * (rng() - 0.5);
        img.data[i] = value;
        img.data[i + 1] = value + 1;
        img.data[i + 2] = value + 3;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    ctx.fillStyle = '#e9e7df';
    ctx.fillRect(21, 0, 8, 1536);
    ctx.fillRect(739, 0, 8, 1536);
    for (const x of [252, 508]) {
      for (let i = 0; i < 5; i++) ctx.fillRect(x, 307.2 * i + 100, 8, 103);
    }
    ctx.fillStyle = '#101b2460';
    ctx.fillRect(3, 792, 252, 2);
    ctx.fillRect(464, 0, 1, 1536);
    for (let y = 60; y < 1536; y += 768) {
      ctx.fillRect(0, y, 10, 38);
      for (let i = 1; i < 38; i += 5) {
        ctx.fillStyle = '#181f25';
        ctx.fillRect(0, y + i, 9, 3);
      }
    }
  });
  tex.flipY = false;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.y = 0.5;
  return tex;
}

/** Bake shade and lamp falloff onto the exported banked road ribbons. */
export function surfaceLighting(road: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>, track: TougeTrack) {
  const { geometry, material } = road;
  const uv = geometry.getAttribute('uv');
  const day = new THREE.BufferAttribute(new Float32Array(uv.count * 3), 3);
  const night = new THREE.BufferAttribute(new Float32Array(uv.count * 3), 3);
  const poles = track.data.lamps.map(l => track.project(l.x, l.z).s);
  const clamp = THREE.MathUtils.clamp;
  for (let i = 0; i < uv.count; i++) {
    // Blender UV convention in build_hk_lungcheung.py: 15 m per unit,
    // reversed on the far carriageway. glTF inverts the vertical axis.
    const s = Math.abs(1 - uv.getY(i)) * 15;
    const u = uv.getX(i);
    let light = 1;
    for (const [centre] of bridges) {
      light = Math.min(light, 0.78 + 0.22 * clamp((Math.abs(s - centre - 3 * u) - 1.9) / 2, 0, 1));
    }
    for (const centre of flyovers) {
      light = Math.min(light, 0.72 + 0.28 * clamp((Math.abs(s - centre - 6 * u) - 5.6) / 2, 0, 1));
    }
    if (uv.getY(i) > 1) {
      // The arcades, the sound screens and the yellow truss cast deeper shade.
      const shops = clamp((78 - Math.abs(s - 7115)) / 8, 0, 1);
      const screen = clamp((320 - Math.abs(s - 5210)) / 5, 0, 1);
      const truss = clamp((6 - Math.abs(s - 7942 - 3 * u)) / 2, 0, 1);
      light *= 1 - 0.22 * Math.max(truss, shops * clamp(2 - 3 * u, 0, 1), screen * clamp(1 - 3 * u, 0, 1));
    }
    const mottling = 0.48 + 0.29 * Math.sin(s * 0.33 + 4 * u) + 0.21 * Math.sin(s * 0.68);
    const treeShade = Math.max(0, 1 - u * 3) * mottling;
    light *= 1 - treeShade * 0.25;
    day.setXYZ(i, light, light, 0.9 * light + 0.1);
    let nearest = Infinity;
    for (const p of poles) nearest = Math.min(nearest, Math.abs(s - p));
    const pool = Math.exp(-((nearest / 13) ** 2)) * (0.36 + 0.64 * u);
    night.setXYZ(i, 0.44 + pool * 3.8, 0.45 + pool * 1.62, 0.52 + pool * 0.24);
  }
  material.map = asphalt();
  material.vertexColors = true;
  return (isDay: boolean) => {
    geometry.setAttribute('color', isDay ? day : night);
    material.color.setHex(0xffffff);
  };
}

// Project a strip onto the actual road crown in short segments so it stays
// flush even over a crest. Offsets are relative to the lane centre.
export function markingGeometry(track: TougeTrack, centres: number[], length: number) {
  const xyz: number[] = [], uv: number[] = [], indices: number[] = [];
  const half = track.data.roadHalfWidth;
  for (const s of centres) {
    const rows = Math.ceil(length);
    for (let row = 0; row <= rows; row++) {
      const t = row / rows;
      const p = track.sampleAtS(s + (t - 0.5) * length);
      const base = xyz.length / 3;
      for (let col = 0; col <= 6; col++) {
        const lat = (col / 3 - 1) * half;
        const height = p.elevationY - lat * Math.sin(p.bank) + 0.025 * (1 - (lat / half) ** 2);
        xyz.push(p.centerX + lat * p.rx, height + 0.012, p.centerZ + lat * p.rz);
        uv.push(col / 6, t);
        const k = xyz.length / 3 - 1;
        if (row && k > base) indices.push(k - 8, k - 7, k, k - 8, k, k - 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function approachMarkings(
  track: TougeTrack, centres = bridges.map(([s]) => s - 45),
  lanes: [string, string][] = Array(3).fill(['SLOW', '慢駛']),
) {
  const tex = paint(1536, 1024, ctx => {
    ctx.fillStyle = '#efede3';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [lane, [en, zh]] of lanes.entries()) {
      const x = 256 + 512 * lane;
      ctx.save();
      ctx.translate(x, 0);
      ctx.scale(1, 1.8);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(66, 95);
      ctx.lineTo(16, 71);
      ctx.lineTo(16, 198);
      ctx.lineTo(-16, 198);
      ctx.lineTo(-16, 71);
      ctx.lineTo(-66, 95);
      ctx.closePath();
      ctx.fill();
      ctx.font = 'bold 118px sans-serif';
      ctx.fillText(en, 0, 349, 314);
      ctx.font = 'bold 139px "Noto Sans CJK HK", "PingFang HK", sans-serif';
      ctx.fillText(zh, 0, 494, 310);
      ctx.restore();
    }
  });
  const mat = new THREE.MeshLambertMaterial({
    map: tex, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
  });
  const mesh = new THREE.Mesh(markingGeometry(track, centres, 14), mat);
  mesh.name = 'Route7_Approaches';
  return mesh;
}

// Map the untextured concrete strips in road coordinates. One panel per 4 m
// keeps the seams upright even through the steep sections of Ching Cheung Rd.
export function castConcrete(mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>, track: TougeTrack) {
  const pos = mesh.geometry.getAttribute('position');
  const uv = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
  let hint = -1;
  for (let i = 0; i < pos.count; i++) {
    const p = track.project(pos.getX(i), pos.getZ(i), hint);
    hint = p.index;
    uv.setXY(i, p.s / 4, THREE.MathUtils.clamp(pos.getY(i) - p.elevationY, 0, 1));
  }
  const map = paint(512, 128, ctx => {
    const rng = randomStream(7);
    const img = ctx.createImageData(512, 128);
    for (let x = 0; x < 512; x++) {
      const stain = rng() * 13;
      for (let y = 0; y < 128; y++) {
        const i = 4 * (y * 512 + x);
        const seam = Math.min(1, x / 4, (511 - x) / 4);
        const level = (225 - 0.35 * y - 45 * (y / 128) ** 6 + (rng() - 0.5) * 33 - stain) * (0.45 + 0.55 * seam);
        img.data[i] = level;
        img.data[i + 1] = level - 3;
        img.data[i + 2] = level - 12;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    ctx.fillStyle = '#3b393669';
    for (const x of [42, 470]) for (const y of [36, 92]) {
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.fillStyle = '#fff5d4';
    ctx.fillRect(14, 15, 14, 8);
    ctx.fillStyle = '#df9f21';
    ctx.fillRect(15, 16, 12, 6);
  });
  map.wrapS = THREE.RepeatWrapping;
  mesh.geometry.setAttribute('uv', uv);
  mesh.material.map = map;
}
