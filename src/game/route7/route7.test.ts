import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { TougeTrack } from '../../physics/track';
import { bridges, markingGeometry } from './surface';
import { indexCorridor } from './visibility';

const track = new TougeTrack(JSON.parse(readFileSync('public/data/track_lungcheung.json', 'utf8')));

describe('Route 7 rendering', () => {
  it('keeps the approach markings on the banked road throughout the course', () => {
    const centres = bridges.map(([s]) => s - 45);
    const g = markingGeometry(track, centres, 14);
    const positions = g.getAttribute('position');
    expect(positions.count).toBe(centres.length * 15 * 7);
    let maxError = 0;
    for (let i = 0; i < positions.count; i++) {
      const p = track.project(positions.getX(i), positions.getZ(i));
      const crown = 0.025 * (1 - (p.lateralOffset / 7.5) ** 2);
      const clearance = positions.getY(i) - p.elevationY - crown;
      maxError = Math.max(maxError, Math.abs(clearance - 0.012));
    }
    expect(maxError).toBeLessThan(0.01);
  });

  it('retains nearby triangles when the camera jumps between route sections', () => {
    const strip = new THREE.PlaneGeometry(15, 12600, 1, 2000).rotateX(-Math.PI / 2);
    const road = new THREE.Mesh(strip);
    const camera = new THREE.PerspectiveCamera();
    const pos = strip.getAttribute('position');
    indexCorridor(road);
    const indices = strip.index!;
    for (const z of [6290, -5250, 1000, -6290]) {
      camera.position.z = z;
      road.onBeforeRender({} as THREE.WebGLRenderer, new THREE.Scene(), camera, strip, road.material, null!);
      const { start, count } = strip.drawRange;
      const vertices = new Set(indices.array.slice(start, start + count));
      expect(count).toBeLessThan(indices.count / 2);
      expect(count % 3).toBe(0);
      for (let i = 0; i < pos.count; i++) {
        if (Math.abs(pos.getZ(i) - z) < 1650) expect(vertices.has(i)).toBe(true);
      }
    }
  });
});
