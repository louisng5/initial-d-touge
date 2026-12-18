import * as THREE from 'three';
import type { TougeTrack } from '../../physics/track';
import { paint, randomStream } from './surface';

// One UV tile in the export spans 18 m and twelve storeys. Recesses
// and window blinds are painted at that scale, not screen size.
function officeWall() {
  const rng = randomStream(281);
  const tex = paint(1024, 1536, ctx => {
    function box(x:number, y:number, w:number, h:number, colour:string) {
      ctx.fillStyle = colour;
      ctx.fillRect(x, y, w, h);
    }
    function gradient(y:number,h:number,light:string,dark:string) {
      const result = ctx.createLinearGradient(0,y,0,y+h);
      result.addColorStop(0,light);
      result.addColorStop(1,dark);
      ctx.fillStyle = result;
    }
    box(0,0,1024,1536,'#647983');
    for (let row=0; row<12; row++) {
      for (let col=0; col<8; col++) {
        ctx.save();
        ctx.translate(col*128,row*128);
        const windowColour = rng()>.32 ? '#334c60' : '#475c68';
        box(1,1,126,126,'#203248');
        for (const x of [4,66]) {
          gradient(4,90,windowColour, rng()>.23 ? '#839ca6' : '#253443');
          ctx.fillRect(x,4,58,90);
          box(x,4,3,90,'#b0c2cc66');
          if (rng()>.6) {
            for(let k=4, n=10+rng()*74; k<n; k+=3) box(x,k,58,2,'#b9b5a958');
          }
          box(x,98,58,25,'#3f535e');
        }
        box(0,122,128,4,'#8b9496');
        box(0,126,128,2,'#202b33');
        box(2,0,2,128,'#a9b3b6');
        ctx.restore();
      }
    }
  });
  tex.flipY = false;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export async function streetTextures() {
  const loader = new THREE.TextureLoader();
  const [housing, retail] = await Promise.all(['estate','retail'].map(async id => {
    const map = await loader.loadAsync('/route7/' + id + '.webp');
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 8;
    return map;
  }));
  housing.flipY = false;
  housing.repeat.set(18/15.6, 2);
  return {housing,retail};
}

export function districtBuildings(scene: THREE.Group, concrete: THREE.Texture, reflection: THREE.IUniform, housing: THREE.Texture) {
  const offices = officeWall();
  const lit = { value: 1 };
  const names = ['HK_Buildings_HousingCream','HK_Buildings_HousingKhaki','HK_Buildings_Commercial',
    'HK_Kowloon_Vista_SeaCream','HK_Kowloon_Vista_SeaGlass','HK_Landmark_HeroSkyscrapers'];
  for (const name of names) {
    const mesh = scene.getObjectByName(name) as THREE.Mesh<THREE.BufferGeometry,THREE.MeshLambertMaterial>;
    const mat = mesh.material;
    const glass = /Commercial|Glass|Hero/.test(name);
    mat.map = glass ? offices : housing;
    mat.emissiveMap = mat.map;
    mat.customProgramCacheKey = () => glass ? 'r7-curtain-wall' : name;
    mat.onBeforeCompile = shader => {
      shader.uniforms.glazing = reflection;
      shader.uniforms.weather = {value: concrete};
      shader.uniforms.sunUp = lit;
      shader.vertexShader = 'varying vec3 facadePos;\n' + shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n facadePos = position;');
      shader.fragmentShader = 'uniform sampler2D glazing, weather; uniform float sunUp; varying vec3 facadePos;\n' +
        shader.fragmentShader.replace('#include <map_fragment>', `
          vec2 grid = ${glass ? 'vec2(8.,12.)' : 'vec2(6.,6.)'} * vMapUv;
          vec2 pane = fract(grid);
          float unit = fract(sin(dot(floor(grid),vec2(51.52,32.55))) * 2917.7);
          float rib = abs(fract(grid.x*.5)-.5);
          float vignette = .72 + .28*smoothstep(.0,.13,rib);
          // Sample pairs of flats together to keep the shared plumbing continuous.
          // Use explicit gradients at the tile boundary to preserve anisotropy.
          vec2 offset = vec2(floor(mod(floor(grid.y)*7.+floor(grid.x*.5),3.))/3.,0.);
          vec2 coord = vMapUv ${glass ? '' : '+offset'};
          vec3 raw = textureGrad(map,coord,dFdx(vMapUv),dFdy(vMapUv)).rgb;
          float rain = texture2D(weather,vMapUv*vec2(2.3,1.7)).g;
          float age = texture2D(weather, facadePos.xz * .0019 + facadePos.y*.0002).r;
          float windowMask = ${glass ? 'step(.05,pane.x)*step(pane.y,.74)' :
            'step(.15,pane.x)*step(pane.x,.94)*step(.14,pane.y)*step(pane.y,.77)*(1.-smoothstep(.19,.44,raw.g))'};
          diffuseColor.rgb *= raw * clamp(.62 + .73*age + .61*(rain-.3) + unit*.16,.5,1.25);
          diffuseColor.rgb *= vignette * (.54 + .46*smoothstep(-12.,25.,facadePos.y-cameraPosition.y));
          ${name.includes('Khaki')?'diffuseColor.rgb *= vec3(.95,.87,.68);':''}
        `).replace('#include <opaque_fragment>', `
          vec3 ray = inverseTransformDirection(reflect(-normalize(vViewPosition), normal), viewMatrix);
          vec2 uv = vec2(atan(ray.z,ray.x)*.159155+.5, asin(clamp(ray.y,-1.,1.))*.31831+.5);
          uv += (pane - .5) * (.003 + .006*unit);
          vec3 reflection = texture2D(glazing,uv,1.).rgb;
          outgoingLight += reflection * windowMask * (${glass ? '.28' : '.072'} + unit*.045) * mix(.3,1.,sunUp);
          if (unit>.72) outgoingLight += vec3(.74,.47,.24)*windowMask*(1.-sunUp)*(unit-.72)*2.9*(.4+raw.g*2.);
          #include <opaque_fragment>
        `);
    };
  }
  return (day:boolean) => { lit.value = day ? 1 : 0; };
}

// Open-sided parking decks on the left of the westbound gantry (frame 241).
// Build in the local road frame. Actual setbacks keep the posts and fences
// beyond the safety barrier even on the banked approach.
export function diamondHillDecks(track: TougeTrack, concrete: THREE.Texture) {
  const p = track.sampleAtS(8015);
  const root = new THREE.Group();
  root.name = 'Diamond_Hill_Parking';
  root.rotation.y = -Math.atan2(p.fx, -p.fz);
  root.position.set(p.centerX + p.rx*24.7, p.elevationY, p.centerZ + p.rz*24.7);
  const parts: THREE.Matrix4[] = [];
  const colours: THREE.Color[] = [];
  const box = new THREE.Object3D();
  const add = (x:number, y:number, z:number, w:number, h:number, d:number, colour:number) => {
    box.position.set(x,y,z);
    box.scale.set(w,h,d);
    box.updateMatrix();
    parts.push(box.matrix.clone());
    colours.push(new THREE.Color(colour));
  };
  const rng = randomStream(253);
  add(7,10,0,1,28,92,0x212430);
  for (let i=0; i<9; i++) {
    const y = i*3.05 - 2;
    add(4,y,0,9,.37,92,0xd8c8b0);
    add(.14,y+.56,0,.27,1.04,92,0xafa48f);
    add(-.10,y+1.12,0,.10,.11,92,0xf2ede0);
    add(.33,y+2.6,0,.32,.6,92,0x736655);
    for (let z=-42;z<=42;z+=7) {
      add(1.1,y+1.44,z,.67,2.95,.65,0xab9f8c);
      if (rng()>.3) add(3.3,y+2.66,z+1,.22,.07,2.1,0xfff3dd);
    }
  }
  for (const z of [-45,-23,0,23,45]) {
    add(-.15,10,z,.6,27,1.52,0xe0d8be);
    add(-.5,10,z+.93,.16,27,.16,0x848375);
  }
  for (let i=0;i<=32;i++) add(-1.68,.95,2.875*i-46,.085,2.1,.09,0x838a88);
  add(-1.68,2,0,.09,.08,92,0xbac2ba);
  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = shader => {
    shader.uniforms.pores = {value: concrete};
    shader.vertexShader = 'varying vec3 deck;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n deck = (instanceMatrix*vec4(position,1.)).xyz;');
    shader.fragmentShader = 'varying vec3 deck; uniform sampler2D pores;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      float wear = texture2D(pores,(deck.zy+deck.x*.6)/5.).g;
      diffuseColor.rgb *= (.61 + 1.12*wear) * (1. - .83*smoothstep(.1,4.6,deck.x));
    `);
  };
  const frame = new THREE.InstancedMesh(new THREE.BoxGeometry(),mat,parts.length);
  parts.forEach((m,i) => {frame.setMatrixAt(i,m);frame.setColorAt(i,colours[i]);});
  root.add(frame);
  const wire = paint(256,256,ctx=>{
    ctx.strokeStyle = '#92988e';
    ctx.lineWidth = 1.8;
    for (let i=-256;i<512;i+=24) {
      ctx.moveTo(i,0); ctx.lineTo(i+256,256);
      ctx.moveTo(i,0); ctx.lineTo(i-256,256);
    }
    ctx.stroke();
  });
  wire.wrapS = THREE.RepeatWrapping;
  wire.repeat.x = 46;
  const fence = new THREE.Mesh(new THREE.PlaneGeometry(92,2),
    new THREE.MeshLambertMaterial({map:wire,side:THREE.DoubleSide,alphaTest:.14,alphaToCoverage:true}));
  fence.rotation.y = -Math.PI/2;
  fence.position.set(-1.68,1,0);
  root.add(fence);
  return root;
}
