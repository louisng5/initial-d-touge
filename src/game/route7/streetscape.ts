import * as THREE from 'three';
import { TougeTrack } from '../../physics/track';
import { bridges, paint, randomStream } from './surface';

// Two views per stand keep trees visible at oblique angles. Each tree
// texture was baked from a high-detail mesh with separate branch and leaf materials.
export async function roadsideTrees(track: TougeTrack) {
  const loader = new THREE.TextureLoader();
  const materials = await Promise.all(['canopy', 'roadside'].map(async name => {
    const map = await loader.loadAsync('/route7/' + name + '.webp');
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    return new THREE.MeshBasicMaterial({map, side: THREE.DoubleSide, alphaTest: 0.38, alphaToCoverage: true});
  }));
  const rng = randomStream(1927);
  const trees = new THREE.Group();
  trees.name = 'Route7_Banyans';
  const geometry = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const obj = new THREE.Object3D();
  const tint = new THREE.Color();
  for (let start = 0; start < track.data.totalLength; start += 400) {
    const batches: THREE.Matrix4[][] = [[], []];
    const plant = (s: number, lat: number, lift: number, height: number) => {
      const p = track.sampleAtS(s);
      obj.position.set(p.centerX + lat * p.rx, p.elevationY - lat * Math.sin(p.bank) + lift, p.centerZ + lat * p.rz);
      const type = rng() < 0.66 ? 0 : 1;
      const matrices = batches[type];
      const width = Math.min(height * (0.78 + rng() * 0.42), 2 * (lat < 0 ? -lat - 7.7 : lat - 21.9));
      obj.scale.set(width, height, 1);
      obj.rotation.y = Math.PI * rng();
      for (let k = 0; k < 2; k++) {
        obj.updateMatrix();
        matrices.push(obj.matrix.clone());
        obj.rotation.y += Math.PI / 2;
      }
    };
    for (let s = start + 3; s < Math.min(start + 400, track.data.totalLength); s += 5 + 5 * rng()) {
      if (bridges.some(([b]) => Math.abs(s - b) < 8)) continue;
      const slope = s >= 2391 && s <= 6310;
      // Leave gaps for the Wong Tai Sin shopping frontage and the railway.
      if (slope) {
        plant(s, -22 - rng() * 5, 3.5, 12 + rng() * 10);
        plant(s, -42 - rng() * 8, 18, 16 + rng() * 14);
        plant(s, -15 - rng() * 2, 7, 13 + rng() * 13);
        plant(s, -12.5 - rng(), 2.5, 7 + rng() * 6);
        plant(s, -30 - rng() * 17, 12, 12 + rng() * 13);
        plant(s, -58 - rng() * 22, 28, 15 + rng() * 12);
      } else if ((s < 7010 || s > 7230) && rng() < 0.85) {
        plant(s, -14.5 - rng() * 3, -1, 8 + rng() * 7);
      }
      const clear = (s > 7010 && s < 7230) || (s > 4150 && s < 5520) || (s > 3040 && s < 3800);
      if (!clear && (s < 7964 || s > 8066) && s < 9300 && rng() < (slope ? 0.22 : 0.78)) {
        plant(s, 30 + rng() * 3, -3, 9 + rng() * 10);
      }
    }
    for (let s=start; s<start+400; s+=6) {
      if (s>7660 && s<7962) plant(s,27+rng()*6,-4,9+rng()*7);
      // The setback at Choi Hung has a planted strip between the road
      // and the lower floors, with gaps between the larger tree crowns.
      if (s>8410 && s<9190) {
        plant(s,25+rng()*2,-1,3+rng()*2.6);
        plant(s,36+rng()*6,-2,8+rng()*6);
      }
      if (s>9240 && s<9690) plant(s,42+rng()*8,-3,11+rng()*7);
    }
    batches.forEach((matrices, type) => {
      if (!matrices.length) return;
      const stand = new THREE.InstancedMesh(geometry, materials[type], matrices.length);
      matrices.forEach((matrix, i) => {
        stand.setMatrixAt(i, matrix);
        if (i % 2 === 0) tint.setRGB(0.64 + rng() * 0.40, 0.72 + rng() * 0.38, 0.64 + rng() * 0.45);
        stand.setColorAt(i, tint);
      });
      trees.add(stand);
    });
  }
  const setDay = (day: boolean) => {
    for (const material of materials) material.color.setHex(day ? 0xeafffa : 0x465372);
  };
  return { trees, setDay };
}

function signTexture(en: string, zh: string) {
  return paint(768, 192, ctx => {
    ctx.fillStyle = '#064a96';
    ctx.fillRect(0, 0, 768, 192);
    ctx.fillStyle = ctx.strokeStyle = '#f1f5f8';
    ctx.lineWidth = 5;
    ctx.strokeRect(4, 4, 760, 184);
    ctx.textAlign = 'center';
    ctx.font = 'bold 63px Arial, sans-serif';
    ctx.fillText(en, 434, 78, 592);
    ctx.font = 'bold 73px "Noto Sans CJK HK", "PingFang HK", sans-serif';
    ctx.fillText(zh, 434, 158, 600);
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(79, 149);
    ctx.lineTo(79, 43);
    ctx.moveTo(38, 88);
    ctx.lineTo(79, 43);
    ctx.lineTo(120, 88);
    ctx.stroke();
  });
}

/** Covered footways, district signs and the street-level retail edge at Wong Tai Sin. */
export function roadsideStructures(track: TougeTrack, retail: THREE.Texture, concrete: THREE.Texture) {
  const root = new THREE.Group();
  root.name = 'Route7_Frontages';
  const frames: THREE.Matrix4[] = [];
  const box = new THREE.Object3D();
  const panel = new THREE.PlaneGeometry(1, 1);
  for (const [s, en, zh] of bridges) {
    const p = track.sampleAtS(s);
    const yaw = -Math.atan2(p.fx, -p.fz);
    const frame = (lat: number, h: number, w: number, height: number, tilt = 0) => {
      box.position.set(p.centerX + lat*p.rx - 1.84*p.fx, p.elevationY + h, p.centerZ + lat*p.rz - 1.84*p.fz);
      box.rotation.set(0, yaw, tilt, 'YXZ');
      box.scale.set(w, height, 0.17);
      box.updateMatrix();
      frames.push(box.matrix.clone());
    };
    for (let k = 0; k < 16; k++) {
      frame(-8.9 + k * 2, 7.73, 0.15, 2.55);
      frame(-7.9 + k * 2, 7.73, 0.12, 3.1, k % 2 ? 0.70 : -0.70);
    }
    frame(6.7, 7.04, 32.8, 0.11);
    if (!en) continue;
    const map = signTexture(en, zh);
    const sign = new THREE.Mesh(panel, new THREE.MeshLambertMaterial({
      map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.53,
    }));
    sign.position.set(p.centerX - 2.12*p.fx, p.elevationY + 7.42, p.centerZ - 2.12*p.fz);
    sign.rotation.y = yaw;
    sign.scale.set(7.8, 1.95, 1);
    root.add(sign);
  }
  const truss = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial({color: 0xcdd7d8}), frames.length);
  frames.forEach((matrix, i) => truss.setMatrixAt(i, matrix));
  root.add(truss);

  // The two blocks meet the glass walk at station 7115. A continuous
  // facade on each side keeps the lettering unique along the approach.
  for (const side of [-1, 1]) {
    const map = mallFrontage(side > 0);
    const shop = new THREE.MeshLambertMaterial({map, emissive: 0xffcfab, emissiveMap: map, emissiveIntensity: 0.28});
    shop.onBeforeCompile = shader => {
      shader.uniforms.storefront = { value: retail };
      shader.uniforms.stone = { value: concrete };
      shader.fragmentShader = 'uniform sampler2D storefront, stone;\n' + shader.fragmentShader
        .replace('#include <map_fragment>', `
          #include <map_fragment>
          vec2 bay = vMapUv * vec2(20.,2.85) - vec2(0.,.454);
          vec3 panes = texture2D(storefront,bay).rgb;
          float lit = fract(sin(floor(bay.x)*23.657)*435.53);
          float frame = smoothstep(.0,.055,abs(fract(bay.x+.5)-.5));
          float grime = texture2D(stone,vMapUv*vec2(23.,2.)).g;
          float shopfront = step(0.,bay.y)*step(bay.y,1.);
          diffuseColor.rgb = mix(diffuseColor.rgb*(.54+grime),panes*(.31+.55*lit)*frame,shopfront);
        `).replace('#include <emissivemap_fragment>', `
          #include <emissivemap_fragment>
          totalEmissiveRadiance = mix(totalEmissiveRadiance,panes*(.075+.29*lit)*frame,shopfront);
        `);
    };
    const stone = new THREE.MeshLambertMaterial({color: 0xb8ad98});
    stone.onBeforeCompile = shader => {
      shader.uniforms.pores = {value: concrete};
      shader.vertexShader = 'varying vec3 post;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n post = position;');
      shader.fragmentShader = 'uniform sampler2D pores; varying vec3 post;\n'+shader.fragmentShader
        .replace('#include <color_fragment>', `
          #include <color_fragment>
          float age = texture2D(pores,vec2(post.x+post.z,post.y)/2.95).g;
          diffuseColor.rgb *= (.44+1.26*age) * (.48+.52*smoothstep(0.,1.7,3.5-abs(post.y)));
        `);
    };
    const block = new THREE.Mesh(new THREE.BoxGeometry(158, 14, 10), [stone, stone, stone, stone, shop, stone]);
    const p = track.sampleAtS(7115);
    const lat = side < 0 ? -16.6 : 29;
    block.rotation.set(0, -Math.atan2(p.fx, -p.fz) - side * Math.PI/2, 0);
    block.position.set(p.centerX + lat*p.rx, p.elevationY + 4.65, p.centerZ + lat*p.rz);
    root.add(block);
    const awning = new THREE.Mesh(new THREE.BoxGeometry(157, 0.47, 1.3), stone);
    awning.rotation.copy(block.rotation);
    awning.position.copy(block.position);
    awning.translateZ(5.6);
    root.add(awning);
    // Recessed glazed shop fronts, with columns supporting the projecting
    // walkway. Keep the whole colonnade in a single draw call on each side.
    const pillars = new THREE.InstancedMesh(new THREE.BoxGeometry(.59, 7.0, .64), stone, 20);
    pillars.rotation.copy(block.rotation);
    pillars.position.copy(block.position);
    const post = new THREE.Matrix4();
    for (let i=0; i<20; i++) pillars.setMatrixAt(i,post.makeTranslation(i*7.9-75,-3.65,5.51));
    root.add(pillars);
  }
  return root;
}

function mallFrontage(south: boolean) {
  return paint(4096, 384, ctx => {
    const rng = randomStream(south ? 940 : 335);
    ctx.fillStyle = south ? '#323236' : '#b6ab92';
    ctx.fillRect(0, 0, 4096, 384);
    const glass = ctx.createLinearGradient(0, 0, 0, 384);
    glass.addColorStop(0, '#7d98a7');
    glass.addColorStop(0.3, '#273b4d');
    glass.addColorStop(0.64, '#182534');
    glass.addColorStop(1, '#544435');
    for (let i = 0; i < 80; i++) {
      const x = i * 51.2;
      ctx.fillStyle = glass;
      ctx.fillRect(x, 11, 48, 373);
      ctx.fillStyle = '#acd6ea24';
      ctx.fillRect(x, 14, 6 + 36 * rng(), 110);
      ctx.fillStyle = '#303944';
      ctx.fillRect(x, 49, 49, 4);
      ctx.fillRect(x, 93, 49, 4);
      ctx.fillStyle = i % 4 ? '#d2a56d' : '#f6d99d';
      ctx.fillRect(x + 2, 209, 43, 5);
      ctx.fillStyle = '#d5a76f44';
      ctx.fillRect(x + 2, 215, 43, 13 + 64 * rng());
      if (i % 4 === 0) {
        ctx.fillStyle = '#a59e90';
        ctx.fillRect(x, 177, 16, 207);
        ctx.fillStyle = '#57504c';
        ctx.fillRect(x + 16, 177, 8, 207);
      }
    }
    ctx.fillStyle = south ? '#513a38' : '#b22f26';
    ctx.fillRect(0, 125, 4096, 58);
    ctx.fillStyle = '#e0543d';
    ctx.fillRect(0, 119, 4096, 8);
    ctx.fillStyle = '#ba302d';
    const x = south ? 2820 : 1340;
    ctx.fillRect(x - 388, 108, 776, 75);
    ctx.fillStyle = '#fff2d9';
    ctx.textAlign = 'center';
    ctx.font = 'bold 52px "Noto Sans CJK HK", "PingFang HK", sans-serif';
    ctx.fillText('黃 大 仙 中 心     TEMPLE MALL', x, 164, 735);
  });
}
