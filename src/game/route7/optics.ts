import * as THREE from 'three';

// Resolve local contact shading and bright reflections from a single scene
// render. Work in linear light until the final display transform.
const vertexShader = `
  varying vec2 st;
  void main() {
    st = uv;
    gl_Position = vec4(position.xy,0.,1.);
  }
`;

const fragmentShader = `
  uniform sampler2D plate, depth;
  uniform vec2 pixel;
  uniform mat4 unproject;
  uniform float day;
  varying vec2 st;
  vec3 pointAt(vec2 coord) {
    float z = texture2D(depth, coord).x;
    vec4 p = unproject * vec4(2.*vec3(coord,z)-1.,1.);
    return p.xyz / p.w;
  }

  float occlusion(vec3 p) {
    vec3 surface = cross(dFdx(p),dFdy(p));
    if (p.z < -120. || dot(surface,surface)<1.e-15) return 0.;
    vec3 n = normalize(surface);
    float range = clamp(-p.z*.066,.29,2.15);
    vec2 radius = pixel*clamp(-range/(2.*pixel.y*unproject[1][1]*p.z),3.,34.);
    float shade = 0.;
    // Spiral taps with depth falloff. Skip unrelated foreground silhouettes.
    vec2 axis = vec2(.92388,.38268);
    for (int i=0; i<12; i++) {
      vec2 offset = radius * axis * (.11+.079*float(i));
      vec3 v = pointAt(st+offset) - p;
      float dist = length(v);
      float near = 1.-smoothstep(.35*range,range,dist);
      shade += max(0.,dot(n,v)/max(dist,.0001)-.095)*near;
      axis = mat2(-.73737,.67549,-.67549,-.73737)*axis;
    }
    return clamp(shade*.225,0.,.59)*(1.-smoothstep(68.,120.,-p.z));
  }

  void main() {
    vec3 p = pointAt(st);
    vec3 color = texture2D(plate,st).rgb;
    vec3 glint = vec3(0.);
    vec3 surround = vec3(0.);
    for (int i=0;i<4;i++) {
      vec2 direction = vec2(i<2?1.:-1.,i==0||i==2?1.:-1.);
      vec3 detail = texture2D(plate,st+pixel*direction*.67).rgb;
      vec3 broad = texture2D(plate,st+pixel*direction*2.42).rgb;
      surround += min(detail,vec3(2.));
      glint += min(max(detail-.66,vec3(0.)),vec3(6.)) + min(max(broad-.76,vec3(0.)),vec3(4.));
    }
    color = mix(color, .25*surround, .16);
    color *= 1.-occlusion(p);
    color += glint*mix(.036,.018,day);

    // Soft highlight rolloff, gentle peripheral falloff and warm bounce.
    vec2 uv = st-.5;
    color *= (1.055-.55*dot(uv,uv));
    color *= mix(vec3(.96,.98,1.06),vec3(1.055,1.035,.978),day);
    color += day * vec3(.005,.006,.008);
    gl_FragColor = vec4(color,1.);
    #include <tonemapping_fragment>
    float luma = dot(gl_FragColor.rgb,vec3(.2126,.7152,.0722));
    gl_FragColor.rgb = mix(vec3(luma),gl_FragColor.rgb, .86);
    #include <colorspace_fragment>
  }
`;

export function streetCamera() {
  const size = new THREE.Vector2();
  const camera = new THREE.OrthographicCamera(-1,1,1,-1,0,1);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      plate: {value:null}, depth: {value:null}, unproject: {value:null},
      pixel: { value:new THREE.Vector2() }, day: { value:1 },
    },
    vertexShader,fragmentShader,depthWrite:false,depthTest:false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2,2),material);
  quad.frustumCulled = false;
  let target: THREE.WebGLRenderTarget | undefined;
  function release() {
    target?.dispose();
    target = undefined;
    material.uniforms.plate.value = material.uniforms.depth.value = null;
  }
  function render(renderer:THREE.WebGLRenderer, scene:THREE.Scene, lens:THREE.PerspectiveCamera, day:boolean) {
    renderer.getDrawingBufferSize(size);
    // Keep the direct renderer for devices without renderable HDR buffers,
    // and avoid allocating a full-resolution MSAA target on UHD displays.
    if (!renderer.extensions.has('EXT_color_buffer_float') || size.width*size.height>3_000_000) {
      release();
      renderer.render(scene,lens);
      return;
    }
    if (!target || target.width!==size.x || target.height!==size.y) {
      release();
      target = new THREE.WebGLRenderTarget(size.x,size.y,{
        type:THREE.HalfFloatType, samples: Math.min(renderer.capabilities.maxSamples,4),
        depthTexture: new THREE.DepthTexture(size.x,size.y,THREE.UnsignedIntType),
      });
      material.uniforms.pixel.value.set(1/size.x,1/size.y);
      material.uniforms.plate.value = target.texture;
      material.uniforms.depth.value = target.depthTexture;
    }
    material.uniforms.unproject.value = lens.projectionMatrixInverse;
    material.uniforms.day.value = day ? 1 : 0;
    renderer.setRenderTarget(target);
    renderer.render(scene,lens);
    renderer.setRenderTarget(null);
    renderer.render(quad,camera);
  }
  return {render,release};
}
