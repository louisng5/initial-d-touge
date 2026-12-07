import * as THREE from 'three';
import { WheelState } from '../physics/types';

interface SmokeParticle {
  alive: boolean;
  age: number;
  maxAge: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  opacity: number;
}

interface SparkParticle {
  alive: boolean;
  age: number;
  maxAge: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

/**
 * Drift & Crash VFX system:
 * - Volumetric pooled tire smoke clouds scaled by real Pacejka slip & tire heat
 * - Persistent dark rubber skid marks laid cleanly onto the tarmac
 * - High-RPM exhaust backfire flame flash
 * - Bright orange-gold metallic crash sparks bursting on guardrail / car collisions!
 */
export class DriftVFX {
  private scene: THREE.Scene;

  // Smoke particle pool using InstancedMesh billboards / spheres for silky 60fps
  private readonly maxSmoke = 140;
  private smokePool: SmokeParticle[] = [];
  private smokeMesh: THREE.InstancedMesh;
  private smokeCursor = 0;
  private smokeSpawnAccum = 0;
  private activeSmokeCount = 0;
  private smokeDirty = false;
  private dummy = new THREE.Object3D();

  // Metallic crash spark pool (zero GPU upload when idle!)
  private readonly maxSparks = 90;
  private sparkPool: SparkParticle[] = [];
  private sparkMesh: THREE.InstancedMesh;
  private sparkCursor = 0;
  private activeSparkCount = 0;
  private sparkDirty = false;

  // Persistent skid mark quads ring buffer
  private readonly maxSkidQuads = 1200;
  private skidPositions: Float32Array;
  private skidGeometry: THREE.BufferGeometry;
  private skidQuadCursor = 0;
  private prevWheelPos: THREE.Vector3[] = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];
  private hasPrevWheel: boolean[] = [false, false, false, false];
  private curWheelScratch = new THREE.Vector3();

  // Exhaust backfire flame
  private flameMesh: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    // 1. Sleek, light translucent tire smoke wisps (low-poly icosahedron for high FPS!)
    const smokeGeo = new THREE.IcosahedronGeometry(0.18, 0);
    const smokeMat = new THREE.MeshLambertMaterial({
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    this.smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, this.maxSmoke);
    this.smokeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.smokeMesh.frustumCulled = false;

    for (let i = 0; i < this.maxSmoke; i++) {
      this.smokePool.push({
        alive: false,
        age: 0,
        maxAge: 1,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        size: 0.001,
        opacity: 0,
      });
      this.dummy.position.set(0, -999, 0);
      this.dummy.scale.setScalar(0.001);
      this.dummy.updateMatrix();
      this.smokeMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.scene.add(this.smokeMesh);

    // 2. Persistent Asphalt Skid Marks (2 triangles = 6 vertices per quad)
    this.skidPositions = new Float32Array(this.maxSkidQuads * 6 * 3);
    this.skidGeometry = new THREE.BufferGeometry();
    this.skidGeometry.setAttribute('position', new THREE.BufferAttribute(this.skidPositions, 3));
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x0b0b0d,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      side: THREE.DoubleSide,
    });
    const skidMesh = new THREE.Mesh(this.skidGeometry, skidMat);
    skidMesh.frustumCulled = false;
    this.scene.add(skidMesh);

    // 3. Exhaust Backfire Flame Cone
    const flameGeo = new THREE.ConeGeometry(0.085, 0.52, 8);
    flameGeo.rotateX(Math.PI * 0.5);
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0xff8822,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.flameMesh = new THREE.Mesh(flameGeo, flameMat);
    this.flameMesh.visible = false;
    this.scene.add(this.flameMesh);

    // 4. Metallic Crash Sparks (InstancedMesh streaks, idle-skipped for max FPS!)
    const sparkGeo = new THREE.BoxGeometry(0.055, 0.055, 0.42);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffb830,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, this.maxSparks);
    this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparkMesh.frustumCulled = false;
    this.dummy.position.set(0, -999, 0);
    this.dummy.scale.setScalar(0.001);
    this.dummy.updateMatrix();
    for (let i = 0; i < this.maxSparks; i++) {
      this.sparkPool.push({ alive: false, age: 0, maxAge: 0.4, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0 });
      this.sparkMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.scene.add(this.sparkMesh);
  }

  public clearSkidMarks() {
    this.skidPositions.fill(0);
    this.skidGeometry.attributes.position.needsUpdate = true;
    this.hasPrevWheel = [false, false, false, false];
    if (this.activeSmokeCount > 0 || this.smokeDirty) {
      this.dummy.position.set(0, -999, 0);
      this.dummy.scale.setScalar(0.001);
      this.dummy.updateMatrix();
      for (let i = 0; i < this.maxSmoke; i++) {
        this.smokePool[i].alive = false;
        this.smokeMesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.smokeMesh.instanceMatrix.needsUpdate = true;
      this.activeSmokeCount = 0;
      this.smokeDirty = false;
    }
  }

  public spawnSparksAt(x: number, y: number, z: number, intensity: number) {
    const toSpawn = Math.min(12, Math.max(3, Math.ceil(intensity * 10)));
    for (let s = 0; s < toSpawn; s++) {
      const sp = this.sparkPool[this.sparkCursor];
      this.sparkCursor = (this.sparkCursor + 1) % this.maxSparks;
      if (!sp.alive) this.activeSparkCount++;
      sp.alive = true;
      sp.age = 0;
      sp.maxAge = 0.28 + Math.random() * 0.38;
      sp.x = x + (Math.random() - 0.5) * 1.4;
      sp.y = y + Math.random() * 0.7;
      sp.z = z + (Math.random() - 0.5) * 2.0;
      const ang = Math.random() * Math.PI * 2;
      const spd = 4.5 + Math.random() * (8.0 + intensity * 9.0);
      sp.vx = Math.cos(ang) * spd;
      sp.vy = 2.8 + Math.random() * (5.5 + intensity * 6.0);
      sp.vz = Math.sin(ang) * spd;
      this.sparkDirty = true;
    }
  }

  public update(
    dt: number,
    wheels: WheelState[],
    carYaw: number,
    backfirePulse: number,
    exhaustWorldPos: THREE.Vector3 | null,
    sparkPulse = 0,
    carX = 0,
    carY = 0,
    carZ = 0,
    airHeight = 0
  ) {
    // 1. Spawn tire smoke & rubber skid marks for each skidding tire
    this.smokeSpawnAccum += dt;
    const spawnSmokeNow = this.smokeSpawnAccum >= 0.022;
    if (spawnSmokeNow) this.smokeSpawnAccum = 0;

    const rightX = Math.cos(carYaw);
    const rightZ = -Math.sin(carYaw);

    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      const contactY = w.worldY - 0.275;

      // Skid marks on tarmac (never emit while airborne or across large crash jumps!)
      if (airHeight < 0.12 && w.skidIntensity > 0.14 && w.loadFz > 350) {
        this.curWheelScratch.set(w.worldX, contactY + 0.03, w.worldZ);
        if (this.hasPrevWheel[i]) {
          const prev = this.prevWheelPos[i];
          const distSq = prev.distanceToSquared(this.curWheelScratch);
          const dy = Math.abs(this.curWheelScratch.y - prev.y);
          if (distSq > 0.0196 && distSq < 2.25 && dy < 0.22) {
            this.addSkidQuad(prev, this.curWheelScratch, rightX, rightZ, 0.105);
            prev.copy(this.curWheelScratch);
          } else if (distSq >= 2.25 || dy >= 0.22) {
            prev.copy(this.curWheelScratch);
          }
        } else {
          this.prevWheelPos[i].copy(this.curWheelScratch);
          this.hasPrevWheel[i] = true;
        }
      } else {
        this.hasPrevWheel[i] = false;
      }

      // Smoke puffs (only when genuinely drifting/spinning tires, crisp touge wisps)
      if (spawnSmokeNow && w.skidIntensity > 0.24 && w.loadFz > 300) {
        const p = this.smokePool[this.smokeCursor];
        this.smokeCursor = (this.smokeCursor + 1) % this.maxSmoke;
        if (!p.alive) this.activeSmokeCount++;
        const intensity = Math.min(1, w.skidIntensity * (0.65 + (w.tireTemp - 50) / 120));
        p.alive = true;
        p.age = 0;
        p.maxAge = 0.52 + intensity * 0.58;
        p.x = w.worldX + (Math.random() - 0.5) * 0.14;
        p.y = contactY + 0.08;
        p.z = w.worldZ + (Math.random() - 0.5) * 0.14;
        p.vx = (Math.random() - 0.5) * 0.85;
        p.vy = 0.45 + Math.random() * 0.6;
        p.vz = (Math.random() - 0.5) * 0.85;
        p.size = 0.26 + intensity * 0.34;
        p.opacity = intensity;
        this.smokeDirty = true;
      }
    }

    // Advance active smoke puffs ONLY when smoke exists (skips GPU buffer upload when idle!)
    if (this.activeSmokeCount > 0 || this.smokeDirty) {
      let aliveNow = 0;
      for (let i = 0; i < this.maxSmoke; i++) {
        const p = this.smokePool[i];
        if (!p.alive) continue;
        p.age += dt;
        if (p.age >= p.maxAge) {
          p.alive = false;
          this.dummy.position.set(0, -999, 0);
          this.dummy.scale.setScalar(0.001);
          this.dummy.updateMatrix();
          this.smokeMesh.setMatrixAt(i, this.dummy.matrix);
          continue;
        }
        aliveNow++;
        const life = p.age / p.maxAge;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.vy *= 0.96;

        // Expand early, shrink cleanly at end
        const scale = p.size * (0.55 + life * 1.75) * (1.0 - Math.max(0, (life - 0.65) / 0.35) * 0.85);
        this.dummy.position.set(p.x, p.y, p.z);
        this.dummy.rotation.set(life * 1.5, life * 2.1, 0);
        this.dummy.scale.setScalar(Math.max(0.01, scale));
        this.dummy.updateMatrix();
        this.smokeMesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.activeSmokeCount = aliveNow;
      this.smokeMesh.instanceMatrix.needsUpdate = true;
      this.smokeDirty = aliveNow > 0;
    }

    // 2. Exhaust backfire flame
    if (backfirePulse > 0.15 && exhaustWorldPos) {
      this.flameMesh.visible = true;
      this.flameMesh.position.copy(exhaustWorldPos);
      this.flameMesh.rotation.set(0, carYaw, 0);
      const s = 0.6 + backfirePulse * 0.9;
      this.flameMesh.scale.set(s, s, s * (0.9 + Math.random() * 0.5));
    } else {
      this.flameMesh.visible = false;
    }

    // 3. Metallic Crash Sparks burst on wall/car collisions!
    if (sparkPulse > 0.18) {
      const toSpawn = Math.min(10, Math.ceil(sparkPulse * 9));
      for (let s = 0; s < toSpawn; s++) {
        const sp = this.sparkPool[this.sparkCursor];
        this.sparkCursor = (this.sparkCursor + 1) % this.maxSparks;
        if (!sp.alive) this.activeSparkCount++;
        sp.alive = true;
        sp.age = 0;
        sp.maxAge = 0.28 + Math.random() * 0.36;
        sp.x = carX + (Math.random() - 0.5) * 1.4;
        sp.y = carY + 0.45 + Math.random() * 0.7;
        sp.z = carZ + (Math.random() - 0.5) * 2.2;
        const ang = Math.random() * Math.PI * 2;
        const spd = 4.5 + Math.random() * 11.5;
        sp.vx = Math.cos(ang) * spd;
        sp.vy = 2.8 + Math.random() * 7.5;
        sp.vz = Math.sin(ang) * spd;
        this.sparkDirty = true;
      }
    }

    if (this.activeSparkCount > 0 || this.sparkDirty) {
      let aliveNow = 0;
      for (let i = 0; i < this.maxSparks; i++) {
        const sp = this.sparkPool[i];
        if (!sp.alive) continue;
        sp.age += dt;
        if (sp.age >= sp.maxAge) {
          sp.alive = false;
          this.dummy.position.set(0, -999, 0);
          this.dummy.scale.setScalar(0.001);
          this.dummy.updateMatrix();
          this.sparkMesh.setMatrixAt(i, this.dummy.matrix);
          continue;
        }
        aliveNow++;
        sp.vy -= 18.0 * dt;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.z += sp.vz * dt;
        const life = sp.age / sp.maxAge;
        const sc = Math.max(0.15, 1.15 - life * 0.9);
        this.dummy.position.set(sp.x, sp.y, sp.z);
        this.dummy.rotation.set(0, Math.atan2(sp.vx, sp.vz), 0);
        this.dummy.scale.set(sc, sc, sc * 1.5);
        this.dummy.updateMatrix();
        this.sparkMesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.activeSparkCount = aliveNow;
      this.sparkMesh.instanceMatrix.needsUpdate = true;
      this.sparkDirty = aliveNow > 0;
    }
  }

  private addSkidQuad(
    a: THREE.Vector3,
    b: THREE.Vector3,
    rx: number,
    rz: number,
    halfW: number
  ) {
    const idx = this.skidQuadCursor * 18;
    this.skidQuadCursor = (this.skidQuadCursor + 1) % this.maxSkidQuads;

    const axL = a.x - rx * halfW;
    const azL = a.z - rz * halfW;
    const axR = a.x + rx * halfW;
    const azR = a.z + rz * halfW;

    const bxL = b.x - rx * halfW;
    const bzL = b.z - rz * halfW;
    const bxR = b.x + rx * halfW;
    const bzR = b.z + rz * halfW;

    const pos = this.skidPositions;
    // Triangle 1: aL, aR, bR
    pos[idx + 0] = axL; pos[idx + 1] = a.y; pos[idx + 2] = azL;
    pos[idx + 3] = axR; pos[idx + 4] = a.y; pos[idx + 5] = azR;
    pos[idx + 6] = bxR; pos[idx + 7] = b.y; pos[idx + 8] = bzR;
    // Triangle 2: aL, bR, bL
    pos[idx + 9] = axL; pos[idx + 10] = a.y; pos[idx + 11] = azL;
    pos[idx + 12] = bxR; pos[idx + 13] = b.y; pos[idx + 14] = bzR;
    pos[idx + 15] = bxL; pos[idx + 16] = b.y; pos[idx + 17] = bzL;

    this.skidGeometry.attributes.position.needsUpdate = true;
  }
}
