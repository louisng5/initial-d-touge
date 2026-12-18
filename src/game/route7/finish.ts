import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { paint } from './surface';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Build the hatch in chassis coordinates so suspension, pitch and roll move
// the glass seals, lamps and spoiler as one. Batch parts by finish.
function hatchDetails(cluster: THREE.Texture) {
  const group = new THREE.Group();
  group.name = 'Hatch_trim';
  const rubber = new THREE.MeshStandardMaterial({color: 0x17191c, roughness: .47});
  const satin = new THREE.MeshStandardMaterial({color: 0x393a3b, roughness: .38});
  const paintwork = new THREE.MeshStandardMaterial({color: 0xeeeade, roughness: .22});
  const metal = new THREE.MeshStandardMaterial({color: 0xb4b8c1, metalness: .36, roughness: .31});
  const fabric = new THREE.MeshBasicMaterial({color:0x15171b});
  const batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const part = (material: THREE.Material,g: THREE.BufferGeometry) => {
    if (!batches.has(material)) batches.set(material,[]);
    batches.get(material)!.push(g.index ? g.toNonIndexed() : g);
  };
  const bar = (x: number,y: number,z: number,w: number,h: number,d: number,
    finish:THREE.Material=rubber, tilt=0, yaw=0, radius=.007) => {
    const g = new RoundedBoxGeometry(w,h,d,1,radius);
    part(finish,g.rotateX(tilt).rotateY(yaw).translate(x,y,z));
  };
  // A gently crowned wing and lip. Return the ends around both rear quarters.
  const lip = (h:number,z:number,w:number,thick:number,d:number,finish:THREE.Material) => {
    const g = new THREE.BoxGeometry(w,thick,d,36,1,2);
    const p = g.getAttribute('position');
    for (let i=0;i<p.count;i++) {
      const t = (2*p.getX(i)/w)**2;
      const edge = THREE.MathUtils.smoothstep(t,.7,1.);
      p.setY(i,h + p.getY(i) - .015*t + p.getZ(i)*.143 - .022*edge);
      p.setZ(i,z + p.getZ(i) - t*.025 - .048*edge);
    }
    g.computeVertexNormals();
    part(finish,g);
  };
  for (const side of [-1, 1]) {
    bar(.606*side,1.118,1.303,.094,.045,1.115,paintwork,.385,side*.068);
    bar(.55*side,1.134,1.303,.027,.032,1.112,rubber,.385,side*.066);
    bar(.656*side,1.118,1.303,.008,.036,1.115,satin,.385,side*.068);
    bar(.71*side,.876,1.842,.097,.084,.343,paintwork,.1,side*.07,.025);
    bar(.55*side,.913,1.945,.185,.085,.142,paintwork,.1);
    bar(.338*side,1.013,.48,.423,.368,.159,fabric,-.16,0,.08);
    bar(.338*side,1.212,.50,.266,.17,.126,satin,-.13,0,.052);
    // Bumper wraps under the corner indicators and meets the plate recess.
    bar(.498*side,.424,2.092,.61,.236,.234,satin,0,side*.046,.043);
    bar(.496*side,.459,2.203,.57,.029,.017,rubber,0,side*.046);
    bar(.498*side,.515,2.177,.575,.009,.042,metal,0,side*.046);
    bar(.758*side,.69,1.998,.043,.192,.183,rubber,0,side*.18,.017);
    bar(.78*side,.712,1.994,.013,.125,.126,satin);
    bar(.122*side,.478,2.192,.014,.014,.008,metal);
    bar(.714*side,.268,1.529,.155,.234,.048,rubber);
  }
  bar(0,1.336,.841,1.14,.027,.05,rubber,.385);
  bar(0,.941,1.791,1.19,.031,.076,rubber,.385);
  bar(0,.965,1.749,.073,.049,.059,rubber,.385);
  bar(-.173,.991,1.694,.38,.023,.025,rubber,.385,.27);
  bar(-.336,1.005,1.652,.443,.022,.028,rubber,.385,-.1);
  bar(0,.886,.585,1.329,.071,2.305,fabric);
  bar(0,.958,.913,1.31,.135,.202,fabric,-.14);
  lip(.966,1.98,1.527,.049,.212,paintwork);
  lip(.939,1.985,1.514,.013,.205,rubber);
  lip(.846,1.989,1.488,.069,.153,paintwork);
  lip(.688,2.017,1.534,.221,.135,rubber);
  bar(0,.553,2.088,1.548,.066,.147,paintwork);
  bar(0,.422,2.133,.446,.213,.082,rubber);
  bar(0,.41,2.179,.359,.179,.012,satin);
  bar(0,.286,2.074,1.519,.073,.155,rubber,0,0,.023);
  bar(0,.216,1.861,1.165,.114,.28,rubber);
  for (const [r,z,m] of [[.047,2.142,metal],[.039,2.144,rubber]] as const) {
    part(m,new THREE.CylinderGeometry(r,r,.22,24).rotateX(Math.PI/2).translate(.46,.198,z));
  }
  for (const [m,parts] of batches) {
    const mesh = new THREE.Mesh(mergeGeometries(parts),m);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  const badges = paint(1024,64, ctx => {
    ctx.fillStyle='#252628';
    ctx.font='900 35px Arial,sans-serif';
    ctx.fillText('TOYOTA',26,46);
    ctx.textAlign='right';
    ctx.font='italic 900 34px Arial,sans-serif';
    ctx.fillText('APEX  TWIN CAM 16',991,46);
  });
  const lettering = new THREE.Mesh(new THREE.PlaneGeometry(1.394,.062),
    new THREE.MeshLambertMaterial({map:badges,alphaTest:.25,alphaToCoverage:true}));
  lettering.position.set(0,.846,2.073);
  group.add(lettering);
  // UVs isolate the replacement lamp assembly on the texture sheet.
  const g = new THREE.PlaneGeometry(1.516,.197,48,5);
  const pos = g.getAttribute('position'), uv = g.getAttribute('uv');
  for (let i=0; i<pos.count; i++) {
    const t = (pos.getX(i)/.758)**2;
    pos.setZ(i,2.092 - .025*t - .049*THREE.MathUtils.smoothstep(t,.7,1));
    pos.setY(i,.69 + pos.getY(i) - .014*t);
    uv.setXY(i,.009+.982*uv.getX(i),.305+.382*uv.getY(i));
  }
  g.computeVertexNormals();
  const lens = new THREE.MeshStandardMaterial({map:cluster,roughness:.26,emissive:0xff6c40});
  lens.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
      float red = smoothstep(.025,.24,diffuseColor.r) * (1.-smoothstep(.008,.056,diffuseColor.g));
      float lamp = smoothstep(.17,.20,abs(vMapUv.x-.5)) * (1.-smoothstep(.395,.41,abs(vMapUv.x-.5)));
      totalEmissiveRadiance *= red * (.25+lamp*smoothstep(.356,.42,vMapUv.y));
    `);
  };
  const panel = new THREE.Mesh(g,lens);
  panel.receiveShadow = true;
  group.add(panel);
  return {group,lens};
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
  const cluster = await loader.loadAsync('/route7/lenses.webp');
  cluster.colorSpace = THREE.SRGBColorSpace;
  cluster.anisotropy = 8;
  const {group, lens} = hatchDetails(cluster);
  const probe = {value: probes[0]};
  // Keep a soft specular line on the curved bumper and wing even in shade.
  group.traverse(part => {
    if (!(part instanceof THREE.Mesh) || !(part.material instanceof THREE.MeshStandardMaterial)
        || part.material === lens) return;
    part.material.onBeforeCompile = (shader:THREE.WebGLProgramParametersWithUniforms) => {
      shader.uniforms.environment = probe;
      shader.fragmentShader = 'uniform sampler2D environment;\n'+shader.fragmentShader.replace('#include <opaque_fragment>', `
        vec3 dir = inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
        vec2 coord = vec2(atan(dir.z,dir.x)*.159155+.5,asin(clamp(dir.y,-1.,1.))*.31831+.5);
        float edge = 1.-saturate(dot(normalize(vViewPosition),normal));
        outgoingLight += texture2D(environment,coord,2.4).rgb * (.045+.23*edge*edge);
        #include <opaque_fragment>
      `);
    };
  });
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
      mat.transparent = true;
      mat.depthWrite = false;
      mat.opacity = .82;
      mat.side = THREE.FrontSide;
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
          ray.x += panelPos.x * ${glass ? '0.37' : '0.21'};
          ray.y -= ${glass ? '.39' : '.06'};
          vec3 dir = inverseTransformDirection(normalize(ray), viewMatrix);
          vec2 uvStreet = vec2(atan(dir.z, dir.x) * .159155 + .5,asin(clamp(dir.y,-1.,1.)) * .31831 + .5);
          vec3 sky = texture2D(street,uvStreet,0.75).rgb;
          outgoingLight += sky * strength * (${glass ? '.49' : '.055'} + .26*pow(edge,3.));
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
  const replaced = ['Bumper_Rear','Rear_Spoiler','Exhaust_Muffler','Rear_Garnish','RearAmber_1','RearAmber_-1','RearReverse_1','RearReverse_-1','BrakeLights']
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
      lens.emissiveIntensity = (day ? .20 : 1.3) + amount * 4.2;
    },
  };
}
