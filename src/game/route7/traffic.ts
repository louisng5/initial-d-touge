import * as THREE from 'three';
import { paint } from './surface';

type Vehicle = 'hk-minibus' | 'hk-bus' | 'hk-taxi';
// Rows from sill to roof. Each gives height, longitudinal station, half
// width and the corresponding Y and half width in the 1536px paint atlas.
type Row = [number, number, number, number, number];
const profiles: Record<Vehicle,{ centre:number, rows:Row[] }> = {
  'hk-minibus': { centre:256, rows:[
    [.27,2.84,.85,904,217],[.37,2.87,.92,884,230],[.47,2.87,.93,854,232],
    [.49,2.84,.93,848,231],[1.30,2.84,.93,620,226],[1.62,2.84,.93,503,216],
    [1.88,2.78,.914,442,210],[1.98,2.74,.89,411,198],[2.18,2.63,.875,372,166],
    [2.245,2.55,.84,365,142],
  ]},
  'hk-bus': { centre:768, rows:[
    [.42,4.59,1.064,898,234],[.61,4.62,1.08,850,240],[.84,4.59,1.08,798,242],
    [2.7,4.585,1.08,373,235],[3.08,4.59,1.065,291,231],[3.84,4.59,1.025,118,219],
    [4.06,4.58,1,76,196],[4.1,4.55,.963,69,134],
  ]},
  'hk-taxi': { centre:1280, rows:[
    [.25,2.236,.81,903,216],[.305,2.29,.881,874,231],[.448,2.29,.886,831,236],
    [.474,2.28,.86,821,232],[.70,2.247,.86,721,224],[.843,2.226,.852,696,209],
    [.924,2.15,.824,676,194],[.935,1.399,.79,666,188],
    [1.36,.975,.768,570,153],[1.456,.833,.739,551,125],
  ]},
};

// Curved end panels on the existing 3D vehicles. The rear glass, boot,
// vents and bumper follow separate contours, independent of camera yaw.
export function endPanel(kind: Vehicle) {
  const { centre, rows } = profiles[kind];
  return formedPanel(centre,rows,1536,1024);
}

function formedPanel(centre:number,rows:Row[],w:number,h:number) {
  const positions: number[] = [], uv: number[] = [], triangles: number[] = [];
  const columns = 20;
  rows.forEach(([y,z,width,pixel,half],i) => {
    for (let col=0;col<=columns;col++) {
      const t = col/columns*2-1;
      const corner = .016*t*t+.035*t**12;
      positions.push(t*width,y,z-corner);
      uv.push((centre+t*half)/w,1-pixel/h);
      if (i && col) {
        const k = i*(columns+1)+col;
        triangles.push(k-columns-2,k-columns-1,k, k-columns-2,k,k-1);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(triangles);
  g.computeVertexNormals();
  return g;
}

// Recesses, window rubbers and the cab/door breaks on the pavement side.
// The exterior reflection follows the glass normal as the car passes.
function flank(taxi: boolean, green: boolean, probe: THREE.IUniform) {
  const map = paint(1024,384,c => {
    function panel(x: number,y: number,w: number,h: number,colour: string,r=0) {
      c.fillStyle = colour;
      c.beginPath();
      c.roundRect(x,y,w,h,r);
      c.fill();
    }
    const body = c.createLinearGradient(0,0,0,384);
    const palette = taxi ? ['#d82029','#fe4442','#ac101b','#85121a','#4e1015'] :
      ['#ddd5bb','#fcf4dd','#e2d5b8','#cbbda0','#7e7159'];
    palette.forEach((color,i)=>body.addColorStop(i/4,color));
    c.fillStyle=body;
    c.fillRect(0,0,1024,384);
    if (!taxi) {
      for(let i=0;i<6;i++) {
        const x=17+i*165;
        panel(x,19,162,174,'#262924',11);
        panel(x+5,23,152,164,'#475556',7);
        panel(x+8,27,146,154,'#20323b',5);
        panel(x+8,28,146,38,'#495351');
        panel(x+8,66,146,6,'#1a2023');
        for (const dx of [13,103]) {
          panel(x+dx,132,39,62,'#0d181a',9);
          panel(x+dx+3,122,32,22,'#152025',5);
        }
        for(let j=0;j<6;j++) panel(x+8+j*3,26,3,149,j%2?'#b3a49491':'#e5d5a94d');
        panel(x+4,19,149,2,'#e4efedaa');
      }
      panel(0,201,1024,4,'#655f50');
      panel(0,207,1024,3,'#fffde9');
      panel(0,218,1024,42,green?'#17663e':'#a61925');
      c.fillStyle = '#faf5da';
      c.font = 'bold 23px sans-serif';
      c.fillText('公共小型巴士     PUBLIC LIGHT BUS     16 座位',235,246);
      for (let j=0;j<6;j++) panel(56,279+j*7,90,4,'#5f5347',2);
    } else {
      c.fillStyle = '#faf5da';
      c.textAlign = 'center';
      c.font = 'bold 83px sans-serif';
      c.fillText('的 士',510,169);
      c.font = 'bold 51px sans-serif';
      c.fillText('T A X I',510,228);
      panel(0,245,1024,21,'#241e20');
      panel(0,246,1024,6,'#b9ada8');
    }
    for(const x of taxi?[80,493,944]:[180,828,995]) {
      panel(x,0,2.5,384,'#170f0999');
      panel(x+3,0,1.6,384,'#ffffff66');
      panel(x+14,taxi?46:267,taxi?85:30,taxi?21:11,'#28272b',6);
      panel(x+19,taxi?47:268,taxi?75:24,taxi?7:4,'#b0aaa8',4);
    }
    panel(0,350,1024,19,'#302f2b');
    panel(0,350,1024,3,'#b1ae9f');
  });
  const material = new THREE.MeshLambertMaterial({map});
  material.customProgramCacheKey = () => 'fleet-side-'+taxi;
  material.onBeforeCompile = shader => {
    shader.uniforms.city = probe;
    shader.fragmentShader = 'uniform sampler2D city;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 dir = inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
      vec2 refl = vec2(atan(dir.z,dir.x)*.159155+.5,asin(clamp(dir.y,-1.,1.))*.31831+.5);
      float glaze = ${taxi?'0.':'smoothstep(.47,.54,vMapUv.y)*step(.05,1.-vMapUv.y)'};
      outgoingLight += texture2D(city,refl,.45).rgb * (.067+.37*glaze);
      #include <opaque_fragment>
    `);
  };
  return material;
}

export async function trafficFinish(probe: THREE.IUniform) {
  const loader = new THREE.TextureLoader();
  const [map,hatch] = await Promise.all(['traffic','hatch'].map(name=>loader.loadAsync('/route7/'+name+'.webp')));
  for (const texture of [map,hatch]) {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
  }
  const daylight = {value:1};
  // Share buffers and shader programs among all cars of the same model.
  function rearMaterial(kind: Vehicle, alternate=false) {
    const mat = new THREE.MeshLambertMaterial({map});
    mat.customProgramCacheKey = () => 'end-panel-'+kind+alternate;
    mat.onBeforeCompile = shader => {
      shader.uniforms.envStreet = probe;
      shader.uniforms.sunUp = daylight;
      shader.fragmentShader = 'uniform sampler2D envStreet; uniform float sunUp;\n' +
        shader.fragmentShader.replace('#include <map_fragment>', `
          #include <map_fragment>
          vec2 st = vec2(vMapUv.x,1.-vMapUv.y)*vec2(1536.,1024.);
          float d = abs(st.x - ${profiles[kind].centre}.);
          float tint = ${kind === 'hk-minibus' ? 'step(st.y,443.)' : kind === 'hk-bus' ? '1.-step(645.,st.y)*step(80.,d)' : '0.'};
          vec3 base = diffuseColor.rgb;
          float red = smoothstep(.02,.18,base.r-base.g);
          ${alternate ? `diffuseColor.rgb = mix(base,base.r*${kind === 'hk-bus' ? 'vec3(1.36,1.06,.55)' : 'vec3(.04,.65,.22)'},tint*red);` : ''}
          float glass = ${kind === 'hk-minibus' ? 'step(432.,st.y)*step(st.y,611.)*step(d,203.)' :
            kind === 'hk-bus' ? 'step(121.,st.y)*step(st.y,256.)*step(d,173.)' : 'step(568.,st.y)*step(st.y,668.)*step(d,151.)'};
          float lamp = ${kind === 'hk-minibus' ? 'step(181.,d)*step(666.,st.y)*step(st.y,811.)' :
            kind === 'hk-bus' ? 'step(185.,d)*step(637.,st.y)*step(st.y,803.)' : 'step(185.,d)*step(717.,st.y)*step(st.y,811.)'};
          float led = ${kind === 'hk-bus' ? 'step(261.,st.y)*step(st.y,338.)*step(d,125.)' : '0.'};
        `).replace('#include <opaque_fragment>', `
          vec3 dir = inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
          vec2 refl = vec2(atan(dir.z,dir.x)*.159155+.5,asin(clamp(dir.y,-1.,1.))*.31831+.5);
          outgoingLight += texture2D(envStreet,refl,1.).rgb * (.032 + .19*glass);
          outgoingLight += base*(.052 + led*1.45 + red*lamp*mix(5.,.45,sunUp));
          #include <opaque_fragment>
        `);
    };
    return mat;
  }
  const taxiFinish = rearMaterial('hk-taxi');
  const parts = {
    'hk-minibus': { geometry:endPanel('hk-minibus'), normal:rearMaterial('hk-minibus'), alt:rearMaterial('hk-minibus',true) },
    'hk-bus': { geometry:endPanel('hk-bus'), normal:rearMaterial('hk-bus'), alt:rearMaterial('hk-bus',true) },
    'hk-taxi': { geometry:endPanel('hk-taxi'), normal:taxiFinish, alt:taxiFinish },
  };
  const sides = [flank(false,false,probe),flank(false,true,probe),flank(true,false,probe)];
  const taxiSide = new THREE.PlaneGeometry(1.94,.55);
  const busSide = new THREE.PlaneGeometry(4.97,1.56);
  const shells = new Map<THREE.BufferGeometry,THREE.BufferGeometry>();
  return {
    rival: rivalTail(hatch,probe),
    // Leave a return for the profiled end panel where the flat extrusion used to finish.
    shell(base: THREE.BufferGeometry, tail: number) {
      const cached = shells.get(base);
      if (cached) return cached;
      const g = base.clone(), p = g.getAttribute('position');
      for (let i=0;i<p.count;i++) {
        const z = p.getZ(i);
        p.setZ(i,z - .084*THREE.MathUtils.smoothstep(z,tail-.4,tail));
      }
      g.computeVertexNormals();
      shells.set(base,g);
      return g;
    },
    sides(root:THREE.Group,taxi:boolean,green=false) {
      for (const sign of [-1,1]) {
        const side = new THREE.Mesh(taxi?taxiSide:busSide,sides[taxi?2:green?1:0]);
        side.rotation.y = sign*Math.PI/2;
        side.position.set(sign * (taxi ? .865 : .934), taxi ? .546 : 1.105, taxi ? .01 : .142);
        root.add(side);
      }
    },
    setDay(day:boolean) {daylight.value = day ? 1 : 0;},
    panel(kind:Vehicle,alternate=false) {
      const p = parts[kind];
      return new THREE.Mesh(p.geometry,alternate ? p.alt : p.normal);
    },
  };
}

export type Fleet = Awaited<ReturnType<typeof trafficFinish>>;

// The rival's sloping rear glass and lower valance sit on different planes.
// Keep the existing brake controller, limiting its output to the lamp lenses.
function rivalTail(map: THREE.Texture, probe: THREE.IUniform) {
  const geometry = formedPanel(768,[
    [.215,1.995,.858,892,680], [.258,2.018,.883,849,685],
    [.343,2.044,.897,762,683], [.479,2.038,.893,632,685],
    [.592,2.014,.882,583,680], [.733,1.997,.88,468,652],
    [.874,1.953,.872,362,624], [.947,1.913,.866,328,588],
    [1.085,1.752,.86,246,537], [1.25,1.528,.851,146,472],
    [1.373,1.354,.83,82,398], [1.427,1.252,.772,47,298],
  ],1536,1024);
  const material = new THREE.MeshLambertMaterial({map, color:0xf1f1f1, emissive:0xff2414});
  material.onBeforeCompile = shader => {
    shader.uniforms.city = probe;
    shader.fragmentShader = 'uniform sampler2D city;\n' + shader.fragmentShader
      .replace('#include <emissivemap_fragment>', `
        vec2 px = vec2(vMapUv.x,1.-vMapUv.y)*vec2(1536.,1024.);
        float side = abs(px.x-768.);
        float red = smoothstep(.035,.32,diffuseColor.r-diffuseColor.g);
        float lenses = step(409.,side)*step(246.,px.y)*step(px.y,526.);
        totalEmissiveRadiance *= .53 * red * lenses;
      `).replace('#include <opaque_fragment>', `
        vec3 dir = inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
        vec2 refl = vec2(atan(dir.z,dir.x)*.159155+.5,asin(clamp(dir.y,-1.,1.))*.31831+.5);
        float glass = step(px.y,330.)*step(77.,px.y)*step(side,412.);
        outgoingLight += texture2D(city,refl,.45).rgb * (.04+.21*glass);
        #include <opaque_fragment>
      `);
  };
  return {geometry,material};
}
