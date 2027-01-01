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
 * and a 3/4 perspective camera (~33° off-axis on +Z) so the motor reads with real 3D
 * cylindrical depth while positive ω remains clearly counterclockwise about +Z.
 */
export function createScene(container: HTMLElement): SceneSetup {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0e13);

  // Studio environment reflections for brushed steel & anodized aluminum
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.72;

  // Tighter product-photography FOV (35°) from a ~34° 3/4 elevated perspective on +Z
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(2.1, 1.8, 5.15);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.enablePan = false;
  controls.minDistance = 2.8;
  controls.maxDistance = 8.5;
  controls.target.set(0, 0.02, 0.05);

  // Balanced studio 3-point lighting
  const keyLight = new THREE.DirectionalLight(0xfff7ee, 1.65);
  keyLight.position.set(4.5, 5.5, 5.0);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0x9fc2f5, 0.55);
  fillLight.position.set(-5.0, -2.5, 3.0);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xe2ecff, 1.15);
  rimLight.position.set(-2.5, 4.0, -4.5);
  scene.add(rimLight);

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
    envTex.dispose();
    pmrem.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  };

  return { renderer, scene, camera, controls, motor, resize, dispose };
}
