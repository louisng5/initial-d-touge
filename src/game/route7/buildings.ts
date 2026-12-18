import * as THREE from 'three';
import type { TougeTrack } from '../../physics/track';
import { paint, randomStream } from './surface';

// One UV tile in the export spans 18 m and twelve storeys. Recesses,
// condensers and window blinds are painted at that scale, not screen size.
function facade(office: boolean) {
  const rng = randomStream(office ? 281 : 707);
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
    box(0,0,1024,1536,office ? '#647983' : '#c2baad');
    for (let row=0; row<12; row++) {
      for (let col=0; col<8; col++) {
        ctx.save();
        ctx.translate(col*128,row*128);
        if (office) {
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
        } else {
          const recess = col===1 || col===5;
          gradient(0,128,recess ? '#665f59' : '#968e80',recess ? '#9d9686' : '#c5bdab');
          ctx.fillRect(0,0,128,128);
          for(let k=0;k<26;k++) box(128*rng(),78,rng()*6,50*rng(),'#302e280b');
          box(0,1,128,3,'#4e484250');
          box(10,16,109,78,'#554f47');
          box(13,19,105,73,'#9da1a0');
          for (let pane=0;pane<3;pane++) {
            const x=16+34*pane;
            const open = rng()>.76;
            gradient(23,64,open?'#0e191f':'#2a3846',open?'#262924':'#738388');
            ctx.fillRect(x,22,31,67);
            if (rng()>.44) {
              box(x,24,30,16+rng()*49,rng()>.45?'#ddc69c84':'#d9d9ce64');
            }
            box(x,45,31,3,'#999b92');
            box(x,48,31,1,'#0d1519');
            box(x,22,31,7,'#0d121955');
          }
          box(7,92,114,5,'#d2cabb');
          box(8,97,112,5,'#21170c40');
          box(0,0,5,128,'#d1cbbc');
          box(5,0,4,128,'#594f40a0');
          if (rng()>.18) {
            const x=rng()>.4?24:79;
            box(x-2,81,40,37,'#24180d70');
            box(x,80,37,29,rng()>.5?'#d5d3c4':'#aeaa9d');
            box(x+2,82,25,24,'#4d514e');
            for(let k=3;k<26;k+=3) box(x+2,80+k,25,1,'#c4c3b7');
            box(x+31,82,4,3,'#6a8b94');
          }
          if (recess) {
            box(121,0,5,128,'#737370');
            box(122,0,2,128,'#ece3cc');
            box(119,78,9,4,'#444442');
          }
        }
        ctx.restore();
      }
    }
  });
  tex.flipY = false;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function districtBuildings(scene: THREE.Group, concrete: THREE.Texture, reflection: THREE.IUniform) {
  const flats = facade(false), offices = facade(true);
  const lit = { value: 1 };
  const names = ['HK_Buildings_HousingCream','HK_Buildings_HousingKhaki','HK_Buildings_Commercial',
    'HK_Kowloon_Vista_SeaCream','HK_Kowloon_Vista_SeaGlass','HK_Landmark_HeroSkyscrapers'];
  for (const name of names) {
    const mesh = scene.getObjectByName(name) as THREE.Mesh<THREE.BufferGeometry,THREE.MeshLambertMaterial>;
    const mat = mesh.material;
    const glass = /Commercial|Glass|Hero/.test(name);
    mat.map = glass ? offices : flats;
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
          #include <map_fragment>
          vec2 grid = vec2(8.,12.) * vMapUv;
          vec2 pane = fract(grid);
          float unit = fract(sin(dot(floor(grid),vec2(51.52,32.55))) * 2917.7);
          float rain = texture2D(weather,vMapUv*vec2(2.3,1.7)).g;
          float age = texture2D(weather, facadePos.xz * .0019 + facadePos.y*.0002).r;
          diffuseColor.rgb *= clamp(.69 + .64*age + .75*(rain-.3) + unit*.15,.48,1.26);
          diffuseColor.rgb *= .68 + .32*smoothstep(-7.,28.,facadePos.y-cameraPosition.y);
          ${name.includes('Khaki')?'diffuseColor.rgb *= vec3(.95,.87,.68);':''}
        `).replace('#include <opaque_fragment>', `
          vec3 ray = inverseTransformDirection(reflect(-normalize(vViewPosition), normal), viewMatrix);
          vec2 uv = vec2(atan(ray.z,ray.x)*.159155+.5, asin(clamp(ray.y,-1.,1.))*.31831+.5);
          uv += (pane - .5) * (.003 + .006*unit);
          float inWindow = ${glass ? 'step(.05,pane.x)*step(pane.y,.74)' : 'step(.14,pane.x)*step(pane.x,.89)*step(.19,pane.y)*step(pane.y,.67)'};
          vec3 reflection = texture2D(glazing,uv,1.).rgb;
          outgoingLight += reflection * inWindow * (${glass ? '.33' : '.09'} + unit*.045) * mix(.3,1.,sunUp);
          if (unit>.79) outgoingLight += vec3(.6,.39,.17)*inWindow*(1.-sunUp)*(unit-.79)*4.;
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
