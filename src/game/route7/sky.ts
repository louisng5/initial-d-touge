import * as THREE from 'three';
import { TougeTrack } from '../../physics/track';
import { paint } from './surface';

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
