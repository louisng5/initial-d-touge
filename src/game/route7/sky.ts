import * as THREE from 'three';
import { TougeTrack } from '../../physics/track';
import { paint, randomStream } from './surface';

// The sky can be seen through gaps in the real 3D skyline. Keep the horizon
// continuous, without a second row of towers painted onto the sky dome.
export function coastalSky() {
  const random = randomStream(2024);
  const grid = Float32Array.from({ length: 256 * 256 }, random);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const mix = THREE.MathUtils.lerp;
  function noise(x: number, y: number, repeat: number) {
    const a = Math.floor(x), b = Math.floor(y);
    const u = smooth(x - a), v = smooth(y - b);
    const left = a % repeat, right = (a + 1) % repeat;
    const top = 256 * (b & 255), bottom = 256 * ((b + 1) & 255);
    return mix(mix(grid[top + left], grid[top + right], u), mix(grid[bottom + left], grid[bottom + right], u), v);
  }
  return paint(2048, 1024, ctx => {
    const image = ctx.createImageData(2048, 1024);
    for (let y = 0; y < 1024; y++) {
      const haze = Math.min(1, (y / 510) ** 3);
      for (let x = 0; x < 2048; x++) {
        let cloud = 0;
        if (y < 510) {
          for (let k = 1; k <= 16; k *= 2) {
            cloud += noise(x * k / 128, y * k / 44, 16 * k) / (2 * k);
          }
          cloud = THREE.MathUtils.smoothstep(cloud, 0.46, 0.72) * Math.min(1, (510 - y) / 65);
        }
        const i = 4 * (y * 2048 + x);
        image.data[i] = mix(21 + haze * 177, 252, cloud);
        image.data[i + 1] = mix(92 + haze * 131, 251, cloud);
        image.data[i + 2] = mix(176 + haze * 69, 248, cloud);
        image.data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  });
}

export function lampHalos(track: TougeTrack) {
  const centres: number[] = [];
  for (const {x, y, z} of track.data.lamps) {
    const p = track.project(x, z);
    centres.push(x, y - 0.05, z, x + 4.3 * p.rx, y - 0.05, z + 4.3 * p.rz);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(centres, 3));
  const map = paint(128, 128, ctx => {
    const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    glow.addColorStop(0, '#fff5ca');
    glow.addColorStop(0.15, '#ffbd6190');
    glow.addColorStop(0.47, '#ff8a202e');
    glow.addColorStop(1, '#ff880000');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 128, 128);
  });
  const material = new THREE.PointsMaterial({
    map, size: 4.5, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
  });
  const lamps = new THREE.Points(geometry, material);
  lamps.name = 'Route7_LampHalos';
  return lamps;
}
