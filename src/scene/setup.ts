import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createRotorMesh, type RotorSceneObject } from './motorMesh';

export interface SceneSetup {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  motor: RotorSceneObject;
  resize: () => void;
  dispose: () => void;
}

/**
 * Three.js viewport setup with touch-friendly orbit controls and the Phase 3 rotor disc.
 * Camera faces the +Z end of the motor so positive ω rotates counterclockwise.
 */
export function createScene(container: HTMLElement): SceneSetup {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0d1117);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
  // Slight perspective angle from +Z so depth and counterclockwise +Z rotation are both clear.
  camera.position.set(0.4, -0.55, 4.35);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 2.4;
  controls.maxDistance = 8.5;
  controls.target.set(0, 0, 0);

  const ambient = new THREE.AmbientLight(0xffffff, 0.7);
  scene.add(ambient);

  const keyLight = new THREE.DirectionalLight(0xffffff, 2.1);
  keyLight.position.set(3.5, 5, 5.5);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.75);
  fillLight.position.set(-4, -3, 2);
  scene.add(fillLight);

  const motor = createRotorMesh();
  scene.add(motor.root);

  const resize = (): void => {
    const width = container.clientWidth || 1;
    const height = container.clientHeight || 1;
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  resize();

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  window.addEventListener('resize', resize);

  const dispose = (): void => {
    resizeObserver.disconnect();
    window.removeEventListener('resize', resize);
    controls.dispose();
    motor.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  };

  return { renderer, scene, camera, controls, motor, resize, dispose };
}
