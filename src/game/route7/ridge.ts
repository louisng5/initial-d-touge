import * as THREE from 'three';
import { randomStream } from './surface';

// Keep the summit in the position of the exported landmark. Vary the
// shoulders and secondary ridges in world space so the profile changes
// continuously when driving around the hill.
export function lionRock() {
  const rng = randomStream(490);
  const noise = Float32Array.from({length: 128 * 128}, () => rng() * 2 - 1);
  const at = (x: number, z: number) => noise[(x & 127) + ((z & 127) << 7)];
  const mix = THREE.MathUtils.lerp;
  const sample = (x: number, z: number) => {
    const a = Math.floor(x), b = Math.floor(z);
    return mix(mix(at(a,b), at(a+1,b), x-a), mix(at(a,b+1), at(a+1,b+1), x-a), z-b);
  };
  const g = new THREE.PlaneGeometry(2060, 1640, 198, 154).rotateX(-Math.PI/2);
  const pos = g.getAttribute('position');
  const colours = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
  const pine = new THREE.Color(0x364d38), rock = new THREE.Color(0x948b7f);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const depth = z + 112 * Math.sin(x * .006) + 45 * Math.cos(x * .017);
    const crest = 345 + 52 * Math.cos(x * .008) + 49 * Math.cos(x * .002);
    const crown = 58 * Math.exp(-((x/92)**2)) + 34 * Math.exp(-(((x-106)/28)**2));
    const ribs = 66 * sample(x/144, z/225) + 33 * sample(x/71, z/131)
      + 17 * sample(x/34, z/47) + 14 * sample(x/13, z/19);
    const drop = .56 * Math.abs(depth) + 0.00021 * x * x;
    const taper = 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(x)/1030,Math.abs(z)/820), .65, 1);
    const h = (crest + crown + ribs - drop + 40) * taper - 40;
    pos.setY(i,h);
    const exposure = THREE.MathUtils.smoothstep(h + 66 * sample(x/28, z/29), 404, 502);
    c.copy(pine).lerp(rock, exposure).multiplyScalar(.67 + .58*rng() + .18*sample(x/70,z/70));
    colours.setXYZ(i,c.r,c.g,c.b);
  }
  g.setAttribute('color', colours);
  g.computeVertexNormals();
  // Sample canopy clusters at two ground scales. Mipmaps filter out the
  // fine detail on distant slopes while keeping it stable as the car moves.
  const canopy = new THREE.DataTexture(Uint8Array.from({length:256*256},()=>rng()*256),
    256,256,THREE.RedFormat);
  canopy.wrapS = canopy.wrapT = THREE.RepeatWrapping;
  canopy.magFilter = THREE.LinearFilter;
  canopy.minFilter = THREE.LinearMipmapLinearFilter;
  canopy.generateMipmaps = true;
  canopy.needsUpdate = true;
  const mat = new THREE.MeshLambertMaterial({vertexColors:true});
  mat.onBeforeCompile = shader => {
    shader.uniforms.canopy = {value:canopy};
    shader.vertexShader = 'varying vec3 slope;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n slope=position;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\n#ifdef USE_FOG\n vFogDepth *= .184;\n#endif');
    shader.fragmentShader = 'varying vec3 slope; uniform sampler2D canopy;\n'+
      shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        vec2 p=slope.xz+vec2(.37,.62)*slope.y;
        float cluster=texture2D(canopy,p/3800.).r;
        float leaf=texture2D(canopy,p/1180.).r;
        float rock=texture2D(canopy,p*vec2(.002,.00038)).r;
        float scrub=clamp(.19+.67*cluster+leaf,.3,1.8);
        diffuseColor.rgb *= mix(scrub,.42+1.24*rock,smoothstep(392.,475.,slope.y));
        diffuseColor.rg *= vec2(.82+.4*cluster,.94+.15*leaf);
      `);
  };
  const hill = new THREE.Mesh(g,mat);
  hill.name = 'HK_Landmark_LionRockRidge';
  hill.position.set(-3845,0,-3900);
  return hill;
}
