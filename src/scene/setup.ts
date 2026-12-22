import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export interface SceneSetup {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  placeholder: THREE.Mesh;
  resize: () => void;
  dispose: () => void;
}

/**
 * Phase 1 placeholder scene: renderer, orbit controls, lights, resize
 * handling and a simple placeholder mesh. Real motor geometry arrives in
 * Phase 4; nothing here is driven by physics yet.
 */
export function createScene(container: HTMLElement): SceneSetup {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x101418);

  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.set(3.2, 2.2, 4.2);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.target.set(0, 0, 0);

  const ambient = new THREE.AmbientLight(0xffffff, 0.6);
  scene.add(ambient);

  const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
  keyLight.position.set(4, 6, 3);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0x88aaff, 0.7);
  fillLight.position.set(-5, -2, -4);
  scene.add(fillLight);

  // Placeholder: a torus standing in for the future motor cutaway.
  const placeholder = new THREE.Mesh(
    new THREE.TorusGeometry(1, 0.38, 24, 64),
    new THREE.MeshStandardMaterial({ color: 0xb87333, metalness: 0.65, roughness: 0.35 }),
  );
  scene.add(placeholder);

  const resize = (): void => {
    const width = container.clientWidth || 1;
    const height = container.clientHeight || 1;
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener('resize', resize);

  const dispose = (): void => {
    window.removeEventListener('resize', resize);
    controls.dispose();
    placeholder.geometry.dispose();
    (placeholder.material as THREE.Material).dispose();
    renderer.dispose();
    renderer.domElement.remove();
  };

  return { renderer, scene, camera, controls, placeholder, resize, dispose };
}
