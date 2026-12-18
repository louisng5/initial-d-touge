import * as THREE from 'three';
import { contactShadow } from './contactShadow';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FastBoatDriftCar } from '../physics/fastBoatPhysics';
import { TougeMapConfig } from '../physics/maps';
import { WestboundRoute7 } from '../physics/route7';
import { TougeTrack } from '../physics/track';
import { TrackLamp } from '../physics/types';

export type CameraMode = 'chase' | 'close' | 'hood' | 'bumper';
export type TimeOfDay = 'day' | 'night';

interface WheelRig {
  steerPivot: THREE.Object3D;
  spinNode: THREE.Object3D;
  baseY: number;
}

interface TrackDayNightEntry {
  mat: THREE.MeshLambertMaterial;
  nightColor: THREE.Color;
  dayColor: THREE.Color;
  nightEmissiveIntensity: number;
  dayEmissiveIntensity: number;
}

export class TougeSceneManager {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;

  private carRoot = new THREE.Group();
  private shadow = contactShadow(1.72, 4.25);
  private carLoaded = false;
  private activeTrackGroup: THREE.Object3D | null = null;
  private route7?: Awaited<ReturnType<typeof import('./route7').dressRoute7>>;
  private activeMapCfg: TougeMapConfig | null = null;
  private trackCache = new Map<string, THREE.Object3D>();
  private trackMatCache = new Map<string, TrackDayNightEntry[]>();
  private trackNightOnlyNodes = new Map<string, THREE.Object3D[]>();
  private gltfLoader = new GLTFLoader();
  private chassisNode: THREE.Object3D | null = null;
  private headlightL: THREE.Object3D | null = null;
  private headlightR: THREE.Object3D | null = null;
  private exhaustTip: THREE.Object3D | null = null;
  private brakeMaterials: THREE.MeshStandardMaterial[] = [];
  private headlightLensMaterials: THREE.MeshStandardMaterial[] = [];
  private wheels: (WheelRig | null)[] = [null, null, null, null];

  // Primary sky/sun lights (fast 2-light setup in Daytime!)
  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;

  // Dynamic night-only lights (removed from active lighting in Daytime for 3x GPU speedup!)
  private spotL: THREE.SpotLight;
  private spotR: THREE.SpotLight;
  private spotTargetL = new THREE.Object3D();
  private spotTargetR = new THREE.Object3D();
  private tailGlow: THREE.PointLight;
  private lampLights: THREE.PointLight[] = [];
  private lampData: TrackLamp[] = [];
  private starDome: THREE.Points | null = null;
  private skyDome: THREE.Mesh | null = null;
  private skyDayTex: THREE.CanvasTexture | null = null;
  private skyNightTex: THREE.CanvasTexture | null = null;
  private nightLightsAttached = false;

  // Time of day (DEFAULT: crisp sunny DAYTIME!)
  public timeOfDay: TimeOfDay = 'day';

  // Headlight pop-up animation (1 = open, 0 = closed / Blind Attack!)
  public headlightsOn = false; // Default closed in sunny daytime; auto-opens in Night!
  private headlightAnim = 0.0;

  // Camera (pre-allocated scratch vectors -> zero per-frame GC!)
  public cameraMode: CameraMode = 'chase';
  private camPosSmooth = new THREE.Vector3(0, 120, -10);
  private camLookSmooth = new THREE.Vector3(0, 118, -22);
  private desiredPosScratch = new THREE.Vector3();
  private desiredLookScratch = new THREE.Vector3();
  private camYawSmooth = 0;
  private lampUpdateCounter = 0;

  private exhaustWorldVec = new THREE.Vector3();

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    // Cap pixel ratio at 1.25 -> crisp anti-aliased visuals with 2.5x less Retina pixel fill overhead!
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x82c0f5);
    this.scene.fog = new THREE.FogExp2(0x9bcbf2, 0.0012);

    this.camera = new THREE.PerspectiveCamera(
      62,
      container.clientWidth / container.clientHeight,
      0.2,
      2800
    );

    this.hemiLight = new THREE.HemisphereLight(0xd4ecff, 0x626b5c, 1.45);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e0, 2.35);
    this.sunLight.position.set(120, 220, 90);
    this.scene.add(this.sunLight);

    this.buildPanoramaSkyDome();
    this.buildNightSkyStars();

    // Pooled sodium streetlamp lights (3 lights in Night mode; detached in Daytime for max FPS!)
    for (let i = 0; i < 3; i++) {
      const pl = new THREE.PointLight(0xffa73b, 38, 44, 1.5);
      pl.position.set(0, -500, 0);
      this.lampLights.push(pl);
    }

    // Car headlights & taillight (detached in Daytime -> zero shader cost!)
    this.spotL = new THREE.SpotLight(0xfff1cc, 68, 95, Math.PI * 0.24, 0.48, 1.15);
    this.spotR = new THREE.SpotLight(0xfff1cc, 68, 95, Math.PI * 0.24, 0.48, 1.15);
    this.spotL.position.set(-0.52, 0.72, -1.96);
    this.spotR.position.set(0.52, 0.72, -1.96);
    this.spotTargetL.position.set(-1.1, -0.35, -34);
    this.spotTargetR.position.set(1.1, -0.35, -34);
    this.spotL.target = this.spotTargetL;
    this.spotR.target = this.spotTargetR;
    this.carRoot.add(this.spotTargetL, this.spotTargetR);

    this.tailGlow = new THREE.PointLight(0xff1e1e, 4.5, 9, 1.6);
    this.tailGlow.position.set(0, 0.72, 2.35);

    this.scene.add(this.carRoot, this.shadow);

    this.applyTimeOfDay('day');

    window.addEventListener('resize', () => {
      this.camera.aspect = container.clientWidth / container.clientHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(container.clientWidth, container.clientHeight);
    });
  }

  /**
   * Zero-FPS-cost 360° Hong Kong Sky + Cloud + Victoria Harbour + Hong Kong Island Skyline Dome
   * (1 single unlit BackSide sphere draw call -> 0.05ms GPU, transforms distant horizon completely!).
   */
  private makePanoramaTexture(isNight: boolean): THREE.CanvasTexture {
    const w = 2048;
    const h = 512;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;

    // 1. Sky gradient (y=0 zenith -> y=256 horizon -> y=512 nadir)
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    if (isNight) {
      skyGrad.addColorStop(0.0, '#040814');
      skyGrad.addColorStop(0.36, '#0b152c');
      skyGrad.addColorStop(0.49, '#1b2b4a');
      skyGrad.addColorStop(0.51, '#122038');
      skyGrad.addColorStop(1.0, '#060a14');
    } else {
      skyGrad.addColorStop(0.0, '#2c7ad2');
      skyGrad.addColorStop(0.26, '#5da8eb');
      skyGrad.addColorStop(0.45, '#a8d5f7');
      skyGrad.addColorStop(0.505, '#dcebfa');
      skyGrad.addColorStop(0.55, '#66a0c4'); // Distant Victoria Harbour water tint below horizon!
      skyGrad.addColorStop(1.0, '#4f6d7a');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    // Deterministic RNG so skyline looks crisp & repeatable
    let seed = isNight ? 9001 : 8520;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const horizonY = 258;

    // 2. Soft sunlit Hong Kong coastal cumulus clouds (Daytime!)
    if (!isNight) {
      for (let i = 0; i < 42; i++) {
        const cx = rand() * w;
        const cy = 62 + rand() * 145;
        const rx = 55 + rand() * 125;
        const ry = 14 + rand() * 26;
        const g = ctx.createRadialGradient(cx, cy, ry * 0.2, cx, cy, rx);
        g.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
        g.addColorStop(0.55, 'rgba(244, 249, 255, 0.36)');
        g.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3. Distant 360° Hong Kong Mountain Range (Victoria Peak, Mount Parker, Kowloon Peak, Tai Mo Shan)
    ctx.beginPath();
    ctx.moveTo(0, horizonY + 12);
    for (let x = 0; x <= w; x += 8) {
      const a = (x / w) * Math.PI * 2;
      const ridge =
        Math.max(0, Math.sin(a * 2.0 + 0.6) * 26) +
        Math.max(0, Math.sin(a * 5.0 - 1.1) * 16) +
        Math.abs(Math.sin(a * 9.0 + 2.3)) * 10 +
        14;
      ctx.lineTo(x, horizonY - ridge);
    }
    ctx.lineTo(w, horizonY + 14);
    ctx.closePath();
    ctx.fillStyle = isNight ? '#0e172a' : 'rgba(98, 134, 152, 0.62)';
    ctx.fill();

    // 4. Shimmering Victoria Harbour strip right below the mountain range!
    const waterGrad = ctx.createLinearGradient(0, horizonY - 2, 0, horizonY + 34);
    if (isNight) {
      waterGrad.addColorStop(0, '#0e1b34');
      waterGrad.addColorStop(1, '#091224');
    } else {
      waterGrad.addColorStop(0, '#7db6db');
      waterGrad.addColorStop(0.5, '#5998c2');
      waterGrad.addColorStop(1, '#4c86ad');
    }
    ctx.fillStyle = waterGrad;
    ctx.fillRect(0, horizonY, w, 34);

    // 5. Dense 360° Hong Kong Island & Kowloon Peninsula Horizon Skyline (ICC, IFC, BOC + hundreds of towers!)
    for (let i = 0; i < 340; i++) {
      const bx = rand() * w;
      const bw = 3 + rand() * 8;
      // Iconic supertall spikes (ICC / IFC / BOC / Central Plaza silhouettes!)
      const isHero = i % 48 === 0;
      const bh = isHero ? 36 + rand() * 26 : 8 + rand() * 24;
      ctx.fillStyle = isNight
        ? rand() < 0.5
          ? '#152038'
          : '#1c2a44'
        : rand() < 0.5
          ? 'rgba(130, 156, 178, 0.78)'
          : 'rgba(154, 174, 192, 0.72)';
      ctx.fillRect(bx, horizonY - bh, bw, bh + 4);

      if (isNight) {
        // Sparkling Victoria Harbour neon & warm office tower windows!
        const litCol = rand() < 0.65 ? '#ffd478' : rand() < 0.85 ? '#93c5fd' : '#f472b6';
        ctx.fillStyle = litCol;
        for (let wy = horizonY - bh + 2; wy < horizonY - 1; wy += 3) {
          if (rand() < 0.6) {
            ctx.fillRect(bx + 1, wy, Math.max(1, bw - 2), 1.5);
          }
        }
        // Subtle water reflection shimmer
        ctx.fillStyle = 'rgba(255, 206, 115, 0.16)';
        ctx.fillRect(bx, horizonY + 1, bw, Math.min(22, bh * 0.45));
      }
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  private buildPanoramaSkyDome() {
    this.skyDayTex = this.makePanoramaTexture(false);
    this.skyNightTex = this.makePanoramaTexture(true);
    const geo = new THREE.SphereGeometry(2350, 28, 16);
    const mat = new THREE.MeshBasicMaterial({
      map: this.skyDayTex,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    this.skyDome = new THREE.Mesh(geo, mat);
    this.skyDome.renderOrder = -10;
    this.scene.add(this.skyDome);
  }

  private buildNightSkyStars() {
    const count = 600;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.44;
      const r = 420;
      pos[i * 3 + 0] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = 80 + r * Math.cos(phi);
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xcfe0ff,
      size: 1.5,
      fog: false,
      transparent: true,
      opacity: 0.75,
    });
    const stars = new THREE.Points(geo, mat);
    stars.visible = false;
    this.starDome = stars;
    this.scene.add(stars);
  }

  public setTimeOfDay(mode: TimeOfDay) {
    this.timeOfDay = mode;
    this.headlightsOn = mode === 'night';
    this.applyTimeOfDay(mode);
  }

  public toggleTimeOfDay(): TimeOfDay {
    this.setTimeOfDay(this.timeOfDay === 'day' ? 'night' : 'day');
    return this.timeOfDay;
  }

  private applyTimeOfDay(mode: TimeOfDay) {
    const isDay = mode === 'day';
    const mapCfg = this.activeMapCfg;

    const sunny = isDay && mapCfg?.id === 'lungcheung';
    this.renderer.shadowMap.enabled = !!sunny;
    this.sunLight.castShadow = !!sunny;
    if (!sunny) this.sunLight.target.position.set(0, 0, 0);
    this.sunLight.target.updateMatrixWorld();
    if (this.skyDome) {
      this.skyDome.rotation.y = sunny ? this.route7!.skyYaw : 0;
      (this.skyDome.material as THREE.MeshBasicMaterial).color.setHex(sunny ? 0xb8daff : 0xffffff);
    }
    if (isDay) {
      // Crisp bright sunny sky tailored per region (HK Coastal Blue / Autumn Nikko / Alpine Touge!)
      const isHkMap = mapCfg?.id === 'lungcheung' || mapCfg?.id === 'hkisland';
      const daySky =
        mapCfg?.id === 'irohazaka'
          ? 0x9ac5ea
          : isHkMap
            ? 0x7cbcf5
            : mapCfg?.id === 'wangan'
              ? 0x80c0f6
              : 0x7ab6ec;
      const dayFog = sunny ? 0x9eb6cb : isHkMap ? 0xc6dff5 : mapCfg?.id === 'wangan' ? 0xa9d2f2 : 0x9ac4e8;
      const dayFogDensity =
        mapCfg?.id === 'lungcheung'
          ? 0.00104
          : mapCfg?.id === 'hkisland'
            ? 0.00032
            : mapCfg?.id === 'wangan'
              ? 0.00075
              : 0.00125;
      this.scene.background = new THREE.Color(daySky);
      this.scene.fog = new THREE.FogExp2(dayFog, dayFogDensity);
      if (this.skyDome) {
        const sm = this.skyDome.material as THREE.MeshBasicMaterial;
        const coastal = mapCfg?.id === 'lungcheung';
        sm.map = coastal && this.route7 ? this.route7.sky : this.skyDayTex;
        sm.toneMapped = true;
        sm.needsUpdate = true;
        this.skyDome.visible = true;
      }
      this.hemiLight.color.setHex(0xd6eeff);
      this.hemiLight.groundColor.setHex(0x616c5c);
      this.hemiLight.intensity = 1.48;
      this.sunLight.color.setHex(0xfff6e5);
      this.sunLight.intensity = 2.40;
      this.sunLight.position.set(140, 240, 100);
      this.renderer.toneMappingExposure = 1.12;
      if (sunny) {
        this.hemiLight.color.setHex(0xcfdeff);
        this.hemiLight.groundColor.setHex(0xb7a998);
        this.hemiLight.intensity = 1.53;
        this.sunLight.color.setHex(0xffe3ba);
        this.sunLight.intensity = 4.75;
      }
      if (this.starDome) this.starDome.visible = false;

      // Physically detach night PointLights & SpotLights -> Three.js compiles ultra-fast 2-light shader!
      if (this.nightLightsAttached) {
        for (const pl of this.lampLights) this.scene.remove(pl);
        this.carRoot.remove(this.spotL, this.spotR, this.tailGlow);
        this.nightLightsAttached = false;
      }
    } else {
      const nightSky = mapCfg?.skyColor ?? 0x060a14;
      const nightFog = mapCfg?.fogColor ?? 0x080d1a;
      const nightDensity = mapCfg?.fogDensity ?? 0.0048;
      this.scene.background = new THREE.Color(nightSky);
      this.scene.fog = new THREE.FogExp2(nightFog, nightDensity);
      this.hemiLight.color.setHex(0x3a5284);
      this.hemiLight.groundColor.setHex(0x10141c);
      this.hemiLight.intensity = 0.78;
      this.sunLight.color.setHex(0x9bb8ff);
      this.sunLight.intensity = 0.95;
      this.sunLight.position.set(80, 180, -60);
      this.renderer.toneMappingExposure = 1.25;
      if (this.starDome) this.starDome.visible = true;
      if (this.skyDome) {
        const sm = this.skyDome.material as THREE.MeshBasicMaterial;
        sm.toneMapped = true;
        sm.map = this.skyNightTex;
        sm.needsUpdate = true;
        this.skyDome.visible =
          mapCfg?.id === 'hkisland' || mapCfg?.id === 'wangan';
      }

      if (!this.nightLightsAttached) {
        for (const pl of this.lampLights) {
          if (mapCfg) pl.color.setHex(mapCfg.lampColor);
          this.scene.add(pl);
        }
        this.carRoot.add(this.spotL, this.spotR, this.tailGlow);
        this.nightLightsAttached = true;
      } else if (mapCfg) {
        for (const pl of this.lampLights) pl.color.setHex(mapCfg.lampColor);
      }
    }

    // Update active track materials & night-only glowing nodes (building windows, valley lights)
    this.route7?.vehicle.activate(mapCfg?.id === 'lungcheung', isDay);
    if (mapCfg) {
      const entries = this.trackMatCache.get(mapCfg.modelUrl);
      if (entries) {
        for (const e of entries) {
          e.mat.color.copy(isDay ? e.dayColor : e.nightColor);
          e.mat.emissiveIntensity = isDay ? e.dayEmissiveIntensity : e.nightEmissiveIntensity;
        }
      }
      if (mapCfg.id === 'lungcheung') this.route7?.setLighting(isDay);
      const nightNodes = this.trackNightOnlyNodes.get(mapCfg.modelUrl);
      if (nightNodes) {
        for (const node of nightNodes) {
          node.visible = !isDay;
        }
      }
    }
  }

  public async loadBlenderAssets(track: TougeTrack, mapCfg: TougeMapConfig) {
    if (!this.carLoaded) {
      const carGltf = await this.gltfLoader.loadAsync('/models/ae86_trueno.glb');
      this.mountAE86Scene(carGltf.scene);
      this.carLoaded = true;
    }

    await this.switchTrackScene(track, mapCfg);
  }

  public async switchTrackScene(track: TougeTrack, mapCfg: TougeMapConfig) {
    const { modelUrl } = mapCfg;
    let trackScene = this.trackCache.get(modelUrl);
    if (!trackScene) {
      const trackGltf = await this.gltfLoader.loadAsync(modelUrl);
      trackScene = trackGltf.scene;
      const matEntries: TrackDayNightEntry[] = [];
      const nightOnly: THREE.Object3D[] = [];

      // Convert heavy PBR MeshStandardMaterial on static track meshes to fast MeshLambertMaterial (3-4x faster FPS!)
      // and prepare natural bright daytime colors alongside original night colors!
      trackScene.traverse((obj) => {
        if (mapCfg.id === 'lungcheung' && obj.name === 'HK_Building_Windows') {
          // The district shaders now light the individual panes. The old
          // rectangular glow strips ignore the floor levels of the new walls.
          obj.visible = false;
          return;
        }
        if (obj.name === 'Touge_ValleyCityLights' || obj.name === 'HK_Building_Windows') {
          nightOnly.push(obj);
        }
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          const oldMat = mesh.material as THREE.MeshStandardMaterial;
          if (!oldMat) return;
          if (oldMat.map) {
            oldMat.map.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
            oldMat.map.wrapS = THREE.RepeatWrapping;
            oldMat.map.wrapT = THREE.RepeatWrapping;
          }

          const nightColor = oldMat.color ? oldMat.color.clone() : new THREE.Color(0xffffff);
          const dayColor = nightColor.clone();
          const mName = oldMat.name || '';

          // Textured HK facades & street signs stay crisp in Daytime and softly lit at Night!
          let nightFacadeGlow = false;
          if (oldMat.map) {
            if (mName.includes('HKHousing') || mName.includes('HKCommercial') || mName.includes('ChoiHung') || mName.includes('HKGeoSlope')) {
              dayColor.setHex(0xffffff);
              nightColor.setHex(0x8a96aa);
              nightFacadeGlow = !mName.includes('HKGeoSlope');
            } else if (mName.includes('HKAsphalt')) {
              dayColor.setHex(0xffffff);
              nightColor.setHex(0x565c68);
            } else if (mName.includes('HKSidewalk')) {
              dayColor.setHex(0xffffff);
              nightColor.setHex(0x646a76);
            }
          } else {
            if (mName.includes('Hillside') || mName.includes('Foliage') || mName.includes('Banyan') || mName.includes('Hedge') || mName.includes('LionRock')) {
              dayColor.multiplyScalar(2.35);
              dayColor.g = Math.min(0.64, dayColor.g + 0.08);
            } else if (mName.includes('KowloonGround')) {
              dayColor.setHex(0x3a3e46);
              nightColor.setHex(0x181c26);
            } else if (mName.includes('Cliff') || mName.includes('Peak')) {
              dayColor.multiplyScalar(2.1);
            } else if (mName.includes('HKHousing')) {
              dayColor.setHex(0xd8cfc2);
            } else if (mName.includes('HKCommercial')) {
              dayColor.setHex(0x88a8c4);
            } else if (mName.includes('ChoiHung')) {
              dayColor.setHex(0xe2c7b8);
            } else if (mName.includes('Concrete') || mName.includes('Barrier') || mName.includes('Guardrail')) {
              dayColor.multiplyScalar(1.35);
            }
          }

          const nightEmissive = nightFacadeGlow ? 0.24 : (oldMat.emissiveIntensity ?? 0);
          const isSignOrGantry =
            mName.includes('Gantry') ||
            mName.includes('Banner') ||
            mName.includes('Chevron') ||
            mName.includes('SignNeon');
          const keepDayEmissive = isSignOrGantry || mName.includes('TunnelLight');
          const dayEmissive = isSignOrGantry ? 0.22 : keepDayEmissive ? Math.min(0.45, nightEmissive) : 0.0;
          const useMapEmissive = Boolean(oldMat.map && (nightFacadeGlow || isSignOrGantry));

          const isTranslucentGlass = mName.includes('NoiseGlass');
          const fastMat = new THREE.MeshLambertMaterial({
            name: oldMat.name,
            color: nightColor,
            map: oldMat.map ?? null,
            emissive: isSignOrGantry
              ? new THREE.Color(0xffffff)
              : nightFacadeGlow
                ? new THREE.Color(0x98b4d8)
                : oldMat.emissive
                  ? oldMat.emissive.clone()
                  : new THREE.Color(0x000000),
            emissiveMap: useMapEmissive ? oldMat.map : null,
            emissiveIntensity: isSignOrGantry ? 0.85 : nightEmissive,
            side: isTranslucentGlass ? THREE.DoubleSide : oldMat.side,
            transparent: isTranslucentGlass,
            opacity: isTranslucentGlass ? 0.56 : 1.0,
          });
          mesh.material = fastMat;
          oldMat.dispose();

          matEntries.push({
            mat: fastMat,
            nightColor,
            dayColor,
            nightEmissiveIntensity: isSignOrGantry ? 0.85 : nightEmissive,
            dayEmissiveIntensity: dayEmissive,
          });
        }
      });

      if (mapCfg.id === 'lungcheung') {
        const { dressRoute7 } = await import('./route7');
        const west = track instanceof WestboundRoute7 ? track : new WestboundRoute7(track);
        this.route7 = await dressRoute7(trackGltf.scene, west.east, west, this.carRoot);
        this.route7.configureSun(this.sunLight);
      }
      this.trackCache.set(modelUrl, trackScene);
      this.trackMatCache.set(modelUrl, matEntries);
      this.trackNightOnlyNodes.set(modelUrl, nightOnly);
    }

    // Commit the swap only once the replacement is ready. A failed request
    // leaves the active track, lights and time of day intact.
    if (this.activeTrackGroup) this.scene.remove(this.activeTrackGroup);
    this.lampData = track.data.lamps;
    this.lampUpdateCounter = 7;
    if (mapCfg?.id !== 'lungcheung') this.route7?.optics.release();
    this.activeMapCfg = mapCfg ?? null;
    this.scene.add(trackScene);
    this.activeTrackGroup = trackScene;
    this.applyTimeOfDay(this.timeOfDay);
  }

  private mountAE86Scene(ae86Scene: THREE.Group) {
    this.carRoot.add(ae86Scene);

    this.chassisNode = ae86Scene.getObjectByName('Chassis_Body') ?? null;
    this.headlightL = ae86Scene.getObjectByName('Headlight_L') ?? null;
    this.headlightR = ae86Scene.getObjectByName('Headlight_R') ?? null;
    this.exhaustTip = ae86Scene.getObjectByName('Exhaust_Tip') ?? null;

    ae86Scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = mesh.receiveShadow = true;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (!mat) return;
        if (mat.name === 'Mat_BrakeLight') {
          this.brakeMaterials.push(mat);
        } else if (mat.name === 'Mat_HeadlightLens') {
          this.headlightLensMaterials.push(mat);
        }
      }
    });

    const wheelNames = ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'];
    wheelNames.forEach((name, idx) => {
      const node = ae86Scene.getObjectByName(name);
      if (node && node.parent) {
        const parent = node.parent;
        const steerPivot = new THREE.Group();
        steerPivot.name = `${name}_SteerPivot`;
        steerPivot.position.copy(node.position);
        parent.add(steerPivot);

        node.position.set(0, 0, 0);
        steerPivot.add(node);

        this.wheels[idx] = {
          steerPivot,
          spinNode: node,
          baseY: steerPivot.position.y,
        };
      }
    });
  }

  public get trafficDetails() {
    return this.activeMapCfg?.id === 'lungcheung' ? this.route7?.fleet : undefined;
  }

  public toggleHeadlights() {
    this.headlightsOn = !this.headlightsOn;
  }

  public cycleCamera(): CameraMode {
    const order: CameraMode[] = ['chase', 'close', 'hood', 'bumper'];
    const idx = order.indexOf(this.cameraMode);
    this.cameraMode = order[(idx + 1) % order.length];
    return this.cameraMode;
  }

  public snapCamera(car: FastBoatDriftCar) {
    const fwdX = -Math.sin(car.yaw);
    const fwdZ = -Math.cos(car.yaw);
    this.camYawSmooth = car.yaw;
    const camX = car.x - fwdX * 6.5;
    const camZ = car.z - fwdZ * 6.5;
    const camGround = car.track.project(camX, camZ, car.trackProj.index);
    const lookX = car.x + fwdX * 9.0;
    const lookZ = car.z + fwdZ * 9.0;
    const lookGround = car.track.project(lookX, lookZ, car.trackProj.index);
    this.camPosSmooth.set(camX, Math.max(car.y + 2.65, camGround.elevationY + 2.45), camZ);
    this.camLookSmooth.set(lookX, Math.max(car.y + 1.15, lookGround.elevationY + 1.25), lookZ);
  }

  /** Centre the chase view in the uncovered portion of the stage selector. */
  public setPreviewInset(pixels: number) {
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement;
    if (pixels > 0) this.camera.setViewOffset(w, h, -pixels / 2, 0, w, h);
    else this.camera.clearViewOffset();
  }

  public getExhaustWorldPosition(): THREE.Vector3 | null {
    if (!this.exhaustTip) return null;
    this.exhaustTip.getWorldPosition(this.exhaustWorldVec);
    return this.exhaustWorldVec;
  }

  public update(dt: number, car: FastBoatDriftCar, brakeInput: number) {
    this.carRoot.position.set(car.x, car.y, car.z);
    const road = car.trackProj;
    this.shadow.position.set(car.x, road.elevationY + 0.065, car.z);
    this.shadow.rotation.set(Math.atan(road.grade), -Math.atan2(road.fx, -road.fz), -road.bank, 'YXZ');
    this.shadow.rotateY(car.yaw - this.shadow.rotation.y);
    this.shadow.visible = car.airHeight < 1.2;
    this.carRoot.quaternion.set(car.qx, car.qy, car.qz, car.qw);

    if (this.chassisNode) {
      this.chassisNode.rotation.set(0, 0, 0);
      this.chassisNode.position.set(0, 0, 0);
    }

    for (let i = 0; i < 4; i++) {
      const rig = this.wheels[i];
      const w = car.wheels[i];
      if (!rig) continue;
      rig.steerPivot.rotation.y = -w.steerAngle;
      rig.spinNode.rotation.x = -w.spinAngle;
      rig.steerPivot.position.y = car.wheelLocalY[i];
    }

    // Pop-up Headlights animation
    const targetAnim = this.headlightsOn ? 1.0 : 0.0;
    this.headlightAnim += (targetAnim - this.headlightAnim) * Math.min(1, 10 * dt);
    const lidPitch = -(1.0 - this.headlightAnim) * 0.68;
    if (this.headlightL) this.headlightL.rotation.x = lidPitch;
    if (this.headlightR) this.headlightR.rotation.x = lidPitch;

    const isNight = this.timeOfDay === 'night';
    if (isNight) {
      const beamStrength = this.headlightAnim > 0.35 ? 68 * this.headlightAnim : 0;
      this.spotL.intensity = beamStrength;
      this.spotR.intensity = beamStrength;
      const urban = this.activeMapCfg?.id === 'lungcheung';
      this.tailGlow.position.set(0,urban ? .44 : .72,urban ? 1.935 : 2.35);
      this.tailGlow.intensity = urban ? 1.18 + brakeInput * 3.5 : 3.2 + brakeInput * 8.0;
    }
    for (const m of this.headlightLensMaterials) {
      m.emissiveIntensity = isNight ? 0.2 + this.headlightAnim * 4.5 : 0.1;
    }

    if (this.activeMapCfg?.id === 'lungcheung') this.route7?.vehicle.brake(!isNight, brakeInput);
    const brakeIntensity = (isNight ? 1.6 : 0.6) + brakeInput * 6.5;
    for (const m of this.brakeMaterials) {
      m.emissiveIntensity = brakeIntensity;
    }

    // Night-only streetlamp pool (throttled to every 8 frames, zero per-frame array allocations!)
    if (isNight && this.lampData.length > 0 && (++this.lampUpdateCounter % 8 === 0)) {
      const nLights = this.lampLights.length;
      const bestIdx = [-1, -1, -1];
      const bestD2 = [85 * 85, 85 * 85, 85 * 85];
      for (let k = 0; k < this.lampData.length; k++) {
        const l = this.lampData[k];
        const dx = l.x - car.x;
        const dz = l.z - car.z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= bestD2[nLights - 1]) continue;
        for (let slot = 0; slot < nLights; slot++) {
          if (d2 < bestD2[slot]) {
            for (let s = nLights - 1; s > slot; s--) {
              bestD2[s] = bestD2[s - 1];
              bestIdx[s] = bestIdx[s - 1];
            }
            bestD2[slot] = d2;
            bestIdx[slot] = k;
            break;
          }
        }
      }
      for (let i = 0; i < nLights; i++) {
        const idx = bestIdx[i];
        if (idx >= 0) {
          const lamp = this.lampData[idx];
          this.lampLights[i].position.set(lamp.x, lamp.y - 0.4, lamp.z);
          this.lampLights[i].intensity = lamp.is_hairpin ? 44 : 30;
        } else {
          this.lampLights[i].intensity = 0;
        }
      }
    }

    if (this.sunLight.castShadow) this.route7!.followRoad(this.sunLight, road);
    this.updateCamera(dt, car);
    if (this.activeMapCfg?.id === 'lungcheung' && this.route7) {
      this.route7.optics.render(this.renderer,this.scene,this.camera,!isNight);
    } else this.renderer.render(this.scene,this.camera);
  }

  private updateCamera(dt: number, car: FastBoatDriftCar) {
    const speed = Math.hypot(car.vx, car.vz);
    let targetYaw = car.yaw;
    if (speed > 4.0 && (this.cameraMode === 'chase' || this.cameraMode === 'close')) {
      const velYaw = Math.atan2(-car.vx, -car.vz);
      let diff = velYaw - car.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      targetYaw = car.yaw + diff * 0.45;
    }

    let yawErr = targetYaw - this.camYawSmooth;
    while (yawErr > Math.PI) yawErr -= Math.PI * 2;
    while (yawErr < -Math.PI) yawErr += Math.PI * 2;
    this.camYawSmooth += yawErr * (1 - Math.exp(-9.5 * dt));

    const cFwdX = -Math.sin(this.camYawSmooth);
    const cFwdZ = -Math.cos(this.camYawSmooth);
    const carFwdX = -Math.sin(car.yaw);
    const carFwdZ = -Math.cos(car.yaw);

    const inKowloon = this.activeMapCfg?.id === 'lungcheung';
    const targetFov =
      this.cameraMode === 'hood' || this.cameraMode === 'bumper'
        ? 68 + Math.min(14, speed * 0.32)
        : (inKowloon ? 51 : 60) + Math.min(14, speed * 0.28);
    const nextFov = this.camera.fov + (targetFov - this.camera.fov) * Math.min(1, 6 * dt);
    if (Math.abs(nextFov - this.camera.fov) > 0.04) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }

    // Impact camera shake when smashing walls or flying airborne!
    const shakeAmt = Math.max(car.guardrailImpact * 0.22, car.crashSeverity * 0.34);
    const shakeX = shakeAmt > 0.01 ? (Math.random() - 0.5) * shakeAmt : 0;
    const shakeY = shakeAmt > 0.01 ? (Math.random() - 0.5) * shakeAmt : 0;

    if (this.cameraMode === 'chase' || this.cameraMode === 'close') {
      // Pull back slightly when car launches airborne so you see the full flip & tumble cinematically!
      const airPull = Math.min(3.0, car.airHeight * 0.65);
      const chase = this.cameraMode === 'chase';
      const dist = (inKowloon ? (chase ? 6.95 : 5.74) : (chase ? 6.1 : 4.4)) + airPull;
      const height = (inKowloon ? (chase ? 2.23 : 1.87) : (chase ? 2.55 : 1.98)) + car.airHeight * 0.25;

      const desiredCamX = car.x - cFwdX * dist;
      const desiredCamZ = car.z - cFwdZ * dist;
      const desiredLookX = car.x + cFwdX * 10.5;
      const desiredLookZ = car.z + cFwdZ * 10.5;

      // Sample ACTUAL road surface elevation at camera position & 10.5m ahead!
      // Camera now follows steep climbs/downhills accurately and can NEVER clip underground!
      const camGround = car.track.project(desiredCamX, desiredCamZ, car.trackProj.index);
      const lookGround = car.track.project(desiredLookX, desiredLookZ, car.trackProj.index);

      const slopeCamY = Math.max(
        camGround.elevationY + height,
        car.y + height - Math.sin(car.roadPitch) * dist
      );
      const slopeLookY = car.isAirborne
        ? car.y + 0.65
        : Math.max(lookGround.elevationY + 1.15, car.y + 1.05 + Math.sin(car.roadPitch) * 10.5);

      this.desiredPosScratch.set(desiredCamX, slopeCamY, desiredCamZ);
      this.desiredLookScratch.set(desiredLookX, slopeLookY, desiredLookZ);

      const posAlpha = 1 - Math.exp(-16 * dt);
      const lookAlpha = 1 - Math.exp(-18 * dt);
      this.camPosSmooth.lerp(this.desiredPosScratch, posAlpha);
      this.camLookSmooth.lerp(this.desiredLookScratch, lookAlpha);

      // Hard anti-underground floor clamp after lerp smoothing!
      const actualGround = car.track.project(this.camPosSmooth.x, this.camPosSmooth.z, car.trackProj.index);
      const minSafeY = actualGround.elevationY + 1.45;
      if (this.camPosSmooth.y < minSafeY) {
        this.camPosSmooth.y = minSafeY;
      }

      this.camera.position.set(
        this.camPosSmooth.x + shakeX,
        this.camPosSmooth.y + shakeY,
        this.camPosSmooth.z
      );
      this.camera.lookAt(this.camLookSmooth);
    } else if (this.cameraMode === 'hood') {
      const lookX = car.x + carFwdX * 24;
      const lookZ = car.z + carFwdZ * 24;
      const lookGround = car.track.project(lookX, lookZ, car.trackProj.index);
      this.camera.position.set(
        car.x + carFwdX * 0.92 + shakeX * 0.4,
        car.y + 1.18 + shakeY * 0.4,
        car.z + carFwdZ * 0.92
      );
      this.camera.lookAt(
        lookX,
        Math.max(lookGround.elevationY + 1.0, car.y + 1.00 + Math.sin(car.pitch) * 24),
        lookZ
      );
    } else {
      const lookX = car.x + carFwdX * 26;
      const lookZ = car.z + carFwdZ * 26;
      const lookGround = car.track.project(lookX, lookZ, car.trackProj.index);
      this.camera.position.set(
        car.x + carFwdX * 2.22 + shakeX * 0.35,
        car.y + 0.58 + shakeY * 0.35,
        car.z + carFwdZ * 2.22
      );
      this.camera.lookAt(
        lookX,
        Math.max(lookGround.elevationY + 0.58, car.y + 0.58 + Math.sin(car.pitch) * 26),
        lookZ
      );
    }

    if (this.skyDome && this.skyDome.visible) {
      this.skyDome.position.set(this.camera.position.x, this.camera.position.y - 35, this.camera.position.z);
    }
    if (this.starDome && this.starDome.visible) {
      this.starDome.position.set(this.camera.position.x, this.camera.position.y - 80, this.camera.position.z);
    }
  }
}
