import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { paint } from './surface';

// A moulded reflector, black seals and clear reversing lamp under one ribbed lens.
// The second map isolates only the red stop-light area for the brake pedal.
function rearPanel(mask: boolean) {
  return paint(1536, 196, ctx => {
    ctx.fillStyle = mask ? '#000' : '#101117';
    ctx.fillRect(0, 0, 1536, 196);
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(768, 0);
      ctx.scale(side, 1);
      const optic = (x: number, y: number, w: number, h: number, bright: string, dark: string) => {
        const g = ctx.createLinearGradient(0, y, 0, y+h);
        g.addColorStop(0, dark);
        g.addColorStop(.19, bright);
        g.addColorStop(.46, dark);
        g.addColorStop(.66, bright);
        g.addColorStop(1, dark);
        ctx.fillStyle = g;
        ctx.fillRect(x,y,w,h);
        ctx.fillStyle = '#00000040';
        for (let i = 0; i < w; i += 7) ctx.fillRect(x+i,y,2,h);
        for (let i = 0; i < h; i += 8) ctx.fillRect(x,y+i,w,2);
        if (!mask) {
          ctx.fillStyle = '#ffffff57';
          ctx.fillRect(x,y+4,w,3);
        }
      };
      optic(271, 25, 311, 86, '#f72317', '#6b0614');
      optic(270, 120, 459, 39, '#b41111', '#450510');
      if (!mask) {
        optic(593,25,136,86,'#ffb21d','#9c3208');
        optic(170,61,87,64,'#fff9e6','#555a64');
      }
      ctx.restore();
    }
    if (!mask) {
      ctx.fillStyle = '#d6d3c6';
      ctx.font = 'italic 900 44px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('T R U E N O', 768, 104, 264);
      ctx.fillStyle = '#63656a';
      ctx.fillRect(25, 8, 1486, 4);
    }
  });
}

function hatchDetails() {
  const group = new THREE.Group();
  group.name = 'Hatch_trim';
  const rubber = new THREE.MeshStandardMaterial({color: 0x17191c, roughness: 0.42});
  const paintwork = new THREE.MeshStandardMaterial({color: 0xe6e6dc, roughness: 0.31});
  const metal = new THREE.MeshStandardMaterial({color: 0xb4b8c1, metalness: 0.42, roughness: 0.29});
  const bar = (x: number,y: number,z: number,w: number,h: number,d: number,finish = rubber) => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(w,h,d,1,0.007), finish);
    m.position.set(x,y,z);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
    return m;
  };
  // Rear pillars slope inward toward the roof. These coordinates follow
  // the cross-sections of Cabin_Glass in the car's local space.
  for (const side of [-1, 1]) {
    bar(0.606*side,1.118,1.303,.082,.039,1.115,paintwork).rotation.set(.385,side*.068,0,'YXZ');
    bar(0.553*side,1.129,1.303,.027,.032,1.112).rotation.set(.385,side*.066,0,'YXZ');
  }
  bar(0,1.331,.843,1.14,.029,.046).rotation.x=.385;
  bar(0,.941,1.791,1.19,.031,.076).rotation.x=.385;
  bar(0,.965,1.749,.073,.049,.059).rotation.x=.385;
  bar(-.173,.991,1.694,.38,.023,.025).rotation.set(.385,.27,0,'XYZ');
  bar(-.336,1.005,1.652,.443,.022,.028).rotation.set(.385,-.1,0,'XYZ');
  bar(0,.906,2.026,1.46,.053,.069);
  bar(0,.702,2.052,1.521,.205,.081);
  bar(0,.488,2.184,1.56,.014,.018);
  bar(0,.407,2.181,.367,.184,.006);
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.505,.186), new THREE.MeshStandardMaterial({
    map: rearPanel(false), emissiveMap: rearPanel(true), emissive: 0xff9292, roughness:.24,
  }));
  panel.receiveShadow = true;
  panel.position.set(0,.702,2.094);
  group.add(panel);
  for (const [r, z, material] of [[.061,2.223,metal],[.049,2.224,rubber]] as const) {
    const tailpipe = new THREE.Mesh(new THREE.CylinderGeometry(r,r,.11,24),material);
    tailpipe.rotation.x = Math.PI/2;
    tailpipe.position.set(.46,.235,z);
    group.add(tailpipe);
  }
  return {group, lens: panel.material};
}

// Reflection panoramas are baked from the game scene. Sample by reflected
// world direction so the horizon moves with the glass as the car turns.
// This avoids rendering six extra views per frame on mobile GPUs.
export async function vehicleFinish(car: THREE.Group) {
  const loader = new THREE.TextureLoader();
  const probes = await Promise.all(['day', 'night'].map(async time => {
    const texture = await loader.loadAsync('/route7/reflection-' + time + '.webp');
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    return texture;
  }));
  const {group, lens} = hatchDetails();
  const probe = {value: probes[0]};
  const intensity = {value: 1};
  const originals = new Map<THREE.Mesh, THREE.MeshStandardMaterial>();
  const finishes = new Map<THREE.Mesh, THREE.MeshStandardMaterial>();
  const chassis = car.getObjectByName('Chassis_Body')!;
  chassis.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return;
    const original = obj.material as THREE.MeshStandardMaterial;
    const glass = original.name === 'Mat_GlassDark';
    if (!glass && !['Mat_PandaBlack','Mat_PandaWhite','Mat_Chrome'].includes(original.name)) return;
    const mat = original.clone();
    if (glass) {
      mat.color.setHex(0x111c21);
      mat.roughness = 0.21;
      mat.transparent = false;
      mat.opacity = 1;
    }
    mat.customProgramCacheKey = () => glass ? 'r7-tint' : 'r7-lacquer';
    mat.onBeforeCompile = shader => {
      shader.uniforms.street = probe;
      shader.uniforms.strength = intensity;
      shader.vertexShader = 'varying vec3 panelPos;\n' + shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n panelPos=position;');
      shader.fragmentShader = 'uniform sampler2D street; uniform float strength; varying vec3 panelPos;\n' +
        shader.fragmentShader.replace('#include <opaque_fragment>', `
          vec3 eye = normalize(vViewPosition);
          float edge = 1.0 - clamp(dot(eye,normal),0.,1.);
          vec3 ray = reflect(-eye, normal);
          ray.x += panelPos.x * ${glass ? '0.61' : '0.21'};
          ray.y -= ${glass ? '.29' : '.06'};
          vec3 dir = inverseTransformDirection(normalize(ray), viewMatrix);
          vec2 uvStreet = vec2(atan(dir.z, dir.x) * .159155 + .5,asin(clamp(dir.y,-1.,1.)) * .31831 + .5);
          vec3 sky = texture2D(street,uvStreet,0.75).rgb;
          outgoingLight += sky * strength * (${glass ? '.29' : '.04'} + .26*pow(edge,3.));
          ${glass ? `
            if (panelPos.z > .9 && panelPos.z < 1.73) {
              float stripe = abs(fract(panelPos.z * 14.) - .5);
              outgoingLight *= 1.0 - .24*(1.-smoothstep(.01,.11,stripe));
            }` : ''}
          #include <opaque_fragment>
        `);
    };
    originals.set(obj, original);
    finishes.set(obj, mat);
  });
  const replaced = ['Rear_Garnish','RearAmber_1','RearAmber_-1','RearReverse_1','RearReverse_-1','BrakeLights']
    .map(name => chassis.getObjectByName(name)!);
  return {
    probe,
    activate(enabled: boolean, day: boolean) {
      if (enabled && !group.parent) chassis.add(group);
      group.visible = enabled;
      for (const obj of replaced) obj.visible = !enabled;
      for (const [obj, mat] of enabled ? finishes : originals) obj.material = mat;
      probe.value = probes[day ? 0 : 1];
      intensity.value = day ? .57 : .47;
    },
    brake(day: boolean, amount: number) {
      lens.emissiveIntensity = (day ? .25 : 1.45) + amount * 4.2;
    },
  };
}
