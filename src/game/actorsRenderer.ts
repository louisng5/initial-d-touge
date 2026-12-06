import * as THREE from 'three';
import { RivalProfile } from './modes';
import { TimeOfDay } from './sceneManager';
import { NpcCarState, NpcCarStyle, RivalState, TougeActorsManager } from './trafficAndRival';

interface RivalRig {
  root: THREE.Group;
  brakeMat: THREE.MeshLambertMaterial;
  wheels: THREE.Object3D[];
  marker: THREE.Object3D;
  beams: THREE.Object3D[];
}

interface NpcRig {
  id: number;
  root: THREE.Group;
  wheels: THREE.Object3D[];
  beams: THREE.Object3D[];
}

/**
 * High-FPS 3D Renderer for JDM Rivals, Japanese Expressways Trucks/Vans, and Hong Kong Red Taxis /
 * Minibuses / KMB Double-Decker Buses!
 *
 * Optimizations:
 * - Fast shared MeshLambertMaterial (zero per-car PBR shader overhead!)
 * - Distance culling (> 285m hidden -> only ~8-12 NPCs rendered per frame even with 42 active!)
 * - Single combined wheel geometry per wheel + wheel-spin culling beyond 75m
 * - Zero dynamic PointLights in Daytime!
 */
export class TougeActorsRenderer {
  private group = new THREE.Group();
  private rivalRig: RivalRig | null = null;
  private npcRigs = new Map<number, NpcRig>();
  private timeOfDay: TimeOfDay = 'day';

  private wheelGeo = new THREE.CylinderGeometry(0.29, 0.29, 0.23, 8);
  private colorMatCache = new Map<number, THREE.MeshLambertMaterial>();

  private tireMat = new THREE.MeshLambertMaterial({ color: 0x161920 });
  private glassMat = new THREE.MeshLambertMaterial({ color: 0x18263b });
  private headlightMat = new THREE.MeshBasicMaterial({ color: 0xfff8e7 });
  private tailMat = new THREE.MeshBasicMaterial({ color: 0xff2626 });
  private silverRoofMat = new THREE.MeshLambertMaterial({ color: 0xe2e8f0 });
  private taxiSignMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  private busWinMat = new THREE.MeshLambertMaterial({ color: 0x3b4e68, emissive: 0xffd27a, emissiveIntensity: 0.25 });
  private amberLedMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  private kmbStripeMat = new THREE.MeshLambertMaterial({ color: 0xb91c1c });
  private truckCabMat = new THREE.MeshLambertMaterial({ color: 0x3b485c });
  private beamMat = new THREE.MeshBasicMaterial({
    color: 0xfff4d6,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  constructor(scene: THREE.Scene) {
    this.wheelGeo.rotateZ(Math.PI / 2);
    scene.add(this.group);
  }

  private getBodyMat(colorHex: number): THREE.MeshLambertMaterial {
    let mat = this.colorMatCache.get(colorHex);
    if (!mat) {
      mat = new THREE.MeshLambertMaterial({ color: colorHex });
      this.colorMatCache.set(colorHex, mat);
    }
    return mat;
  }

  public setTimeOfDay(mode: TimeOfDay) {
    this.timeOfDay = mode;
    const isNight = mode === 'night';
    this.busWinMat.emissiveIntensity = isNight ? 1.4 : 0.08;
    if (this.rivalRig) {
      for (const b of this.rivalRig.beams) b.visible = isNight;
    }
    for (const rig of this.npcRigs.values()) {
      for (const b of rig.beams) b.visible = isNight;
    }
  }

  public syncConfiguration(actors: TougeActorsManager) {
    this.clearMeshes();

    if (actors.rival) {
      this.rivalRig = this.buildRivalMesh(actors.rival.profile);
      this.group.add(this.rivalRig.root);
    }

    for (const npc of actors.npcs) {
      const rig = this.buildNpcMesh(npc);
      this.npcRigs.set(npc.id, rig);
      this.group.add(rig.root);
    }
    this.setTimeOfDay(this.timeOfDay);
  }

  private clearMeshes() {
    if (this.rivalRig) {
      this.group.remove(this.rivalRig.root);
      this.rivalRig = null;
    }
    for (const rig of this.npcRigs.values()) {
      this.group.remove(rig.root);
    }
    this.npcRigs.clear();
  }

  private addFourWheels(parent: THREE.Group, halfTrack: number, wheelBaseHalf: number): THREE.Object3D[] {
    const wheels: THREE.Object3D[] = [];
    const positions: [number, number][] = [
      [-halfTrack, -wheelBaseHalf],
      [halfTrack, -wheelBaseHalf],
      [-halfTrack, wheelBaseHalf],
      [halfTrack, wheelBaseHalf],
    ];
    for (const [wx, wz] of positions) {
      const wMesh = new THREE.Mesh(this.wheelGeo, this.tireMat);
      wMesh.position.set(wx, 0.29, wz);
      parent.add(wMesh);
      wheels.push(wMesh);
    }
    return wheels;
  }

  private buildRivalMesh(profile: RivalProfile): RivalRig {
    const root = new THREE.Group();
    const bodyMat = this.getBodyMat(profile.bodyColor);
    const trimMat = this.getBodyMat(profile.accentColor);
    const brakeMat = new THREE.MeshLambertMaterial({
      color: 0xff2626,
      emissive: 0xff1616,
      emissiveIntensity: 1.5,
    });

    const lower = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.56, 4.24), bodyMat);
    lower.position.set(0, 0.54, 0);
    root.add(lower);

    const skirt = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.16, 4.30), trimMat);
    skirt.position.set(0, 0.28, 0);
    root.add(skirt);

    const cabinLen = profile.style === 'hatch' ? 2.15 : profile.style === 'sedan' ? 2.0 : 1.72;
    const cabinZ = profile.style === 'hatch' ? 0.38 : 0.26;
    const cabinH = profile.style === 'hatch' ? 0.48 : 0.44;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.46, cabinH, cabinLen), this.glassMat);
    cabin.position.set(0, 0.98, cabinZ);
    root.add(cabin);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.40, 0.08, cabinLen * 0.78), bodyMat);
    roof.position.set(0, 0.98 + cabinH * 0.5 + 0.02, cabinZ + 0.04);
    root.add(roof);

    const wingY = profile.style === 'hatch' ? 1.24 : 0.98;
    const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.06, 0.26), trimMat);
    wingBlade.position.set(0, wingY, 1.92);
    root.add(wingBlade);

    const beams: THREE.Object3D[] = [];
    for (const sx of [-0.58, 0.58]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.08), this.headlightMat);
      hl.position.set(sx, 0.62, -2.12);
      root.add(hl);

      const beam = new THREE.Mesh(new THREE.ConeGeometry(1.5, 11.0, 6, 1, true), this.beamMat);
      beam.rotation.x = Math.PI / 2;
      beam.position.set(sx, 0.55, -7.6);
      beam.visible = this.timeOfDay === 'night';
      root.add(beam);
      beams.push(beam);
    }

    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.17, 0.08), brakeMat);
    tailBar.position.set(0, 0.64, 2.13);
    root.add(tailBar);

    const marker = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.24, 0),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 })
    );
    marker.position.set(0, 2.05, 0);
    root.add(marker);

    const wheels = this.addFourWheels(root, 0.78, 1.28);
    return { root, brakeMat, wheels, marker, beams };
  }

  private buildNpcMesh(npc: NpcCarState): NpcRig {
    const root = new THREE.Group();
    const bodyMat = this.getBodyMat(npc.color);

    const style: NpcCarStyle = npc.style;
    const isHkBus = style === 'hk-bus';
    const isHkMinibus = style === 'hk-minibus';
    const isHkTaxi = style === 'hk-taxi';
    const isTruck = style === 'box-truck';
    const isVan = style === 'kei-van';
    const isHatch = style === 'hatch';
    const w = npc.halfWidth * 2.0;
    const l = npc.halfLength * 2.0;

    if (isHkBus) {
      // Iconic Hong Kong KMB Champagne-Gold Double-Decker Bus (九巴雙層巴士!)
      const busBody = new THREE.Mesh(new THREE.BoxGeometry(w, 3.55, l), bodyMat);
      busBody.position.set(0, 2.15, 0);
      root.add(busBody);

      const midStripe = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.24, l + 0.02), this.kmbStripeMat);
      midStripe.position.set(0, 2.22, 0);
      root.add(midStripe);

      for (const wy of [1.48, 3.18]) {
        const sideWin = new THREE.Mesh(new THREE.BoxGeometry(w + 0.05, 0.72, l * 0.88), this.busWinMat);
        sideWin.position.set(0, wy, 0);
        root.add(sideWin);
      }
      const led = new THREE.Mesh(new THREE.BoxGeometry(w * 0.65, 0.24, 0.08), this.amberLedMat);
      led.position.set(0, 2.38, -l * 0.5 - 0.02);
      root.add(led);
    } else if (isHkMinibus) {
      // Iconic Hong Kong 16-Seat Minibus (紅頂／綠頂小巴)
      const lower = new THREE.Mesh(new THREE.BoxGeometry(w, 1.38, l), bodyMat);
      lower.position.set(0, 1.0, 0);
      root.add(lower);

      const roofMat = this.getBodyMat(npc.id % 2 === 0 ? 0x15803d : 0xdc2626);
      const topBand = new THREE.Mesh(new THREE.BoxGeometry(w + 0.03, 0.34, l + 0.02), roofMat);
      topBand.position.set(0, 1.84, 0);
      root.add(topBand);

      const winBand = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.52, l * 0.84), this.glassMat);
      winBand.position.set(0, 1.32, 0);
      root.add(winBand);
    } else if (isHkTaxi) {
      // Iconic Hong Kong Red Urban Taxi (香港紅的士)
      const lower = new THREE.Mesh(new THREE.BoxGeometry(w, 0.56, l), bodyMat);
      lower.position.set(0, 0.54, 0);
      root.add(lower);

      const cab = new THREE.Mesh(new THREE.BoxGeometry(w * 0.85, 0.48, l * 0.50), this.glassMat);
      cab.position.set(0, 0.98, 0.14);
      root.add(cab);

      const roof = new THREE.Mesh(new THREE.BoxGeometry(w * 0.84, 0.12, l * 0.48), this.silverRoofMat);
      roof.position.set(0, 1.25, 0.14);
      root.add(roof);

      const sign = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.16), this.taxiSignMat);
      sign.position.set(0, 1.38, -0.05);
      root.add(sign);
    } else if (isTruck) {
      const cab = new THREE.Mesh(new THREE.BoxGeometry(w * 0.94, 1.48, l * 0.28), this.truckCabMat);
      cab.position.set(0, 1.05, -l * 0.36);
      root.add(cab);

      const cargo = new THREE.Mesh(new THREE.BoxGeometry(w, 2.05, l * 0.72), bodyMat);
      cargo.position.set(0, 1.46, l * 0.14);
      root.add(cargo);
    } else if (isVan) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(w, 1.32, l), bodyMat);
      box.position.set(0, 0.94, 0);
      root.add(box);
      const windshield = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 0.50, 0.10), this.glassMat);
      windshield.position.set(0, 1.18, -l * 0.5 + 0.02);
      root.add(windshield);
    } else {
      const lower = new THREE.Mesh(new THREE.BoxGeometry(w, 0.56, l), bodyMat);
      lower.position.set(0, 0.54, 0);
      root.add(lower);

      const cabLen = isHatch ? l * 0.56 : l * 0.48;
      const cabZ = isHatch ? 0.32 : 0.16;
      const cab = new THREE.Mesh(new THREE.BoxGeometry(w * 0.84, 0.46, cabLen), this.glassMat);
      cab.position.set(0, 0.98, cabZ);
      root.add(cab);

      const roof = new THREE.Mesh(new THREE.BoxGeometry(w * 0.80, 0.08, cabLen * 0.82), bodyMat);
      roof.position.set(0, 1.23, cabZ);
      root.add(roof);
    }

    // Combined front headlight bar & rear taillight bar (2 meshes total instead of 4!)
    const hlBar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.78, 0.14, 0.08), this.headlightMat);
    hlBar.position.set(0, 0.62, -l * 0.5 - 0.02);
    root.add(hlBar);

    const tlBar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.78, 0.16, 0.08), this.tailMat);
    tlBar.position.set(0, 0.66, l * 0.5 + 0.02);
    root.add(tlBar);

    const beams: THREE.Object3D[] = [];
    if (npc.direction === -1) {
      const beam = new THREE.Mesh(new THREE.ConeGeometry(2.1, 14.0, 6, 1, true), this.beamMat);
      beam.rotation.x = Math.PI / 2;
      beam.position.set(0, 0.58, -l * 0.5 - 7.0);
      beam.visible = this.timeOfDay === 'night';
      root.add(beam);
      beams.push(beam);
    }

    const wheels = this.addFourWheels(root, w * 0.45, l * 0.30);
    return { id: npc.id, root, wheels, beams };
  }

  public update(actors: TougeActorsManager, playerX: number, playerZ: number, timeSec: number) {
    // 1. Update Rival 3D pose
    if (actors.rival && this.rivalRig) {
      const r: RivalState = actors.rival;
      this.rivalRig.root.position.set(r.x, r.y, r.z);
      this.rivalRig.root.rotation.order = 'YXZ';
      this.rivalRig.root.rotation.set(r.pitch, r.yaw, r.roll);
      for (const w of this.rivalRig.wheels) {
        w.rotation.x = -r.wheelSpin;
      }
      this.rivalRig.brakeMat.emissiveIntensity = r.braking ? 6.5 : 1.2;
      this.rivalRig.marker.position.y = 2.02 + Math.sin(timeSec * 5.0) * 0.14;
      this.rivalRig.marker.rotation.y = timeSec * 2.4;
    }

    // 2. Update NPC 3D poses with aggressive 285m distance culling (keeps 42 NPCs silky 60-120fps!)
    const cullDistSq = 285 * 285;
    const wheelDistSq = 75 * 75;
    for (const npc of actors.npcs) {
      const rig = this.npcRigs.get(npc.id);
      if (!rig) continue;
      const dx = npc.x - playerX;
      const dz = npc.z - playerZ;
      const d2 = dx * dx + dz * dz;

      if (d2 > cullDistSq) {
        rig.root.visible = false;
        continue;
      }
      rig.root.visible = true;
      rig.root.position.set(npc.x, npc.y, npc.z);
      rig.root.rotation.order = 'YXZ';
      rig.root.rotation.set(npc.pitch, npc.yaw, npc.roll);
      if (d2 < wheelDistSq) {
        for (const w of rig.wheels) {
          w.rotation.x = -npc.wheelSpin;
        }
      }
    }
  }
}
