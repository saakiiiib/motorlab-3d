import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createRotorMesh, type RotorSceneObject } from './motorMesh';

export type CameraPresetId = 'iso' | 'front' | 'side';

const CAMERA_PRESETS: Record<CameraPresetId, { pos: [number, number, number]; target: [number, number, number]; fitRadius: number }> = {
  iso: { pos: [4.5, 3.0, 8.6], target: [0, 0, 0.55], fitRadius: 3.35 },
  front: { pos: [0.0, 0.0, 10.6], target: [0, 0, 0.5], fitRadius: 2.35 },
  side: { pos: [7.6, 4.2, 3.0], target: [0, 0, 0.45], fitRadius: 3.65 },
};

/** Scale camera offset from target so a sphere of radius fitRadius fits both vertical and horizontal FOV. */
function fittedPresetPos(preset: CameraPresetId, aspect: number, fovDeg: number): THREE.Vector3 {
  const cfg = CAMERA_PRESETS[preset];
  const target = new THREE.Vector3(...cfg.target);
  const offset = new THREE.Vector3(...cfg.pos).sub(target);
  const baseDist = offset.length();
  const halfV = THREE.MathUtils.degToRad(fovDeg) * 0.5;
  const safeAspect = Math.max(0.45, aspect);
  const halfH = Math.atan(Math.tan(halfV) * safeAspect);
  const minHalf = Math.min(halfV, halfH);
  const requiredDist = (cfg.fitRadius / Math.sin(minHalf)) * 1.06;
  const dist = Math.max(baseDist, requiredDist);
  return target.add(offset.normalize().multiplyScalar(dist));
}

export interface SceneSetup {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  motor: RotorSceneObject;
  setCameraPreset: (preset: CameraPresetId, instant?: boolean) => void;
  stepCamera: (dtSec: number) => void;
  resize: () => void;
  dispose: () => void;
}

/**
 * Studio-lit Three.js viewport with PMREM RoomEnvironment, ACES Filmic tone mapping,
 * and Iso/Front/Side camera presets facing +Z so positive ω rotates CCW about +Z.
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

  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
  camera.position.set(...CAMERA_PRESETS.iso.pos);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.enablePan = false;
  controls.minDistance = 4.2;
  controls.maxDistance = 24.0;
  controls.target.set(...CAMERA_PRESETS.iso.target);

  let activePreset: CameraPresetId = 'iso';
  let userOrbited = false;
  let desiredPos: THREE.Vector3 | null = null;
  let desiredTarget: THREE.Vector3 | null = null;

  // Cancel preset tween immediately when user manually orbits
  const onOrbitStart = (): void => {
    userOrbited = true;
    desiredPos = null;
    desiredTarget = null;
  };
  controls.addEventListener('start', onOrbitStart);

  const setCameraPreset = (preset: CameraPresetId, instant = false): void => {
    activePreset = preset;
    userOrbited = false;
    const cfg = CAMERA_PRESETS[preset];
    const aspect = camera.aspect || 1;
    const pos = fittedPresetPos(preset, aspect, camera.fov);
    if (instant) {
      camera.position.copy(pos);
      controls.target.set(...cfg.target);
      desiredPos = null;
      desiredTarget = null;
      controls.update();
      return;
    }
    desiredPos = pos;
    desiredTarget = new THREE.Vector3(...cfg.target);
  };

  const stepCamera = (dtSec: number): void => {
    if (desiredPos && desiredTarget) {
      const alpha = Math.min(1, 1 - Math.exp(-8 * Math.max(dtSec, 1 / 60)));
      camera.position.lerp(desiredPos, alpha);
      controls.target.lerp(desiredTarget, alpha);
      if (camera.position.distanceTo(desiredPos) < 0.02 && controls.target.distanceTo(desiredTarget) < 0.01) {
        camera.position.copy(desiredPos);
        controls.target.copy(desiredTarget);
        desiredPos = null;
        desiredTarget = null;
      }
    }
  };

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
    if (!userOrbited) {
      setCameraPreset(activePreset, true);
    }
  };
  resize();

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  window.addEventListener('resize', resize);

  const dispose = (): void => {
    controls.removeEventListener('start', onOrbitStart);
    resizeObserver.disconnect();
    window.removeEventListener('resize', resize);
    controls.dispose();
    motor.dispose();
    envTex.dispose();
    pmrem.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  };

  return { renderer, scene, camera, controls, motor, setCameraPreset, stepCamera, resize, dispose };
}
