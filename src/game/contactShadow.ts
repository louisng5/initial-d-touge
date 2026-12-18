import * as THREE from 'three';

// A shared, feathered footprint keeps cars grounded without a shadow-map pass.
const footprint = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
let material: THREE.MeshBasicMaterial | undefined;

export function contactShadow(width: number, length: number) {
  if (!material) {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.filter = 'blur(5px)';
    ctx.fillRect(10, 14, 44, 100);
    material = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(canvas), transparent: true, opacity: 0.76, depthWrite: false,
    });
  }
  const shadow = new THREE.Mesh(footprint, material);
  shadow.scale.set(width * 1.52, 1, length * 1.3);
  shadow.position.y = 0.065;
  return shadow;
}
