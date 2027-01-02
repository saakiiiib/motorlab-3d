import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { computeCoilVisual } from './coilColor';

export interface RotorSceneObject {
  root: THREE.Group;
  ready: Promise<void>;
  setCutaway: (enabled: boolean) => void;
  update: (
    thetaRad: number,
    coilCurrents: readonly [number, number, number, number, number, number],
    tWindingC: number,
    lockedRotor: boolean,
  ) => void;
  dispose: () => void;
}

const COIL_NAMES = ['Coil_A1', 'Coil_B1', 'Coil_C1', 'Coil_A2', 'Coil_B2', 'Coil_C2'] as const;

/** Soft radial studio contact shadow beneath the motor housing (procedural). */
function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.08,
      size / 2,
      size / 2,
      size * 0.48,
    );
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.56)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  return new THREE.CanvasTexture(canvas);
}

/** Minimal procedural fallback if motor.glb fails to load. */
function buildFallbackRotor(): { group: THREE.Group; rotor: THREE.Group } {
  const group = new THREE.Group();
  const rotor = new THREE.Group();
  group.add(rotor);

  const housing = new THREE.Mesh(
    new THREE.TorusGeometry(1.48, 0.12, 16, 48),
    new THREE.MeshStandardMaterial({ color: 0x1b2029, metalness: 0.8, roughness: 0.38 }),
  );
  group.add(housing);

  const disc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.95, 0.95, 0.4, 32).rotateX(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x333c4a, metalness: 0.85, roughness: 0.3 }),
  );
  rotor.add(disc);

  const mark = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.07, 0.44),
    new THREE.MeshStandardMaterial({ color: 0xd8e0ea }),
  );
  mark.position.set(0.42, 0, 0);
  rotor.add(mark);

  return { group, rotor };
}

/**
 * Loads the Blender-built Maxon EC-4pole 30 GLB model (public/models/motor.glb)
 * and binds named nodes to physics state:
 * - Rotor: rotates counterclockwise about +Z from interpolated physics θ
 * - Housing_Cutaway / Housing_Full / Housing_Front: Phase 4 cutaway toggle
 * - Coil_A1..C2: signed phase-current coloring (±30 A) + tWinding thermal glow (25..155 °C)
 * - LockClamp: moves radially inward when lockedRotor is true
 */
export function createRotorMesh(
  onStatus?: (state: 'loading' | 'loaded' | 'fallback') => void,
): RotorSceneObject {
  const root = new THREE.Group();

  const shadowTex = createContactShadowTexture();
  const shadowGeo = new THREE.PlaneGeometry(9.5, 9.5);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, -1.72, 0);
  root.add(shadowPlane);

  let modelGroup: THREE.Object3D | null = null;
  let rotorNode: THREE.Object3D | null = null;
  let housingFullNode: THREE.Object3D | null = null;
  let housingFrontNode: THREE.Object3D | null = null;
  let housingCutawayNode: THREE.Object3D | null = null;
  let lockClampNode: THREE.Object3D | null = null;
  let lockClampBaseY = 0.0158;
  let lockPadMat: THREE.MeshStandardMaterial | null = null;
  let cutawayEnabled = true;

  const coilMaterials: (THREE.MeshStandardMaterial | null)[] = [null, null, null, null, null, null];

  const applyCutawayVisibility = (): void => {
    if (housingCutawayNode) housingCutawayNode.visible = cutawayEnabled;
    if (housingFullNode) housingFullNode.visible = !cutawayEnabled;
    if (housingFrontNode) housingFrontNode.visible = !cutawayEnabled;
  };

  onStatus?.('loading');

  const loader = new GLTFLoader();
  const modelUrl = `${import.meta.env.BASE_URL}models/motor.glb`;

  const ready = new Promise<void>((resolve) => {
    loader.load(
      modelUrl,
      (gltf) => {
        const scene = gltf.scene;
        // Model is built to real Maxon EC-4pole 30 scale (30 mm OD = 0.030 m).
        scene.scale.setScalar(100);
        root.add(scene);
        modelGroup = scene;

        rotorNode = scene.getObjectByName('Rotor') ?? null;
        housingFullNode = scene.getObjectByName('Housing_Full') ?? null;
        housingFrontNode = scene.getObjectByName('Housing_Front') ?? null;
        housingCutawayNode = scene.getObjectByName('Housing_Cutaway') ?? null;
        applyCutawayVisibility();

        lockClampNode = scene.getObjectByName('LockClamp') ?? null;
        if (lockClampNode) {
          lockClampBaseY = lockClampNode.position.y;
          const padObj = lockClampNode.getObjectByName('LockClamp_Pad');
          if (padObj instanceof THREE.Mesh && padObj.material instanceof THREE.MeshStandardMaterial) {
            lockPadMat = padObj.material;
          }
        }

        for (let idx = 0; idx < COIL_NAMES.length; idx++) {
          const coilObj = scene.getObjectByName(COIL_NAMES[idx]);
          if (!coilObj) continue;
          coilObj.traverse((child) => {
            if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
              coilMaterials[idx] = child.material;
            }
          });
        }

        onStatus?.('loaded');
        resolve();
      },
      undefined,
      (err) => {
        console.warn('Failed to load motor.glb, using procedural fallback:', err);
        const fb = buildFallbackRotor();
        root.add(fb.group);
        modelGroup = fb.group;
        rotorNode = fb.rotor;
        onStatus?.('fallback');
        resolve();
      },
    );
  });

  const setCutaway = (enabled: boolean): void => {
    cutawayEnabled = enabled;
    applyCutawayVisibility();
  };

  const update: RotorSceneObject['update'] = (thetaRad, coilCurrents, tWindingC, lockedRotor) => {
    if (rotorNode) {
      // Positive ω -> increasing thetaRad -> counterclockwise about +Z.
      rotorNode.rotation.z = thetaRad;
    }

    if (lockClampNode) {
      const targetY = lockedRotor ? lockClampBaseY - 0.0018 : lockClampBaseY + 0.0008;
      lockClampNode.position.y += (targetY - lockClampNode.position.y) * 0.3;
    }

    if (lockPadMat) {
      lockPadMat.emissive.setHex(lockedRotor ? 0x6b3a08 : 0x000000);
      lockPadMat.emissiveIntensity = lockedRotor ? 0.45 : 0;
    }

    for (let idx = 0; idx < coilMaterials.length; idx++) {
      const mat = coilMaterials[idx];
      if (!mat) continue;
      const vis = computeCoilVisual(coilCurrents[idx], tWindingC);
      mat.color.setRGB(vis.baseRgb[0], vis.baseRgb[1], vis.baseRgb[2]);
      mat.emissive.setRGB(vis.emissiveRgb[0], vis.emissiveRgb[1], vis.emissiveRgb[2]);
      mat.emissiveIntensity = vis.emissiveIntensity;
    }
  };

  const dispose = (): void => {
    shadowGeo.dispose();
    shadowMat.dispose();
    shadowTex.dispose();
    if (modelGroup) {
      modelGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) m.dispose();
        }
      });
    }
  };

  return { root, ready, setCutaway, update, dispose };
}
