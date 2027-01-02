import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { computeCoilVisual } from './coilColor';
import { createFieldVisuals, type AirgapFieldSnapshot } from './fieldArrows';

export interface RotorSceneObject {
  root: THREE.Group;
  ready: Promise<void>;
  setCutaway: (enabled: boolean) => void;
  setFieldsVisible: (visible: boolean) => void;
  setAirgapData: (snap: AirgapFieldSnapshot) => void;
  update: (
    thetaRad: number,
    coilCurrents: readonly [number, number, number, number, number, number],
    tWindingC: number,
    lockedRotor: boolean,
    torqueNm: number,
  ) => void;
  dispose: () => void;
}

const COIL_NAMES = ['Coil_A1', 'Coil_B1', 'Coil_C1', 'Coil_A2', 'Coil_B2', 'Coil_C2'] as const;
const MAGNET_N_NAMES = ['Magnet_N1', 'Magnet_N2'] as const;
const MAGNET_S_NAMES = ['Magnet_S1', 'Magnet_S2'] as const;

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

/** Crisp small N / S medallion texture placed on the neutral-metal magnet faces. */
function createPoleBadgeTexture(label: 'N' | 'S'): THREE.CanvasTexture {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = label === 'N' ? 'rgba(196, 56, 62, 0.92)' : 'rgba(56, 108, 196, 0.92)';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(235, 240, 247, 0.78)';
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 46px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, size / 2, size / 2 + 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Machined split shaft-collar brake caliper mounted around the protruding front shaft.
 * Opens cleanly when unlocked; jaws clamp onto the Ø5 mm shaft with a subtle brass
 * friction shoe and indicator ring when lockedRotor is true.
 */
function buildShaftBrakeCaliper(): {
  group: THREE.Group;
  upperJaw: THREE.Group;
  lowerJaw: THREE.Group;
  shoeMat: THREE.MeshStandardMaterial;
  dispose: () => void;
} {
  const group = new THREE.Group();
  // Front shaft extends along +Z past the front flange (~z = 3.2..4.8 in scaled scene units)
  group.position.set(0, 0, 3.85);

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x262c36,
    metalness: 0.85,
    roughness: 0.32,
  });
  const boltMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4b2,
    metalness: 0.9,
    roughness: 0.25,
  });
  const shoeMat = new THREE.MeshStandardMaterial({
    color: 0xb6863b,
    metalness: 0.72,
    roughness: 0.38,
  });

  const makeJaw = (sign: 1 | -1): THREE.Group => {
    const jaw = new THREE.Group();
    // Semicircular machined caliper collar half
    const outerGeo = new THREE.CylinderGeometry(
      0.56,
      0.56,
      0.42,
      24,
      1,
      false,
      sign > 0 ? -Math.PI * 0.44 : Math.PI * 0.56,
      Math.PI * 0.88,
    );
    outerGeo.rotateX(Math.PI / 2);
    const outer = new THREE.Mesh(outerGeo, bodyMat);
    jaw.add(outer);

    // Inner brass friction shoe arc
    const shoeGeo = new THREE.CylinderGeometry(
      0.34,
      0.34,
      0.44,
      20,
      1,
      false,
      sign > 0 ? -Math.PI * 0.38 : Math.PI * 0.62,
      Math.PI * 0.76,
    );
    shoeGeo.rotateX(Math.PI / 2);
    const shoe = new THREE.Mesh(shoeGeo, shoeMat);
    jaw.add(shoe);

    // Mounting flange lug + socket-head bolt
    const lug = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.36), bodyMat);
    lug.position.set(0.56, sign * 0.11, 0);
    jaw.add(lug);

    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.22, 12), boltMat);
    bolt.position.set(0.60, sign * 0.16, 0);
    jaw.add(bolt);

    return jaw;
  };

  const upperJaw = makeJaw(1);
  const lowerJaw = makeJaw(-1);
  group.add(upperJaw, lowerJaw);

  const dispose = (): void => {
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.geometry.dispose();
    });
    bodyMat.dispose();
    boltMat.dispose();
    shoeMat.dispose();
  };

  return { group, upperJaw, lowerJaw, shoeMat, dispose };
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
 * - Magnets: muted neutral nickel-plated metal with small N/S pole medallions
 * - Housing_Cutaway / Housing_Full / Housing_Front: Phase 4 cutaway toggle
 * - Coil_A1..C2: amber (+I) / cyan (-I) coloring (±30 A) + crimson thermal glow (25..155 °C)
 * - Shaft brake caliper: clamps onto the front shaft when lockedRotor is true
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

  const badgeTexN = createPoleBadgeTexture('N');
  const badgeTexS = createPoleBadgeTexture('S');
  const badgeGeo = new THREE.CircleGeometry(0.0017, 20);
  const badgeMatN = new THREE.MeshBasicMaterial({ map: badgeTexN, transparent: true, depthWrite: false });
  const badgeMatS = new THREE.MeshBasicMaterial({ map: badgeTexS, transparent: true, depthWrite: false });

  const caliper = buildShaftBrakeCaliper();
  caliper.group.visible = false;
  root.add(caliper.group);

  const fields = createFieldVisuals();
  root.add(fields.group);

  let modelGroup: THREE.Object3D | null = null;
  let rotorNode: THREE.Object3D | null = null;
  let housingFullNode: THREE.Object3D | null = null;
  let housingFrontNode: THREE.Object3D | null = null;
  let housingCutawayNode: THREE.Object3D | null = null;
  let cutawayEnabled = true;
  let jawOffset = 0.22;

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

        // Hide the raw GLB floating LockClamp block; replaced by the machined shaft brake caliper.
        const glbClamp = scene.getObjectByName('LockClamp');
        if (glbClamp) glbClamp.visible = false;

        // Restyle magnets to muted neutral nickel-plated NdFeB metal so they never clash with coils.
        const recolorMagnets = (names: readonly string[], hex: number): void => {
          for (const name of names) {
            const obj = scene.getObjectByName(name);
            if (!obj) continue;
            obj.traverse((child) => {
              if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
                child.material.color.setHex(hex);
                child.material.metalness = 0.80;
                child.material.roughness = 0.30;
              }
            });
          }
        };
        recolorMagnets(MAGNET_N_NAMES, 0x74787f);
        recolorMagnets(MAGNET_S_NAMES, 0x68707a);

        // Attach small N/S markings on the rotor's front magnet faces (in GLB meter units)
        if (rotorNode) {
          const rBadge = 0.0068;
          const zFront = 0.0228;
          const poles: { ang: number; mat: THREE.MeshBasicMaterial }[] = [
            { ang: 0, mat: badgeMatN },
            { ang: Math.PI / 2, mat: badgeMatS },
            { ang: Math.PI, mat: badgeMatN },
            { ang: (3 * Math.PI) / 2, mat: badgeMatS },
          ];
          for (const p of poles) {
            const m = new THREE.Mesh(badgeGeo, p.mat);
            m.position.set(rBadge * Math.cos(p.ang), rBadge * Math.sin(p.ang), zFront);
            rotorNode.add(m);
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

  const update: RotorSceneObject['update'] = (thetaRad, coilCurrents, tWindingC, lockedRotor, torqueNm) => {
    if (rotorNode) {
      // Positive ω -> increasing thetaRad -> counterclockwise about +Z.
      rotorNode.rotation.z = thetaRad;
    }

    // Show & smoothly clamp the machined shaft brake caliper only when rotor is locked
    caliper.group.visible = lockedRotor;
    const targetJaw = lockedRotor ? 0.02 : 0.22;
    jawOffset += (targetJaw - jawOffset) * 0.35;
    caliper.upperJaw.position.y = jawOffset;
    caliper.lowerJaw.position.y = -jawOffset;
    caliper.shoeMat.emissive.setHex(lockedRotor ? 0x6b3a08 : 0x000000);
    caliper.shoeMat.emissiveIntensity = lockedRotor ? 0.38 : 0;

    fields.update(thetaRad, coilCurrents[0], coilCurrents[1], coilCurrents[2], torqueNm, cutawayEnabled);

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
    badgeGeo.dispose();
    badgeMatN.dispose();
    badgeMatS.dispose();
    badgeTexN.dispose();
    badgeTexS.dispose();
    caliper.dispose();
    fields.dispose();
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

  return {
    root,
    ready,
    setCutaway,
    setFieldsVisible: fields.setVisible,
    setAirgapData: fields.setAirgapData,
    update,
    dispose,
  };
}
