import * as THREE from 'three';

// Only loaded with Route 7. These tiles contain colour information from
// material scans, but are sampled as data so the maps can modulate existing paint.
export async function surfaceDetail() {
  const loader = new THREE.TextureLoader();
  const [aggregate, repairs, concrete] = await Promise.all(
    ['asphalt_04-d', 'asphalt_02-d', 'concrete_wall_006-d'].map(async name => {
      const t = await loader.loadAsync('/route7/' + name + '.webp');
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      return t;
    }),
  );
  return {aggregate, repairs, concrete};
}

type Detail = Awaited<ReturnType<typeof surfaceDetail>>;

export function roadMaterial(mat: THREE.MeshLambertMaterial, maps: Detail) {
  mat.onBeforeCompile = shader => {
    shader.uniforms.aggregate = {value: maps.aggregate};
    shader.uniforms.repairs = {value: maps.repairs};
    // Keep the high-frequency aggregate at a constant scale in metres.
    // The signed glTF V axis distinguishes the two carriageways.
    shader.fragmentShader = `
      uniform sampler2D aggregate;
      uniform sampler2D repairs;
    ` + shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      float station = (vMapUv.y - 0.5) * 30.0;
      float widthM = station > 0.0 ? 11.4 : 15.0;
      vec2 m = vec2(vMapUv.x * widthM, station);
      float grit = texture2D(aggregate, m / 4.04).g;
      float wear = texture2D(aggregate, m / vec2(12., 18.) + 0.27).g;
      float fill = texture2D(repairs, m / vec2(6.25, 11.) + vec2(0.46,0.)).g;
      float asphalt = clamp(.98 + 1.30*(grit-.51) + 1.04*(wear-.51) + 1.4*(fill-.35), .27, 1.48);
      float edge = min(vMapUv.x, 1. - vMapUv.x) * widthM;
      float verge = 1.0 - smoothstep(.02,.52,edge);
      // On the westbound approaches a pair of solid lines separates
      // the diverging left lane. The first line covers the existing dashes.
      if ((station > 7938. && station < 8038.) || (station > 7095. && station < 7185.)
          || (station > 4420. && station < 4640.)) {
        float d = min(abs(m.x - 3.8), abs(m.x - 3.56));
        float aa = clamp(fwidth(m.x)*.52, .001, .05);
        float stripe = 1. - smoothstep(.07-aa, .07+aa, d);
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.77,.76,.71),stripe);
      }
      float paint = smoothstep(.22,.55,diffuseColor.g);
      diffuseColor.rgb *= mix(vec3(.99,1.,1.03) * asphalt, vec3(.88 + .45*(fill-.35)), paint);
      diffuseColor.rgb *= 1.0 - .46 * verge;
      // Flecks of exposed pavement break up the lane paint under the car.
      diffuseColor.rgb *= 1.0 - paint * (.08 + .57 * (1. - smoothstep(.30,.49,grit)));
    `).replace('#include <opaque_fragment>', `
      // Grazing skylight on polished asphalt. Let shadows and headlight
      // falloff attenuate the response along with the underlying diffuse light.
      float angle = 1. - saturate(dot(normal,normalize(vViewPosition)));
      float sheen = pow(angle, 5.) * smoothstep(.15,.68,wear) * (1.-paint);
      outgoingLight += sheen * (.38 * reflectedLight.directDiffuse + .23 * reflectedLight.indirectDiffuse);
      #include <opaque_fragment>
    `);
  };
}

export function barrierMaterial(mat: THREE.MeshLambertMaterial, maps: Detail) {
  mat.onBeforeCompile = shader => {
    shader.uniforms.pores = {value: maps.concrete};
    shader.fragmentShader = 'uniform sampler2D pores;\n' + shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      vec2 panel = vMapUv * vec2(2., .5);
      float surface = texture2D(pores, panel).g;
      float weather = texture2D(pores, vec2(panel.x * .14, panel.y + .3)).r;
      float seam = abs(fract(vMapUv.x)-.5);
      float occlusion = smoothstep(.0,.3,vMapUv.y);
      float chip = smoothstep(.48,.50,seam + (surface-.35)*.065);
      diffuseColor.rgb *= clamp(.93 + 1.5*(surface-.30) + .88*(weather-.38),.33,1.38)
        * (.62 + .38*occlusion) * (1. - .39*chip);
    `);
  };
}

// The exported viaducts and columns have no UVs. Project weathering in
// metres onto the dominant face, keeping runoff vertical on the piers.
export function structureMaterial(mat: THREE.MeshLambertMaterial, concrete: THREE.Texture) {
  mat.onBeforeCompile = shader => {
    shader.uniforms.concrete = {value: concrete};
    shader.vertexShader = 'varying vec3 localPoint, localN;\n' +
      shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n localPoint=position; localN=normal;');
    shader.fragmentShader = 'uniform sampler2D concrete; varying vec3 localPoint, localN;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        vec3 n = abs(localN);
        vec2 m = n.y > .7 ? localPoint.xz : vec2(n.x > n.z ? localPoint.z : localPoint.x,localPoint.y);
        float rough = texture2D(concrete,m/4.2).g;
        float stain = texture2D(concrete,m/vec2(2.2,11.4)).r;
        vec2 groove = abs(fract(m/vec2(3.2,1.65)+.5)-.5);
        float seam = smoothstep(.0,.014,min(groove.x,groove.y));
        float age = clamp(.76 + 1.44*(rough-.32) + .84*(stain-.34), .26,1.23);
        diffuseColor.rgb *= age * (.67 + .33*seam) * (localN.y < -.5 ? .52 : 1.);
      `);
  };
}

// Break up the long, untextured median top without additional draw calls.
export function plantedMedian(mat: THREE.MeshLambertMaterial, maps: Detail) {
  mat.onBeforeCompile = shader => {
    shader.uniforms.leaves = {value:maps.repairs};
    shader.vertexShader = 'varying vec3 hedgePos;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n hedgePos=position;');
    shader.fragmentShader = 'uniform sampler2D leaves; varying vec3 hedgePos;\n'+shader.fragmentShader
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        vec2 ground=hedgePos.xz+hedgePos.y*.36;
        float clusterShade=texture2D(leaves,ground/6.).g;
        float stem=texture2D(leaves,ground/1.2).r;
        diffuseColor.rgb *= vec3(1.,.94,.83)*clamp(.52+1.9*(clusterShade-.26)+2.3*(stem-.35),.14,1.17);
      `);
  };
}
