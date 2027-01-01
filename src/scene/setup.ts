import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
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
 * Studio-lit Three.js viewport with PMREM RoomEnvironment, ACES Filmic tone mapping,
 * and a 3/4 perspective camera on +Z so the Blender motor reads with real cylindrical
 * depth while positive ω rotates clearly counterclockwise about +Z.
 */
export function createScene(
  container: HTMLElement,
  onModelStatus?: (state: 'loading' | 'loaded' | 'fallback') => void,
): SceneSetup {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0e13);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.85;

  // 3/4 elevated product perspective on +Z
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
  camera.position.set(2.55, 2.0, 6.0);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.enablePan = false;
  controls.minDistance = 3.0;
  controls.maxDistance = 10.0;
  controls.target.set(0, 0.05, 0.15);

  const keyLight = new THREE.DirectionalLight(0xfff8f2, 1.8);
  keyLight.position.set(4.5, 5.5, 6.0);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xa3c6f7, 0.65);
  fillLight.position.set(-5.0, -2.5, 3.5);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xe6f0ff, 1.25);
  rimLight.position.set(-2.5, 4.5, -4.5);
  scene.add(rimLight);

  const motor = createRotorMesh(onModelStatus);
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
    envTex.dispose();
    pmrem.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  };

  return { renderer, scene, camera, controls, motor, resize, dispose };
}
