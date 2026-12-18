import * as THREE from 'three';
import type { TougeTrack } from '../../physics/track';
import { Facade, labelBuildings, rooftopDetails } from './blocks';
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
  const [housing, retail, districts] = await Promise.all(['estate','retail','districts'].map(async id => {
    const map = await loader.loadAsync('/route7/' + id + '.webp');
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 8;
    return map;
  }));
  housing.flipY = false;
  districts.flipY = false;
  return {housing,retail,districts};
}

export function districtBuildings(scene: THREE.Group, track:TougeTrack, concrete: THREE.Texture,
  reflection: THREE.IUniform, textures: Awaited<ReturnType<typeof streetTextures>>) {
  const offices = officeWall();
  const lit = { value: 1 };
  const names = ['HK_Buildings_HousingCream','HK_Buildings_HousingKhaki','HK_Buildings_Commercial',
    'HK_Buildings_ChoiHung','HK_Kowloon_Vista_SeaCream','HK_Kowloon_Vista_SeaGlass','HK_Landmark_HeroSkyscrapers'];
  const meshes = names.map(name=>scene.getObjectByName(name) as THREE.Mesh<THREE.BufferGeometry,THREE.MeshLambertMaterial>);
  for (const mesh of meshes) {
    labelBuildings(mesh.geometry,mesh.name,track);
    const mat = mesh.material;
    mat.map = textures.districts;
    mat.emissiveMap = null;
    mat.customProgramCacheKey = () => 'r7-districts';
    mat.onBeforeCompile = shader => {
      shader.uniforms.glazing = reflection;
      shader.uniforms.weather = {value: concrete};
      shader.uniforms.homes = {value: textures.housing};
      shader.uniforms.offices = {value: offices};
      shader.uniforms.sunUp = lit;
      // The per-building seed must not be interpolated. Even tiny perspective
      // interpolation errors change the window hash, causing sparkling lights.
      shader.vertexShader = 'attribute vec4 building; flat out vec4 block; varying vec3 facadePos;\n' +
        shader.vertexShader.replace('#include <begin_vertex>',
          '#include <begin_vertex>\n block = building; facadePos = position;');
      shader.fragmentShader = `
        uniform sampler2D glazing, weather, homes, offices;
        uniform float sunUp;
        flat in vec4 block;
        varying vec3 facadePos;
      ` + shader.fragmentShader.replace('#include <map_fragment>', `
          int design = int(block.x+.5);
          float seed=block.y;
          bool office = design==${Facade.Curtain} || design==${Facade.Ribbon};
          bool rainbow = design==${Facade.ChoiHung};
          // Measure from the parapet, so the floor breaks line up around corners.
          float storey = (block.z-facadePos.y) / (office ? 3.46 : 34./12.);
          float across = 18.*vMapUv.x;
          float col = across / (office ? 1.65 : 2.7);
          vec2 flatId = floor(vec2(col,storey));
          vec3 hash=fract(vec3(flatId,seed*431.)*vec3(.1031,.103,.0973));
          hash+=dot(hash,hash.yzx+33.33);
          float unit=fract((hash.x+hash.y)*hash.z);
          float tier = fract(storey);
          vec2 pane = vec2(fract(col),tier);
          vec3 raw;
          float windowMask;
          float gloss;
          if(design==${Facade.Estate} || design==${Facade.Curtain}) {
            vec2 tile = vec2(across,storey)/(office ? vec2(18.,12.) : vec2(15.6,6.));
            tile.x+=floor(seed*3.)/3.;
            raw=office ? texture2D(offices,tile).rgb : texture2D(homes,tile).rgb;
            windowMask=step(.13,tier)*step(tier,.76)*(1.-smoothstep(.16,.51,raw.g));
            gloss=office ? .32 : .065;
          } else {
            // Inset each crop from the atlas seams. Supply continuous gradients
            // at wraps and reflections so the mip level never jumps at a join.
            vec2 tile, origin, span;
            if(design==${Facade.Bay}) {
              tile=vec2(across/10.8,storey/5.);
              origin=vec2(631.,10.);
              span=vec2(619.,594.);
              windowMask=step(.253,fract(tile.x*3.))*step(fract(tile.x*3.),.90)*step(.08,tier);
              gloss=.23;
            } else if(design==${Facade.Balcony}) {
              tile=vec2(across/13.8,storey/4.);
              origin=vec2(3.,635.);
              span=vec2(620.,529.);
              windowMask=step(.15,tier)*step(tier,.82);
              gloss=.061;
            } else if(design==${Facade.Ribbon}) {
              tile=vec2(across/17.,storey/4.);
              origin=vec2(631.,639.);
              span=vec2(618.,520.);
              windowMask=step(.18,tier)*step(tier,.76);
              gloss=.29;
            } else {
              tile=vec2(across/14.5,storey/5.);
              origin=vec2(4.,8.);
              span=vec2(619.,610.);
              windowMask=step(.09,tier)*step(tier,.67);
              gloss=.063;
            }
            vec2 local=fract(tile);
            if(design!=${Facade.Bay} && design!=${Facade.Balcony}) {
              // Alternate left and right on successive runs of apartments.
              local.x=mix(local.x,1.-local.x,mod(floor(tile.x)+floor(tile.y)+floor(seed*4.),2.));
            }
            raw=textureGrad(map,(origin+span*local)/1254.,dFdx(tile)*span/1254.,dFdy(tile)*span/1254.).rgb;
            windowMask *= 1.-smoothstep(.19,.48,raw.g);
            if (rainbow) {
              float stripe = floor(7.*clamp((block.z-facadePos.y)/max(1.,block.w-12.),0.,.99));
              vec3 paint = .78+.31*cos(6.28318*(stripe/7.+vec3(.05,-.28,-.60)));
              raw = mix(raw,vec3(dot(raw,vec3(.33,.5,.17)))*paint,1.-windowMask);
            }
          }
          // Per-building tile colour and exposure, with weathering in world
          // coordinates. Adjacent flats can have different curtains at night.
          float tone=fract(seed*21.);
          vec3 tint=mix(vec3(.78,.95,1.06),vec3(1.13,.88,.70),tone);
          float age=texture2D(weather,facadePos.xz*.027 + vec2(.04,.088)*facadePos.y).g;
          float shade = mix(.58,1.,smoothstep(-10.,23.,facadePos.y-cameraPosition.y));
          raw*=mix(tint,vec3(1.),windowMask*.72)*(.74+seed*.42+.33*(age-.28));
          raw*=1.+(unit-.5)*windowMask*.36;
          bool roof = storey<.001;
          if(roof) {raw=vec3(.32,.30,.27);windowMask=0.;}
          diffuseColor.rgb *= raw*shade;
        `).replace('#include <emissivemap_fragment>', `
          totalEmissiveRadiance *= raw * .63;
        `).replace('#include <opaque_fragment>', `
          vec3 ray = inverseTransformDirection(reflect(-normalize(vViewPosition), normal), viewMatrix);
          vec2 uv = vec2(atan(ray.z,ray.x)*.159155+.5, asin(clamp(ray.y,-1.,1.))*.31831+.5);
          uv += (pane - .5) * (.003 + .006*unit);
          vec3 reflection = texture2D(glazing,uv,1.).rgb;
          outgoingLight += reflection * windowMask * (gloss + unit*.045) * mix(.3,1.,sunUp);
          if (unit>.72) outgoingLight += vec3(.74,.47,.24)*windowMask*(1.-sunUp)*(unit-.72)*2.9*(.4+raw.g*2.);
          #include <opaque_fragment>
        `);
    };
  }
  rooftopDetails(scene,meshes);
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
