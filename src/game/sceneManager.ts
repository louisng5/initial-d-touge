import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DriftCarPhysics } from '../physics/carPhysics';
import { TrackLamp } from '../physics/types';

export type CameraMode = 'chase' | 'close' | 'hood' | 'bumper';

interface WheelRig {
  steerPivot: THREE.Object3D;
  spinNode: THREE.Object3D;
  baseY: number;
}

export class TougeSceneManager {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;

  private carRoot = new THREE.Group();
  private chassisNode: THREE.Object3D | null = null;
  private headlightL: THREE.Object3D | null = null;
  private headlightR: THREE.Object3D | null = null;
  private exhaustTip: THREE.Object3D | null = null;
  private brakeMaterials: THREE.MeshStandardMaterial[] = [];
  private headlightLensMaterials: THREE.MeshStandardMaterial[] = [];
  private wheels: (WheelRig | null)[] = [null, null, null, null];

  // Dynamic vehicle lights
  private spotL: THREE.SpotLight;
  private spotR: THREE.SpotLight;
  private spotTargetL = new THREE.Object3D();
  private spotTargetR = new THREE.Object3D();
  private tailGlow: THREE.PointLight;

  // Dynamic pooled streetlamps (6 nearest Akina sodium lamps!)
  private lampLights: THREE.PointLight[] = [];
  private lampData: TrackLamp[] = [];

  // Headlight pop-up animation (1 = open, 0 = closed / Blind Attack!)
  public headlightsOn = true;
  private headlightAnim = 1.0;

  // Camera
  public cameraMode: CameraMode = 'chase';
  private camPosSmooth = new THREE.Vector3(0, 120, -10);
  private camLookSmooth = new THREE.Vector3(0, 118, -22);
  private camYawSmooth = 0;

  private exhaustWorldVec = new THREE.Vector3();

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    // Deep moonlit Mt. Akina night touge atmosphere
    this.scene.background = new THREE.Color(0x060a14);
    this.scene.fog = new THREE.FogExp2(0x080d1a, 0.0068);

    this.camera = new THREE.PerspectiveCamera(
      62,
      container.clientWidth / container.clientHeight,
      0.15,
      550
    );

    // Night moon ambient + directional rim light so Panda Trueno silhouette gleams cleanly at night!
    const hemi = new THREE.HemisphereLight(0x3a5284, 0x10141c, 0.72);
    this.scene.add(hemi);

    const moon = new THREE.DirectionalLight(0x9bb8ff, 0.95);
    moon.position.set(80, 180, -60);
    this.scene.add(moon);

    this.buildNightSkyStars();

    // Pooled sodium streetlamp lights
    for (let i = 0; i < 6; i++) {
      const pl = new THREE.PointLight(0xffa73b, 38, 42, 1.5);
      pl.position.set(0, -500, 0);
      this.scene.add(pl);
      this.lampLights.push(pl);
    }

    // Car headlights (dual SpotLights casting bright warm halogen beams down Mt. Akina!)
    this.spotL = new THREE.SpotLight(0xfff1cc, 68, 95, Math.PI * 0.24, 0.48, 1.15);
    this.spotR = new THREE.SpotLight(0xfff1cc, 68, 95, Math.PI * 0.24, 0.48, 1.15);
    this.spotL.position.set(-0.52, 0.72, -1.96);
    this.spotR.position.set(0.52, 0.72, -1.96);
    this.spotTargetL.position.set(-1.1, -0.35, -34);
    this.spotTargetR.position.set(1.1, -0.35, -34);
    this.spotL.target = this.spotTargetL;
    this.spotR.target = this.spotTargetR;
    this.carRoot.add(this.spotL, this.spotR, this.spotTargetL, this.spotTargetR);

    // Warm red taillight glow behind AE86
    this.tailGlow = new THREE.PointLight(0xff1e1e, 4.5, 9, 1.6);
    this.tailGlow.position.set(0, 0.72, 2.35);
    this.carRoot.add(this.tailGlow);

    this.scene.add(this.carRoot);

    window.addEventListener('resize', () => {
      this.camera.aspect = container.clientWidth / container.clientHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(container.clientWidth, container.clientHeight);
    });
  }

  private buildNightSkyStars() {
    const count = 900;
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
    this.scene.add(stars);
  }

  public async loadBlenderAssets(lamps: TrackLamp[]) {
    this.lampData = lamps;
    const loader = new GLTFLoader();

    const [trackGltf, carGltf] = await Promise.all([
      loader.loadAsync('/models/akina_downhill.glb'),
      loader.loadAsync('/models/ae86_trueno.glb'),
    ]);

    // Tune track materials for crisp night visibility
    trackGltf.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat && mat.map) {
          mat.map.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
          mat.map.wrapS = THREE.RepeatWrapping;
          mat.map.wrapT = THREE.RepeatWrapping;
        }
      }
    });
    this.scene.add(trackGltf.scene);

    // Mount Blender AE86 scene inside carRoot
    const ae86Scene = carGltf.scene;
    this.carRoot.add(ae86Scene);

    // Extract articulated Blender hierarchy nodes!
    this.chassisNode = ae86Scene.getObjectByName('Chassis_Body') ?? null;
    this.headlightL = ae86Scene.getObjectByName('Headlight_L') ?? null;
    this.headlightR = ae86Scene.getObjectByName('Headlight_R') ?? null;
    this.exhaustTip = ae86Scene.getObjectByName('Exhaust_Tip') ?? null;

    // Collect brake light & headlight lens materials for dynamic glow
    ae86Scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (!mat) return;
        if (mat.name === 'Mat_BrakeLight') {
          this.brakeMaterials.push(mat);
        } else if (mat.name === 'Mat_HeadlightLens') {
          this.headlightLensMaterials.push(mat);
        }
      }
    });

    // Wrap each Blender wheel node (Wheel_FL/FR/RL/RR) in a clean steerPivot -> spinNode hierarchy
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

  public toggleHeadlights() {
    this.headlightsOn = !this.headlightsOn;
  }

  public cycleCamera(): CameraMode {
    const order: CameraMode[] = ['chase', 'close', 'hood', 'bumper'];
    const idx = order.indexOf(this.cameraMode);
    this.cameraMode = order[(idx + 1) % order.length];
    return this.cameraMode;
  }

  public snapCamera(car: DriftCarPhysics) {
    const fwdX = -Math.sin(car.yaw);
    const fwdZ = -Math.cos(car.yaw);
    this.camYawSmooth = car.yaw;
    this.camPosSmooth.set(car.x - fwdX * 6.5, car.y + 2.4, car.z - fwdZ * 6.5);
    this.camLookSmooth.set(car.x + fwdX * 8, car.y + 0.8, car.z + fwdZ * 8);
  }

  public getExhaustWorldPosition(): THREE.Vector3 | null {
    if (!this.exhaustTip) return null;
    this.exhaustTip.getWorldPosition(this.exhaustWorldVec);
    return this.exhaustWorldVec;
  }

  public update(dt: number, car: DriftCarPhysics, brakeInput: number) {
    // 1. Place carRoot on road surface with road slope + yaw
    const groundY = car.y - car.spec.cgHeight;
    this.carRoot.position.set(car.x, groundY, car.z);
    // Apply world YXZ Euler: yaw first, then road pitch & road bank
    this.carRoot.rotation.order = 'YXZ';
    this.carRoot.rotation.set(car.roadPitch, car.yaw, car.roadRoll);

    // 2. Apply dynamic suspension dive/squat (pitch) & body roll ONLY to Chassis_Body!
    if (this.chassisNode) {
      this.chassisNode.rotation.order = 'YXZ';
      this.chassisNode.rotation.set(car.pitch * 1.45, 0, -car.roll * 1.55);
      // Slight vertical heave from average suspension compression
      const avgComp =
        (car.wheels[0].compression +
          car.wheels[1].compression +
          car.wheels[2].compression +
          car.wheels[3].compression) *
        0.25;
      this.chassisNode.position.y = (0.072 - avgComp) * 0.6;
    }

    // 3. Animate 4 articulated Watanabe wheels (steering, spinning, suspension compression & gutter drop!)
    for (let i = 0; i < 4; i++) {
      const rig = this.wheels[i];
      const w = car.wheels[i];
      if (!rig) continue;
      // Verified sign: +steerAngle (right) = -Y rotation in Three.js
      rig.steerPivot.rotation.y = -w.steerAngle;
      // Verified sign: +spinAngle (forward along -Z) = -X rotation in Three.js
      rig.spinNode.rotation.x = -w.spinAngle;
      // Vertical wheel travel + visible drop when hooked into the Akina gutter!
      const gutterVisualDrop = w.inGutter ? -0.11 : 0.0;
      rig.steerPivot.position.y = rig.baseY + (w.compression - 0.072) * 0.65 + gutterVisualDrop;
    }

    // 4. Pop-up Headlights animation (smooth open/close + Blind Attack!)
    const targetAnim = this.headlightsOn ? 1.0 : 0.0;
    this.headlightAnim += (targetAnim - this.headlightAnim) * Math.min(1, 10 * dt);
    // Open = 0 rad (upright as built in Blender), Closed = tilted down flush into hood (-0.68 rad)
    const lidPitch = -(1.0 - this.headlightAnim) * 0.68;
    if (this.headlightL) this.headlightL.rotation.x = lidPitch;
    if (this.headlightR) this.headlightR.rotation.x = lidPitch;

    const beamStrength = this.headlightAnim > 0.35 ? 68 * this.headlightAnim : 0;
    this.spotL.intensity = beamStrength;
    this.spotR.intensity = beamStrength;
    for (const m of this.headlightLensMaterials) {
      m.emissiveIntensity = 0.2 + this.headlightAnim * 4.5;
    }

    // 5. Dynamic Brake Lights intensity
    const brakeIntensity = 1.6 + brakeInput * 6.5;
    for (const m of this.brakeMaterials) {
      m.emissiveIntensity = brakeIntensity;
    }
    this.tailGlow.intensity = 3.2 + brakeInput * 8.0;

    // 6. Assign 6 pooled dynamic PointLights to the nearest Mt. Akina sodium streetlamps!
    if (this.lampData.length > 0) {
      const scored = this.lampData.map((l, idx) => {
        const dx = l.x - car.x;
        const dz = l.z - car.z;
        return { idx, d2: dx * dx + dz * dz };
      });
      scored.sort((a, b) => a.d2 - b.d2);
      for (let i = 0; i < this.lampLights.length; i++) {
        const s = scored[i];
        if (s && s.d2 < 85 * 85) {
          const lamp = this.lampData[s.idx];
          this.lampLights[i].position.set(lamp.x, lamp.y - 0.4, lamp.z);
          this.lampLights[i].intensity = lamp.is_hairpin ? 46 : 32;
        } else {
          this.lampLights[i].intensity = 0;
        }
      }
    }

    // 7. Drift-Reactive Camera!
    this.updateCamera(dt, car);

    this.renderer.render(this.scene, this.camera);
  }

  private updateCamera(dt: number, car: DriftCarPhysics) {
    const speed = Math.hypot(car.vx, car.vz);
    // Blend camera heading between car nose yaw and velocity direction so during a 40° drift
    // the camera gracefully swings to show BOTH the sideways AE86 AND the hairpin apex ahead!
    let targetYaw = car.yaw;
    if (speed > 4.5 && (this.cameraMode === 'chase' || this.cameraMode === 'close')) {
      const velYaw = Math.atan2(-car.vx, -car.vz);
      let diff = velYaw - car.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      targetYaw = car.yaw + diff * 0.58;
    }

    // Shortest-angle yaw smoothing
    let yawErr = targetYaw - this.camYawSmooth;
    while (yawErr > Math.PI) yawErr -= Math.PI * 2;
    while (yawErr < -Math.PI) yawErr += Math.PI * 2;
    this.camYawSmooth += yawErr * Math.min(1, 7.5 * dt);

    const cFwdX = -Math.sin(this.camYawSmooth);
    const cFwdZ = -Math.cos(this.camYawSmooth);
    const carFwdX = -Math.sin(car.yaw);
    const carFwdZ = -Math.cos(car.yaw);

    // Dynamic FOV boost with speed for visceral Touge rush!
    const targetFov =
      this.cameraMode === 'hood' || this.cameraMode === 'bumper'
        ? 68 + Math.min(14, speed * 0.35)
        : 60 + Math.min(14, speed * 0.32);
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, 6 * dt);
    this.camera.updateProjectionMatrix();

    if (this.cameraMode === 'chase' || this.cameraMode === 'close') {
      const dist = this.cameraMode === 'chase' ? 6.1 : 4.4;
      const height = this.cameraMode === 'chase' ? 2.15 : 1.55;
      const desiredPos = new THREE.Vector3(
        car.x - cFwdX * dist,
        car.y + height - car.roadPitch * 2.5,
        car.z - cFwdZ * dist
      );
      const desiredLook = new THREE.Vector3(
        car.x + cFwdX * 9.0,
        car.y + 0.65 + car.roadPitch * 4.0,
        car.z + cFwdZ * 9.0
      );
      this.camPosSmooth.lerp(desiredPos, Math.min(1, 14 * dt));
      this.camLookSmooth.lerp(desiredLook, Math.min(1, 16 * dt));
      this.camera.position.copy(this.camPosSmooth);
      this.camera.lookAt(this.camLookSmooth);
    } else if (this.cameraMode === 'hood') {
      // Classic Initial D Arcade Stage Hood Cam (see the pop-up headlights!)
      this.camera.position.set(
        car.x + carFwdX * 0.25,
        car.y + 0.72,
        car.z + carFwdZ * 0.25
      );
      this.camera.lookAt(
        car.x + carFwdX * 24,
        car.y + 0.55 + car.roadPitch * 18,
        car.z + carFwdZ * 24
      );
    } else {
      // Bumper Cam (intense low-to-tarmac touge speed!)
      this.camera.position.set(
        car.x + carFwdX * 1.95,
        car.y + 0.12,
        car.z + carFwdZ * 1.95
      );
      this.camera.lookAt(
        car.x + carFwdX * 26,
        car.y + 0.12 + car.roadPitch * 18,
        car.z + carFwdZ * 26
      );
    }
  }
}
