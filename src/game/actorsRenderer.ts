import * as THREE from 'three';
import type { Fleet } from './route7/traffic';
import { contactShadow } from './contactShadow';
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
  shadow: THREE.Mesh;
  root: THREE.Group;
  wheels: THREE.Object3D[];
  beams: THREE.Object3D[];
}

/**
 * Helper: Build a sculpted 3D car body or greenhouse by extruding a 2D side-profile (Z, Y)
 * symmetrically across vehicle width X, with crisp chamfers for realistic automotive silhouettes!
 * Coordinate convention: -Z = front nose, +Z = rear tail, +Y = up.
 */
function makeProfileGeo(pointsZY: [number, number][], width: number, bevel = 0.05): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  // Shape coordinates: shape.x = Z (front negative -> rear positive), shape.y = Y (height)
  shape.moveTo(pointsZY[0][0], pointsZY[0][1]);
  for (let i = 1; i < pointsZY.length; i++) {
    shape.lineTo(pointsZY[i][0], pointsZY[i][1]);
  }
  shape.closePath();

  const innerW = Math.max(0.1, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerW,
    bevelEnabled: bevel > 0.002,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: 2,
    curveSegments: 4,
  });
  // Center along Z-extrusion axis, then rotate +90° around Y so:
  // old +X (profile Z) -> -Z, wait: rotateY(-PI/2) maps (x, y, z) -> (-z, y, x)!
  // Let's verify: rotateY(-PI/2): x' = -z (width!), y' = y (height!), z' = x (profile Z!)
  geo.translate(0, 0, -innerW * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Crisp 5-spoke silver metallic alloy rim texture for cylinder wheel caps (zero extra meshes!). */
function makeAlloyWheelTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  // Dark tire sidewall outer ring
  ctx.fillStyle = '#181b20';
  ctx.fillRect(0, 0, 128, 128);
  // Subtle rubber tread ring
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.strokeStyle = '#252932';
  ctx.lineWidth = 6;
  ctx.stroke();
  // Brake disc & caliper dark interior
  ctx.beginPath();
  ctx.arc(64, 64, 41, 0, Math.PI * 2);
  ctx.fillStyle = '#2a303a';
  ctx.fill();
  // Alloy wheel rim lip
  ctx.beginPath();
  ctx.arc(64, 64, 41, 0, Math.PI * 2);
  ctx.strokeStyle = '#d8dee9';
  ctx.lineWidth = 5;
  ctx.stroke();
  // 5 bright metallic spokes
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 7;
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5;
    ctx.beginPath();
    ctx.moveTo(64, 64);
    ctx.lineTo(64 + Math.cos(a) * 39, 64 + Math.sin(a) * 39);
    ctx.stroke();
  }
  // Center hubcap
  ctx.beginPath();
  ctx.arc(64, 64, 9, 0, Math.PI * 2);
  ctx.fillStyle = '#94a3b8';
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Crisp Hong Kong TAXI 的士 illuminated roof sign texture. */
function makeTaxiRoofTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fefce8';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = '#b91c1c';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 88);
  ctx.fillStyle = '#dc2626';
  ctx.font = '900 44px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TAXI 的士', 128, 50);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Crisp Hong Kong KMB Double-Decker Bus side windows + livery texture! */
function makeKmbSideTexture(isRedLivery: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  // Body base (classic KMB Champagne Gold or KMB City Red!)
  ctx.fillStyle = isRedLivery ? '#c81e1e' : '#d8ba78';
  ctx.fillRect(0, 0, 512, 256);

  // Lower skirt & mid belt stripe
  ctx.fillStyle = isRedLivery ? '#f8fafc' : '#991b1b';
  ctx.fillRect(0, 122, 512, 16);
  ctx.fillStyle = isRedLivery ? '#991b1b' : '#b89452';
  ctx.fillRect(0, 224, 512, 32);

  // Upper deck panoramic windows (8 clean framed panes!)
  ctx.fillStyle = '#182436';
  ctx.fillRect(18, 22, 476, 86);
  // Subtle sky reflection gradient across glass
  const grad = ctx.createLinearGradient(0, 22, 0, 108);
  grad.addColorStop(0, '#36506e');
  grad.addColorStop(0.55, '#1d2d44');
  grad.addColorStop(1, '#121b2b');
  ctx.fillStyle = grad;
  ctx.fillRect(22, 26, 468, 78);

  // Lower deck panoramic windows
  ctx.fillStyle = '#182436';
  ctx.fillRect(18, 146, 476, 68);
  ctx.fillStyle = grad;
  ctx.fillRect(22, 150, 468, 60);

  // Crisp black vertical window mullions (gives unmistakable realistic HK bus scale!)
  ctx.fillStyle = '#0f172a';
  for (let x = 22; x <= 490; x += 58) {
    ctx.fillRect(x - 3, 22, 6, 86);
    ctx.fillRect(x - 3, 146, 6, 68);
  }

  // KMB side logo badge
  ctx.fillStyle = '#fef08a';
  ctx.font = '900 14px sans-serif';
  ctx.fillText('KMB 九巴  ENVIRO500', 26, 135);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Glowing amber KMB LED route display texture (e.g. "42C 藍田", "290X 康城"). */
function makeKmbLedTexture(route: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0b0e14';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#fbbf24';
  ctx.font = '900 36px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(route, 128, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Crisp Hong Kong Minibus side window + cream body texture. */
function makeMinibusSideTexture(stripeHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f8f0d8';
  ctx.fillRect(0, 0, 512, 256);
  // Iconic green or red side belt stripe
  ctx.fillStyle = stripeHex;
  ctx.fillRect(0, 142, 512, 26);
  // Tinted wrap-around side windows with vertical pillars
  ctx.fillStyle = '#1e2f44';
  ctx.fillRect(26, 44, 460, 88);
  ctx.fillStyle = '#334e6b';
  ctx.fillRect(30, 48, 452, 36);
  ctx.fillStyle = '#0f172a';
  for (let x = 95; x <= 440; x += 82) {
    ctx.fillRect(x, 44, 8, 88);
  }
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 18px sans-serif';
  ctx.fillText('PUBLIC LIGHT BUS 公共小巴', 135, 161);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Corrugated silver-white cargo container texture for 5.5-ton HK/JDM box trucks! */
function makeTruckCargoTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e5e7eb';
  ctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 16) {
    ctx.fillStyle = '#d1d5db';
    ctx.fillRect(x, 12, 6, 232);
    ctx.fillStyle = '#f3f4f6';
    ctx.fillRect(x + 6, 12, 4, 232);
  }
  ctx.fillStyle = '#9ca3af';
  ctx.fillRect(0, 0, 256, 14);
  ctx.fillRect(0, 240, 256, 16);
  // Blue/red logistics stripe
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 178, 256, 22);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * High-Detail, High-FPS 3D Vehicle Renderer for Initial D Rivals, JDM Traffic, and Hong Kong
 * Red Taxis (Toyota Crown Comfort), 16-Seat Minibuses (Toyota Coaster), KMB Enviro500 Double-Deckers,
 * and Box Trucks!
 *
 * Uses sculpted ExtrudeGeometry silhouettes, 5-spoke alloy wheel textures, realistic split lights,
 * mirrors, grilles, and HK/JDM licence plates while sharing all geometries & materials + 275m culling!
 */
export class TougeActorsRenderer {
  private group = new THREE.Group();
  private rivalRig: RivalRig | null = null;
  private npcRigs = new Map<number, NpcRig>();
  private timeOfDay: TimeOfDay = 'day';

  // Cached shared geometries (built ONCE -> zero per-car geometry allocation!)
  private wheelGeo: THREE.CylinderGeometry;
  private busWheelGeo: THREE.CylinderGeometry;
  private coupeBodyGeo: THREE.BufferGeometry;
  private coupeGlassGeo: THREE.BufferGeometry;
  private sedanBodyGeo: THREE.BufferGeometry;
  private sedanGlassGeo: THREE.BufferGeometry;
  private hatchBodyGeo: THREE.BufferGeometry;
  private hatchGlassGeo: THREE.BufferGeometry;
  private vanBodyGeo: THREE.BufferGeometry;
  private vanGlassGeo: THREE.BufferGeometry;
  private taxiBodyGeo: THREE.BufferGeometry;
  private taxiUpperGeo: THREE.BufferGeometry;
  private taxiGlassGeo: THREE.BufferGeometry;
  private minibusBodyGeo: THREE.BufferGeometry;
  private minibusRoofGeo: THREE.BufferGeometry;
  private truckCabGeo: THREE.BufferGeometry;

  // Shared materials
  private colorMatCache = new Map<number, THREE.MeshLambertMaterial>();
  private wheelMats: THREE.MeshLambertMaterial[];
  private trimDarkMat = new THREE.MeshLambertMaterial({ color: 0x1e2430 });
  private chromeMat = new THREE.MeshLambertMaterial({ color: 0xdbe2ec });
  private glassMat = new THREE.MeshLambertMaterial({ color: 0x223650 });
  private headlightMat = new THREE.MeshBasicMaterial({ color: 0xfffbeb });
  private amberMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  private tailMat = new THREE.MeshBasicMaterial({ color: 0xef2323 });
  private plateWhiteMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  private plateYellowMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  private silverRoofMat = new THREE.MeshLambertMaterial({ color: 0xe5e9f0 });
  private taxiSignMat: THREE.MeshBasicMaterial;
  private kmbGoldSideMat: THREE.MeshLambertMaterial;
  private kmbRedSideMat: THREE.MeshLambertMaterial;
  private kmbGoldSolidMat = new THREE.MeshLambertMaterial({ color: 0xd8ba78 });
  private kmbRedSolidMat = new THREE.MeshLambertMaterial({ color: 0xc81e1e });
  private kmbLedMats: THREE.MeshBasicMaterial[];
  private minibusGreenSideMat: THREE.MeshLambertMaterial;
  private minibusRedSideMat: THREE.MeshLambertMaterial;
  private minibusCreamMat = new THREE.MeshLambertMaterial({ color: 0xf8f0d8 });
  private minibusGreenRoofMat = new THREE.MeshLambertMaterial({ color: 0x15803d });
  private minibusRedRoofMat = new THREE.MeshLambertMaterial({ color: 0xc81e1e });
  private minibusDestMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  private truckCargoMat: THREE.MeshLambertMaterial;
  private truckCabMat = new THREE.MeshLambertMaterial({ color: 0xf1f5f9 });
  private beamMat = new THREE.MeshBasicMaterial({
    color: 0xfff4d6,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  constructor(scene: THREE.Scene) {
    // 1. 12-segment alloy wheel cylinder (multi-material: tread + 5-spoke silver rim caps!)
    this.wheelGeo = new THREE.CylinderGeometry(0.31, 0.31, 0.24, 12);
    this.wheelGeo.rotateZ(Math.PI / 2);
    this.busWheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.30, 12);
    this.busWheelGeo.rotateZ(Math.PI / 2);

    const tireTreadMat = new THREE.MeshLambertMaterial({ color: 0x15181e });
    const alloyRimMat = new THREE.MeshLambertMaterial({ map: makeAlloyWheelTexture() });
    this.wheelMats = [tireTreadMat, alloyRimMat, alloyRimMat];

    // 2. Sculpted Automotive Profiles via ExtrudeGeometry!
    // Sports Coupe / Rival (FD3S / R32 / S15 / NSX)
    this.coupeBodyGeo = makeProfileGeo(
      [
        [-2.14, 0.24], [-2.12, 0.56], [-1.72, 0.72], [-0.95, 0.79],
        [-0.32, 1.24], [0.68, 1.23], [1.46, 0.86], [2.10, 0.82],
        [2.14, 0.40], [2.06, 0.24],
      ],
      1.78,
      0.06
    );
    this.coupeGlassGeo = makeProfileGeo(
      [
        [-0.92, 0.78], [-0.30, 1.20], [0.64, 1.19], [1.38, 0.84],
      ],
      1.82,
      0.01
    );

    // Realistic Modern JDM / HK Sedan
    this.sedanBodyGeo = makeProfileGeo(
      [
        [-2.18, 0.26], [-2.14, 0.62], [-1.85, 0.76], [-1.02, 0.84],
        [-0.44, 1.36], [0.76, 1.35], [1.42, 0.90], [2.12, 0.86],
        [2.18, 0.44], [2.08, 0.26],
      ],
      1.74,
      0.06
    );
    this.sedanGlassGeo = makeProfileGeo(
      [
        [-0.98, 0.84], [-0.42, 1.31], [0.72, 1.30], [1.36, 0.88],
      ],
      1.78,
      0.01
    );

    // Compact Sport Hatchback (Honda Jazz / Civic / Golf)
    this.hatchBodyGeo = makeProfileGeo(
      [
        [-1.96, 0.26], [-1.92, 0.64], [-1.62, 0.78], [-0.92, 0.86],
        [-0.36, 1.40], [1.18, 1.38], [1.86, 0.92], [1.96, 0.44],
        [1.88, 0.26],
      ],
      1.72,
      0.06
    );
    this.hatchGlassGeo = makeProfileGeo(
      [
        [-0.88, 0.86], [-0.34, 1.35], [1.14, 1.33], [1.74, 0.90],
      ],
      1.76,
      0.01
    );

    // Japanese Kei Van / HK Delivery Van (HiAce / Every)
    this.vanBodyGeo = makeProfileGeo(
      [
        [-1.88, 0.26], [-1.86, 0.92], [-1.52, 1.66], [1.72, 1.68],
        [1.88, 1.46], [1.88, 0.28],
      ],
      1.62,
      0.06
    );
    this.vanGlassGeo = makeProfileGeo(
      [
        [-1.80, 0.94], [-1.48, 1.58], [1.66, 1.58], [1.66, 0.94],
      ],
      1.66,
      0.01
    );

    // Hong Kong Iconic Toyota Crown Comfort Red Taxi (Two-tone lower Red + upper Silver Roof!)
    this.taxiBodyGeo = makeProfileGeo(
      [
        [-2.22, 0.26], [-2.18, 0.68], [-1.96, 0.82], [-1.05, 0.86],
        [1.45, 0.88], [2.16, 0.86], [2.22, 0.42], [2.12, 0.26],
      ],
      1.72,
      0.05
    );
    this.taxiUpperGeo = makeProfileGeo(
      [
        [-1.04, 0.84], [-0.52, 1.42], [0.84, 1.42], [1.38, 0.86],
      ],
      1.54,
      0.04
    );
    this.taxiGlassGeo = makeProfileGeo(
      [
        [-0.98, 0.88], [-0.50, 1.36], [0.80, 1.36], [1.32, 0.88],
      ],
      1.58,
      0.01
    );

    // Hong Kong Toyota Coaster 16-Seat Minibus (Cream lower + Red/Green curved roof dome!)
    this.minibusBodyGeo = makeProfileGeo(
      [
        [-2.74, 0.30], [-2.72, 1.08], [-2.36, 1.88], [2.68, 1.90],
        [2.76, 1.56], [2.76, 0.32],
      ],
      1.86,
      0.07
    );
    this.minibusRoofGeo = makeProfileGeo(
      [
        [-2.38, 1.84], [-2.16, 2.20], [2.50, 2.20], [2.70, 1.84],
      ],
      1.84,
      0.06
    );

    // Isuzu NPR 5.5-Ton Truck Forward-Control Cab
    this.truckCabGeo = makeProfileGeo(
      [
        [-3.12, 0.36], [-3.10, 1.18], [-2.74, 2.02], [-1.36, 2.04],
        [-1.36, 0.36],
      ],
      1.94,
      0.06
    );

    // Crisp CanvasTexture Materials
    this.taxiSignMat = new THREE.MeshBasicMaterial({ map: makeTaxiRoofTexture() });
    this.kmbGoldSideMat = new THREE.MeshLambertMaterial({ map: makeKmbSideTexture(false) });
    this.kmbRedSideMat = new THREE.MeshLambertMaterial({ map: makeKmbSideTexture(true) });
    this.kmbLedMats = [
      new THREE.MeshBasicMaterial({ map: makeKmbLedTexture('42C 藍田') }),
      new THREE.MeshBasicMaterial({ map: makeKmbLedTexture('290X 康城') }),
      new THREE.MeshBasicMaterial({ map: makeKmbLedTexture('38 葵盛') }),
    ];
    this.minibusGreenSideMat = new THREE.MeshLambertMaterial({ map: makeMinibusSideTexture('#15803d') });
    this.minibusRedSideMat = new THREE.MeshLambertMaterial({ map: makeMinibusSideTexture('#dc2626') });
    this.truckCargoMat = new THREE.MeshLambertMaterial({ map: makeTruckCargoTexture() });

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
    if (this.rivalRig) {
      for (const b of this.rivalRig.beams) b.visible = isNight;
    }
    for (const rig of this.npcRigs.values()) {
      for (const b of rig.beams) b.visible = isNight;
    }
  }

  public syncConfiguration(actors: TougeActorsManager, fleet?: Fleet) {
    this.clearMeshes();

    if (actors.rival) {
      this.rivalRig = this.buildRivalMesh(actors.rival.profile, fleet);
      this.group.add(this.rivalRig.root);
    }

    for (const npc of actors.npcs) {
      const rig = this.buildNpcMesh(npc, fleet);
      this.npcRigs.set(npc.id, rig);
      this.group.add(rig.root);
    }
    this.group.traverse(obj => {
      if (obj instanceof THREE.Mesh && !obj.material.transparent) obj.castShadow = obj.receiveShadow = true;
    });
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

  private addWheels(
    parent: THREE.Group,
    halfTrack: number,
    zPositions: number[],
    radius = 0.31,
    isBus = false
  ): THREE.Object3D[] {
    const wheels: THREE.Object3D[] = [];
    const geo = isBus ? this.busWheelGeo : this.wheelGeo;
    for (const wz of zPositions) {
      for (const side of [-1, 1]) {
        const wMesh = new THREE.Mesh(geo, this.wheelMats);
        wMesh.position.set(side * halfTrack, radius, wz);
        parent.add(wMesh);
        wheels.push(wMesh);
      }
    }
    return wheels;
  }

  private addSplitLightsAndPlates(
    root: THREE.Group,
    halfW: number,
    frontZ: number,
    rearZ: number,
    lightY: number,
    isHkPlate: boolean,
    brakeMat?: THREE.Material,
    detailedRear = false
  ) {
    // Front Radiator Grille + Split Left/Right Xenon Headlights + Amber Corner Indicators
    const grille = new THREE.Mesh(new THREE.BoxGeometry(halfW * 0.92, 0.16, 0.06), this.trimDarkMat);
    grille.position.set(0, lightY - 0.06, frontZ - 0.01);
    root.add(grille);

    for (const sx of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.06), this.headlightMat);
      hl.position.set(sx * (halfW - 0.24), lightY, frontZ - 0.02);
      root.add(hl);

      if (detailedRear) continue;
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.15, 0.06), brakeMat ?? this.tailMat);
      tl.position.set(sx * (halfW - 0.26), lightY + 0.06, rearZ + 0.02);
      root.add(tl);

      const blink = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.06), this.amberMat);
      blink.position.set(sx * (halfW - 0.08), lightY + 0.06, rearZ + 0.025);
      root.add(blink);
    }

    // Crisp Front (White) & Rear (Yellow in HK / White in JP) Number Plates!
    const fPlate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.04), this.plateWhiteMat);
    fPlate.position.set(0, lightY - 0.22, frontZ - 0.03);
    root.add(fPlate);

    if (detailedRear) return;
    const rPlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.12, 0.04),
      isHkPlate ? this.plateYellowMat : this.plateWhiteMat
    );
    rPlate.position.set(0, lightY - 0.14, rearZ + 0.03);
    root.add(rPlate);
  }

  private addSideMirrors(root: THREE.Group, xOff: number, y: number, z: number, mat: THREE.Material) {
    for (const sx of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.11, 0.13), mat);
      m.position.set(sx * xOff, y, z);
      root.add(m);
    }
  }

  private buildRivalMesh(profile: RivalProfile, fleet?: Fleet): RivalRig {
    const root = new THREE.Group();
    const bodyMat = this.getBodyMat(profile.bodyColor);
    const trimMat = this.getBodyMat(profile.accentColor);
    const tail = fleet?.rival;
    const brakeMat = tail?.material ?? new THREE.MeshLambertMaterial({
      color: 0xff2626,
      emissive: 0xff1616,
      emissiveIntensity: 1.5,
    });

    const isHatch = profile.style === 'hatch';
    const isSedan = profile.style === 'sedan';
    const bodyGeo = isHatch ? this.hatchBodyGeo : isSedan ? this.sedanBodyGeo : this.coupeBodyGeo;
    const glassGeo = isHatch ? this.hatchGlassGeo : isSedan ? this.sedanGlassGeo : this.coupeGlassGeo;

    root.add(new THREE.Mesh(fleet?.shell(bodyGeo,1.91) ?? bodyGeo, bodyMat));
    if (tail) root.add(new THREE.Mesh(tail.geometry,tail.material));
    root.add(new THREE.Mesh(glassGeo, this.glassMat));

    // Carbon/Trim Front Splitter, Side Skirts & Rear Diffuser
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(1.82, tail ? .062 : .10, tail ? 3.88 : 4.30), trimMat);
    skirt.position.set(0, 0.24, 0);
    root.add(skirt);

    // GT Wing with twin uprights!
    const wingY = tail ? 1.40 : isHatch ? 1.44 : 1.04;
    const wingZ = tail ? 1.87 : isHatch ? 1.66 : 1.94;
    const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.74, tail ? .035 : .05, .28), tail ? this.trimDarkMat : trimMat);
    wingBlade.position.set(0, wingY, wingZ);
    root.add(wingBlade);
    for (const sx of tail ? [-.695,.695] : [-.52,.52]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(.05, tail ? .41 : .22, tail ? .23 : .18), tail ? bodyMat : this.trimDarkMat);
      strut.position.set(sx, wingY - (tail ? .21 : .12), wingZ);
      if (tail) strut.rotation.x=.36;
      root.add(strut);
    }

    // Twin chrome exhaust tips
    for (const sx of tail ? [-.124,0,.124] : [-.46,.46]) {
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.18, 8), this.chromeMat);
      tip.rotation.x = Math.PI / 2;
      tip.position.set(sx, tail ? .26 : .28, tail ? 2.084 : 2.16);
      if (tail) {
        const bore = new THREE.Mesh(new THREE.CircleGeometry(.046,16),this.trimDarkMat);
        bore.position.set(sx,.26,2.175);
        root.add(bore);
      }
      root.add(tip);
    }

    this.addSideMirrors(root, 0.94, 0.94, -0.58, bodyMat);
    this.addSplitLightsAndPlates(root, .86, tail ? -2 : -2.14, 2.14, .58, false, brakeMat, !!tail);

    const beams: THREE.Object3D[] = [];
    for (const sx of [-0.58, 0.58]) {
      const beam = new THREE.Mesh(new THREE.ConeGeometry(1.5, 11.0, 6, 1, true), this.beamMat);
      beam.rotation.x = Math.PI / 2;
      beam.position.set(sx, 0.55, -7.6);
      beam.visible = this.timeOfDay === 'night';
      root.add(beam);
      beams.push(beam);
    }

    const marker = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.22, 0),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 })
    );
    marker.position.set(0, 2.05, 0);
    root.add(marker);

    const wheels = this.addWheels(root, 0.80, [-1.28, 1.28], 0.31, false);
    root.add(contactShadow(1.85, 4.4));
    return { root, brakeMat, wheels, marker, beams };
  }

  private buildNpcMesh(npc: NpcCarState, fleet?: Fleet): NpcRig {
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
    let wheels: THREE.Object3D[];

    if (isHkBus) {
      // Iconic Hong Kong KMB Enviro500 12m Tri-Axle Double-Decker Bus!
      const isRed = npc.id % 3 === 0;
      const sideMat = isRed ? this.kmbRedSideMat : this.kmbGoldSideMat;
      const solidMat = isRed ? this.kmbRedSolidMat : this.kmbGoldSolidMat;
      // BoxGeometry material order: [+X right, -X left, +Y top, -Y bottom, +Z rear, -Z front]
      const busMats = [sideMat, sideMat, solidMat, this.trimDarkMat, solidMat, solidMat];
      const busBody = new THREE.Mesh(new THREE.BoxGeometry(w, 3.68, l), busMats);
      busBody.position.set(0, 2.26, 0);
      root.add(busBody);

      // Front Upper & Lower Panoramic Windshields
      const upperWs = new THREE.Mesh(new THREE.BoxGeometry(w * 0.90, 1.05, 0.08), this.glassMat);
      upperWs.position.set(0, 3.32, -l * 0.5 - 0.01);
      root.add(upperWs);
      const lowerWs = new THREE.Mesh(new THREE.BoxGeometry(w * 0.90, 0.95, 0.08), this.glassMat);
      lowerWs.position.set(0, 1.56, -l * 0.5 - 0.01);
      root.add(lowerWs);

      // Glowing Amber KMB Route LED Display (42C / 290X / 38!) on Front & Rear!
      const ledMat = this.kmbLedMats[npc.id % this.kmbLedMats.length];
      const frontLed = new THREE.Mesh(new THREE.BoxGeometry(w * 0.72, 0.32, 0.06), ledMat);
      frontLed.position.set(0, 2.38, -l * 0.5 - 0.03);
      root.add(frontLed);
      const rearLed = new THREE.Mesh(new THREE.BoxGeometry(w * 0.45, 0.26, 0.06), ledMat);
      rearLed.position.set(0, 3.55, l * 0.5 + 0.03);
      if (!fleet) root.add(rearLed);

      // Rear Engine Cooling Grille + Bumper
      const rearVent = new THREE.Mesh(new THREE.BoxGeometry(w * 0.76, 0.72, 0.08), this.trimDarkMat);
      rearVent.position.set(0, 1.12, l * 0.5 + 0.02);
      if (fleet) {
        root.add(fleet.panel('hk-bus',!isRed));
        const position = busBody.geometry.getAttribute('position');
        for (let i=0; i<position.count; i++) {
          if (position.getY(i)>0) position.setX(i,position.getX(i)*.93);
        }
        busBody.geometry.computeVertexNormals();
      } else root.add(rearVent);

      // Extended KMB Coach Mirrors
      this.addSideMirrors(root, w * 0.5 + 0.16, 2.02, -l * 0.48, this.trimDarkMat);
      this.addSplitLightsAndPlates(root, w * 0.48, -l * 0.5, l * 0.5, 0.80, true, undefined, !!fleet);
      // Authentic HK 12m Tri-Axle 6-Wheel Layout!
      wheels = this.addWheels(root, w * 0.45, [-l * 0.34, l * 0.20, l * 0.35], 0.42, true);
    } else if (isHkMinibus) {
      // Iconic Hong Kong 16-Seat Public Light Bus (Toyota Coaster 綠頂 / 紅頂小巴!)
      const isGreen = npc.id % 2 === 0;
      const sideMat = isGreen ? this.minibusGreenSideMat : this.minibusRedSideMat;
      const roofMat = isGreen ? this.minibusGreenRoofMat : this.minibusRedRoofMat;

      root.add(new THREE.Mesh(fleet?.shell(this.minibusBodyGeo,2.76) ?? this.minibusBodyGeo, this.minibusCreamMat));
      root.add(new THREE.Mesh(fleet?.shell(this.minibusRoofGeo,2.70) ?? this.minibusRoofGeo, roofMat));

      // Crisp side window & stripe panels flush along both flanks
      const sidePanel = new THREE.Mesh(new THREE.BoxGeometry(1.90, 1.46, 4.72), [
        sideMat, sideMat, this.minibusCreamMat, this.trimDarkMat, this.minibusCreamMat, this.minibusCreamMat,
      ]);
      sidePanel.position.set(0, 1.12, 0.12);
      if (fleet) fleet.sides(root,false,isGreen);
      else root.add(sidePanel);

      // Raked Front Panoramic Windshield + Glowing Destination Plaque
      const fWin = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.78, 0.10), this.glassMat);
      fWin.position.set(0, 1.48, -2.54);
      fWin.rotation.x = -0.34;
      root.add(fWin);
      const dest = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.22, 0.06), this.minibusDestMat);
      dest.position.set(0, 1.88, -2.42);
      root.add(dest);

      // Rear Window
      const rWin = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.68, 0.08), this.glassMat);
      rWin.position.set(0, 1.44, 2.77);
      if (fleet) root.add(fleet.panel('hk-minibus',isGreen));
      else root.add(rWin);

      this.addSideMirrors(root, 1.06, 1.38, -2.44, this.trimDarkMat);
      this.addSplitLightsAndPlates(root, 0.88, -2.75, 2.77, 0.68, true, undefined, !!fleet);
      wheels = this.addWheels(root, 0.84, [-1.52, 1.54], 0.31, false);
    } else if (isHkTaxi) {
      // Iconic Hong Kong Toyota Crown Comfort Red Urban Taxi (香港紅的士!)
      root.add(new THREE.Mesh(fleet?.shell(this.taxiBodyGeo,2.22) ?? this.taxiBodyGeo, bodyMat)); // Crimson red lower body
      root.add(new THREE.Mesh(fleet?.shell(this.taxiUpperGeo,1.38) ?? this.taxiUpperGeo, this.silverRoofMat)); // Classic silver roof & pillars!
      root.add(new THREE.Mesh(this.taxiGlassGeo, this.glassMat));

      // Classic Chrome Bumpers front & rear
      const fBump = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.18, 0.16), this.chromeMat);
      fBump.position.set(0, 0.36, -2.20);
      root.add(fBump);
      const rBump = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.18, 0.16), this.chromeMat);
      rBump.position.set(0, 0.36, 2.20);
      if (fleet) {
        fleet.sides(root,true);
        root.add(fleet.panel('hk-taxi'));
      } else root.add(rBump);

      // Glowing White & Red "TAXI 的士" Roof Light Box!
      const sign = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.19, 0.18), this.taxiSignMat);
      sign.position.set(0, 1.52, -0.02);
      root.add(sign);

      // Classic Crown Comfort Hood-Mounted Black Fender Mirrors!
      this.addSideMirrors(root, 0.84, 0.94, -1.48, this.trimDarkMat);
      this.addSplitLightsAndPlates(root, 0.84, -2.23, 2.23, 0.64, true, undefined, !!fleet);
      wheels = this.addWheels(root, 0.78, [-1.32, 1.32], 0.31, false);
    } else if (isTruck) {
      // Sculpted Isuzu NPR 5.5-Ton Box Truck!
      root.add(new THREE.Mesh(this.truckCabGeo, this.truckCabMat));
      const cabWs = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.74, 0.10), this.glassMat);
      cabWs.position.set(0, 1.58, -2.92);
      cabWs.rotation.x = -0.32;
      root.add(cabWs);
      const cabBumper = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.28, 0.20), this.trimDarkMat);
      cabBumper.position.set(0, 0.48, -3.10);
      root.add(cabBumper);

      // Corrugated Aluminum Cargo Box
      const cargo = new THREE.Mesh(new THREE.BoxGeometry(w, 2.25, l * 0.72), this.truckCargoMat);
      cargo.position.set(0, 1.72, l * 0.14);
      root.add(cargo);

      // Chassis Side Underrun Safety Bars
      for (const sx of [-0.94, 0.94]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 2.4), this.chromeMat);
        bar.position.set(sx, 0.56, 0.25);
        root.add(bar);
      }

      this.addSideMirrors(root, 1.14, 1.62, -2.84, this.trimDarkMat);
      this.addSplitLightsAndPlates(root, 0.96, -3.14, l * 0.5, 0.66, true);
      wheels = this.addWheels(root, 0.90, [-2.05, 1.78], 0.36, false);
    } else if (isVan) {
      root.add(new THREE.Mesh(this.vanBodyGeo, bodyMat));
      root.add(new THREE.Mesh(this.vanGlassGeo, this.glassMat));
      const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.18, 3.80), this.trimDarkMat);
      bumper.position.set(0, 0.34, 0);
      root.add(bumper);
      this.addSideMirrors(root, 0.90, 1.18, -1.55, this.trimDarkMat);
      this.addSplitLightsAndPlates(root, 0.78, -1.89, 1.89, 0.62, false);
      wheels = this.addWheels(root, 0.74, [-1.18, 1.18], 0.30, false);
    } else {
      // Sculpted Modern Sedan or Sport Hatchback!
      root.add(new THREE.Mesh(isHatch ? this.hatchBodyGeo : this.sedanBodyGeo, bodyMat));
      root.add(new THREE.Mesh(isHatch ? this.hatchGlassGeo : this.sedanGlassGeo, this.glassMat));
      const halfL = isHatch ? 1.96 : 2.18;
      const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.14, halfL * 2.02), this.trimDarkMat);
      bumper.position.set(0, 0.30, 0);
      root.add(bumper);
      this.addSideMirrors(root, 0.92, 0.96, -0.52, bodyMat);
      this.addSplitLightsAndPlates(root, 0.84, -halfL, halfL, 0.60, false);
      wheels = this.addWheels(root, 0.78, [isHatch ? -1.20 : -1.32, isHatch ? 1.20 : 1.32], 0.31, false);
    }

    const beams: THREE.Object3D[] = [];
    if (npc.direction === -1) {
      const beam = new THREE.Mesh(new THREE.ConeGeometry(2.1, 14.0, 6, 1, true), this.beamMat);
      beam.rotation.x = Math.PI / 2;
      beam.position.set(0, 0.58, -l * 0.5 - 7.0);
      beam.visible = this.timeOfDay === 'night';
      root.add(beam);
      beams.push(beam);
    }

    const shadow = contactShadow(2 * npc.halfWidth, 2 * npc.halfLength);
    root.add(shadow);
    return { id: npc.id, root, wheels, beams, shadow };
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

    // 2. Update NPC 3D poses with 275m distance culling (keeps up to 80 NPCs silky 60fps!)
    const cullDistSq = 275 * 275;
    const wheelDistSq = 80 * 80;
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
      rig.shadow.visible = !npc.crashed;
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
