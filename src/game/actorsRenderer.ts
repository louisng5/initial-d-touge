import * as THREE from 'three';
import { RivalProfile } from './modes';
import { NpcCarState, NpcCarStyle, RivalState, TougeActorsManager } from './trafficAndRival';

interface RivalRig {
  root: THREE.Group;
  brakeMat: THREE.MeshStandardMaterial;
  wheels: THREE.Object3D[];
  marker: THREE.Object3D;
  headlightGlow: THREE.PointLight;
  tailGlow: THREE.PointLight;
}

interface NpcRig {
  id: number;
  root: THREE.Group;
  wheels: THREE.Object3D[];
}

/**
 * Renders 3D JDM Rival cars (FD3S, FC3S, Evo III, R32, Sil80, EK9, 86 Coupe)
 * and Japanese Touge NPC Traffic (Kei Van, 90s Sedan, Hatchback) with glowing headlights,
 * dynamic braking taillights, and pooled oncoming headlight illumination!
 */
export class TougeActorsRenderer {
  private group = new THREE.Group();
  private rivalRig: RivalRig | null = null;
  private npcRigs = new Map<number, NpcRig>();

  // Pooled dynamic oncoming NPC headlight PointLights (2 nearest oncoming cars light up the dark road!)
  private oncomingLights: THREE.PointLight[] = [];

  private wheelGeo = new THREE.CylinderGeometry(0.29, 0.29, 0.23, 12);
  private rimGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.245, 8);
  private tireMat = new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.88 });
  private rimMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, metalness: 0.8, roughness: 0.28 });
  private glassMat = new THREE.MeshStandardMaterial({
    color: 0x0b1220,
    metalness: 0.7,
    roughness: 0.12,
  });
  private headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfff8e7,
    emissive: 0xfff2cc,
    emissiveIntensity: 5.5,
  });
  private tailMat = new THREE.MeshStandardMaterial({
    color: 0xff2222,
    emissive: 0xff1111,
    emissiveIntensity: 2.6,
  });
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
    this.rimGeo.rotateZ(Math.PI / 2);

    for (let i = 0; i < 2; i++) {
      const pl = new THREE.PointLight(0xfff1d6, 30, 36, 1.5);
      pl.position.set(0, -500, 0);
      this.group.add(pl);
      this.oncomingLights.push(pl);
    }

    scene.add(this.group);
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
    for (const pl of this.oncomingLights) {
      pl.position.set(0, -500, 0);
    }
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
      const wGroup = new THREE.Group();
      wGroup.position.set(wx, 0.29, wz);
      wGroup.add(new THREE.Mesh(this.wheelGeo, this.tireMat));
      wGroup.add(new THREE.Mesh(this.rimGeo, this.rimMat));
      parent.add(wGroup);
      wheels.push(wGroup);
    }
    return wheels;
  }

  private buildRivalMesh(profile: RivalProfile): RivalRig {
    const root = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: profile.bodyColor,
      metalness: 0.42,
      roughness: 0.28,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: profile.accentColor,
      metalness: 0.35,
      roughness: 0.45,
    });
    const brakeMat = new THREE.MeshStandardMaterial({
      color: 0xff2626,
      emissive: 0xff1616,
      emissiveIntensity: 2.8,
    });

    // Lower sleek JDM sport chassis (-Z is forward!)
    const lower = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.56, 4.24), bodyMat);
    lower.position.set(0, 0.54, 0);
    root.add(lower);

    // Lower dark sport lip / diffuser skirts
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.16, 4.30), trimMat);
    skirt.position.set(0, 0.28, 0);
    root.add(skirt);

    // Cabin / Greenhouse tailored to coupe / sedan / hatch
    const cabinLen = profile.style === 'hatch' ? 2.15 : profile.style === 'sedan' ? 2.0 : 1.72;
    const cabinZ = profile.style === 'hatch' ? 0.38 : 0.26;
    const cabinH = profile.style === 'hatch' ? 0.48 : 0.44;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.46, cabinH, cabinLen), this.glassMat);
    cabin.position.set(0, 0.98, cabinZ);
    root.add(cabin);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.40, 0.08, cabinLen * 0.78), bodyMat);
    roof.position.set(0, 0.98 + cabinH * 0.5 + 0.02, cabinZ + 0.04);
    root.add(roof);

    // Iconic JDM Rear Wing / Spoiler
    const wingY = profile.style === 'hatch' ? 1.24 : 0.98;
    const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.06, 0.26), trimMat);
    wingBlade.position.set(0, wingY, 1.92);
    root.add(wingBlade);
    if (profile.style !== 'hatch') {
      for (const sx of [-0.58, 0.58]) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.20, 0.14), trimMat);
        strut.position.set(sx, 0.88, 1.92);
        root.add(strut);
      }
    }

    // Dual Front Headlights + Subtle Forward Beam Cones
    for (const sx of [-0.58, 0.58]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.08), this.headlightMat);
      hl.position.set(sx, 0.62, -2.12);
      root.add(hl);

      const beam = new THREE.Mesh(new THREE.ConeGeometry(1.6, 12.0, 8, 1, true), this.beamMat);
      beam.rotation.x = Math.PI / 2;
      beam.position.set(sx, 0.55, -8.1);
      root.add(beam);
    }

    // Iconic Full-Width / Dual JDM Taillights (glow brighter when braking!)
    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.17, 0.08), brakeMat);
    tailBar.position.set(0, 0.64, 2.13);
    root.add(tailBar);

    // Floating subtle rival battle chevron marker above car
    const markerGeo = new THREE.OctahedronGeometry(0.24, 0);
    const markerMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xf59e0b,
      emissiveIntensity: 3.2,
    });
    const marker = new THREE.Mesh(markerGeo, markerMat);
    marker.position.set(0, 2.05, 0);
    root.add(marker);

    // Dynamic lights on the Rival car (casts real headlight & red taillight glow on night touge!)
    const headlightGlow = new THREE.PointLight(0xfff4d2, 26, 32, 1.5);
    headlightGlow.position.set(0, 0.85, -3.5);
    root.add(headlightGlow);

    const tailGlow = new THREE.PointLight(0xff2222, 6.5, 12, 1.5);
    tailGlow.position.set(0, 0.75, 2.6);
    root.add(tailGlow);

    const wheels = this.addFourWheels(root, 0.78, 1.28);
    return { root, brakeMat, wheels, marker, headlightGlow, tailGlow };
  }

  private buildNpcMesh(npc: NpcCarState): NpcRig {
    const root = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: npc.color,
      metalness: 0.28,
      roughness: 0.45,
    });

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
      const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(w, 1.85, l), bodyMat);
      lowerBody.position.set(0, 1.28, 0);
      root.add(lowerBody);

      const stripeMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.4 });
      const midStripe = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.24, l + 0.02), stripeMat);
      midStripe.position.set(0, 2.22, 0);
      root.add(midStripe);

      const upperBody = new THREE.Mesh(new THREE.BoxGeometry(w, 1.65, l), bodyMat);
      upperBody.position.set(0, 3.16, 0);
      root.add(upperBody);

      // Glowing illuminated upper & lower deck passenger windows!
      const busWinMat = new THREE.MeshStandardMaterial({
        color: 0xffe8b0,
        emissive: 0xffd27a,
        emissiveIntensity: 1.6,
        roughness: 0.2,
      });
      for (const wy of [1.48, 3.18]) {
        const sideWin = new THREE.Mesh(new THREE.BoxGeometry(w + 0.05, 0.72, l * 0.88), busWinMat);
        sideWin.position.set(0, wy, 0);
        root.add(sideWin);
      }
      // Front amber KMB Route LED display!
      const ledMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 5.5,
      });
      const led = new THREE.Mesh(new THREE.BoxGeometry(w * 0.65, 0.24, 0.08), ledMat);
      led.position.set(0, 2.38, -l * 0.5 - 0.02);
      root.add(led);
    } else if (isHkMinibus) {
      // Iconic Hong Kong 16-Seat Minibus (紅頂／綠頂小巴: Cream body + bright green/red roof!)
      const lower = new THREE.Mesh(new THREE.BoxGeometry(w, 1.38, l), bodyMat);
      lower.position.set(0, 1.0, 0);
      root.add(lower);

      const roofCol = npc.id % 2 === 0 ? 0x15803d : 0xdc2626;
      const roofMat = new THREE.MeshStandardMaterial({ color: roofCol, roughness: 0.42 });
      const topBand = new THREE.Mesh(new THREE.BoxGeometry(w + 0.03, 0.34, l + 0.02), roofMat);
      topBand.position.set(0, 1.84, 0);
      root.add(topBand);

      const winBand = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.52, l * 0.84), this.glassMat);
      winBand.position.set(0, 1.32, 0);
      root.add(winBand);
    } else if (isHkTaxi) {
      // Iconic Hong Kong Red Urban Taxi (香港紅的士: Crimson body + Silver roof + glowing TAXI sign!)
      const lower = new THREE.Mesh(new THREE.BoxGeometry(w, 0.56, l), bodyMat);
      lower.position.set(0, 0.54, 0);
      root.add(lower);

      const cab = new THREE.Mesh(new THREE.BoxGeometry(w * 0.85, 0.48, l * 0.50), this.glassMat);
      cab.position.set(0, 0.98, 0.14);
      root.add(cab);

      const silverRoofMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.65, roughness: 0.25 });
      const roof = new THREE.Mesh(new THREE.BoxGeometry(w * 0.84, 0.12, l * 0.48), silverRoofMat);
      roof.position.set(0, 1.25, 0.14);
      root.add(roof);

      const taxiSignMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xfff8dc,
        emissiveIntensity: 6.0,
      });
      const sign = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.16), taxiSignMat);
      sign.position.set(0, 1.38, -0.05);
      root.add(sign);
    } else if (isTruck) {
      // Iconic Japanese 2-Ton Expressway Box Truck (貨車) with tall cargo box & amber roof markers!
      const cabMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.35, roughness: 0.45 });
      const cab = new THREE.Mesh(new THREE.BoxGeometry(w * 0.94, 1.48, l * 0.28), cabMat);
      cab.position.set(0, 1.05, -l * 0.36);
      root.add(cab);

      const wind = new THREE.Mesh(new THREE.BoxGeometry(w * 0.86, 0.56, 0.10), this.glassMat);
      wind.position.set(0, 1.32, -l * 0.5 + 0.02);
      root.add(wind);

      const cargo = new THREE.Mesh(new THREE.BoxGeometry(w, 2.05, l * 0.72), bodyMat);
      cargo.position.set(0, 1.46, l * 0.14);
      root.add(cargo);

      const markerMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 4.5,
      });
      for (const sx of [-w * 0.42, 0, w * 0.42]) {
        const mk = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.10, 0.12), markerMat);
        mk.position.set(sx, 2.52, l * 0.49);
        root.add(mk);
      }
    } else if (isVan) {
      // Classic Japanese Kei Delivery Van / Box Truck!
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

    // Front Headlights (with long glowing headlight cones on oncoming uphill cars!)
    for (const sx of [-w * 0.32, w * 0.32]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.14, 0.08), this.headlightMat);
      hl.position.set(sx, 0.62, -l * 0.5 - 0.02);
      root.add(hl);

      if (npc.direction === -1) {
        const beam = new THREE.Mesh(new THREE.ConeGeometry(1.9, 15.0, 8, 1, true), this.beamMat);
        beam.rotation.x = Math.PI / 2;
        beam.position.set(sx, 0.58, -l * 0.5 - 7.5);
        root.add(beam);
      }
    }

    // Rear Taillights
    for (const sx of [-w * 0.34, w * 0.34]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.08), this.tailMat);
      tl.position.set(sx, 0.66, l * 0.5 + 0.02);
      root.add(tl);
    }

    const wheels = this.addFourWheels(root, w * 0.45, l * 0.30);
    return { id: npc.id, root, wheels };
  }

  public update(actors: TougeActorsManager, playerX: number, playerZ: number, timeSec: number) {
    // 1. Update Rival 3D pose, wheel spin, brake glow & bobbing chevron
    if (actors.rival && this.rivalRig) {
      const r: RivalState = actors.rival;
      this.rivalRig.root.position.set(r.x, r.y, r.z);
      this.rivalRig.root.rotation.order = 'YXZ';
      this.rivalRig.root.rotation.set(r.pitch, r.yaw, r.roll);
      for (const w of this.rivalRig.wheels) {
        w.rotation.x = -r.wheelSpin;
      }
      this.rivalRig.brakeMat.emissiveIntensity = r.braking ? 9.5 : 2.6;
      this.rivalRig.tailGlow.intensity = r.braking ? 14.0 : 5.5;
      this.rivalRig.marker.position.y = 2.02 + Math.sin(timeSec * 5.0) * 0.14;
      this.rivalRig.marker.rotation.y = timeSec * 2.4;
    }

    // 2. Update NPC 3D poses & attach pooled headlight illumination to 2 nearest oncoming uphill cars!
    const nearestOncoming: Array<{ d2: number; npc: NpcCarState }> = [];
    for (const npc of actors.npcs) {
      const rig = this.npcRigs.get(npc.id);
      if (!rig) continue;
      rig.root.position.set(npc.x, npc.y, npc.z);
      rig.root.rotation.order = 'YXZ';
      rig.root.rotation.set(npc.pitch, npc.yaw, npc.roll);
      for (const w of rig.wheels) {
        w.rotation.x = -npc.wheelSpin;
      }

      if (npc.direction === -1) {
        const dx = npc.x - playerX;
        const dz = npc.z - playerZ;
        const d2 = dx * dx + dz * dz;
        if (d2 < 120 * 120) {
          nearestOncoming.push({ d2, npc });
        }
      }
    }

    nearestOncoming.sort((a, b) => a.d2 - b.d2);
    for (let i = 0; i < this.oncomingLights.length; i++) {
      const pl = this.oncomingLights[i];
      const item = nearestOncoming[i];
      if (item) {
        const fwdX = -Math.sin(item.npc.yaw);
        const fwdZ = -Math.cos(item.npc.yaw);
        pl.position.set(item.npc.x + fwdX * 4.5, item.npc.y + 1.0, item.npc.z + fwdZ * 4.5);
      } else {
        pl.position.set(0, -500, 0);
      }
    }
  }
}
