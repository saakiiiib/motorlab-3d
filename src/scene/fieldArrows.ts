import * as THREE from 'three';
import { computeFieldArrows } from '../physics';

export interface AirgapFieldSnapshot {
  r_mm: number[];
  theta_deg: number[];
  Br_T: number[][];
  Btheta_T: number[][];
}

export interface FieldVisualsObject {
  group: THREE.Group;
  setVisible: (visible: boolean) => void;
  setAirgapData: (snap: AirgapFieldSnapshot) => void;
  update: (
    thetaRad: number,
    ia: number,
    ib: number,
    ic: number,
    torqueNm: number,
    cutawayEnabled: boolean,
  ) => void;
  dispose: () => void;
}

/** Build a clean 3D radial arrow pointing along +X (length = 1.0 unit), rotatable around Z. */
function makeRadialArrow(colorHex: number): {
  root: THREE.Group;
  shaftMat: THREE.MeshStandardMaterial;
  headMat: THREE.MeshStandardMaterial;
} {
  const root = new THREE.Group();
  const shaftMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.75,
    metalness: 0.15,
    roughness: 0.35,
    transparent: true,
    opacity: 0.92,
  });
  const headMat = shaftMat.clone();

  const shaftGeo = new THREE.CylinderGeometry(0.038, 0.038, 0.42, 12);
  shaftGeo.rotateZ(-Math.PI / 2);
  const shaft = new THREE.Mesh(shaftGeo, shaftMat);
  shaft.position.x = 0.21;
  root.add(shaft);

  const headGeo = new THREE.ConeGeometry(0.105, 0.24, 16);
  headGeo.rotateZ(-Math.PI / 2);
  const head = new THREE.Mesh(headGeo, headMat);
  head.position.x = 0.50;
  root.add(head);

  return { root, shaftMat, headMat };
}

/** Build a subtle 4-pole air-gap |B| texture from the slotless FEA polar_field_grid snapshot. */
function createAirgapBTexture(snap: AirgapFieldSnapshot): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Pick the radial index closest to the airgap (~9.0 mm)
    let rIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < snap.r_mm.length; i++) {
      const diff = Math.abs(snap.r_mm[i] - 9.0);
      if (diff < bestDiff) {
        bestDiff = diff;
        rIdx = i;
      }
    }
    const brRow = snap.Br_T[rIdx] ?? [];
    const btRow = snap.Btheta_T[rIdx] ?? [];
    const nTheta = brRow.length || 72;
    let maxB = 0.1;
    const bMag: number[] = [];
    for (let k = 0; k < nTheta; k++) {
      const m = Math.hypot(brRow[k] ?? 0, btRow[k] ?? 0);
      bMag.push(m);
      if (m > maxB) maxB = m;
    }

    const cx = size / 2;
    const cy = size / 2;
    const rIn = size * 0.34;
    const rOut = size * 0.49;
    ctx.clearRect(0, 0, size, size);

    for (let k = 0; k < nTheta; k++) {
      const a0 = (k / nTheta) * Math.PI * 2;
      const a1 = ((k + 1.15) / nTheta) * Math.PI * 2;
      const norm = Math.min(1, bMag[k] / maxB);
      const alpha = 0.08 + norm * 0.38;
      // Subtle cyan-to-amber flux magnitude tint (matches inferno/dark theme)
      const r = Math.round(45 + norm * 205);
      const g = Math.round(110 + norm * 90);
      const b = Math.round(195 - norm * 125);
      ctx.beginPath();
      ctx.arc(cx, cy, rOut, -a1, -a0);
      ctx.arc(cx, cy, rIn, -a0, -a1, true);
      ctx.closePath();
      ctx.fillStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Phase 5 3D field visuals:
 * - 4 stator MMF field arrows (outward at mmfAngle/+180°, inward at +90°/+270°), hidden when |i| < 0.05 A
 * - Curved electromagnetic torque arrow around the front shaft (CCW gold motoring, CW rose braking)
 * - Subtle FEA air-gap |B| flux ring overlay (cutaway mode)
 */
export function createFieldVisuals(): FieldVisualsObject {
  const group = new THREE.Group();

  // --- 1. Four stator field arrows ---
  const arrowsGroup = new THREE.Group();
  arrowsGroup.position.z = 2.68;
  group.add(arrowsGroup);

  const arrowDefs = [
    makeRadialArrow(0x2dd4bf), // outward 0 (emerald-cyan)
    makeRadialArrow(0x818cf8), // inward 90° (indigo-violet)
    makeRadialArrow(0x2dd4bf), // outward 180°
    makeRadialArrow(0x818cf8), // inward 270°
  ];
  for (const a of arrowDefs) {
    arrowsGroup.add(a.root);
  }

  // --- 2. Curved torque arrow around front shaft ---
  const torqueGroup = new THREE.Group();
  torqueGroup.position.z = 3.25;
  group.add(torqueGroup);

  const TORQUE_RADIUS = 0.72;
  const torqueMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.85,
    metalness: 0.15,
    roughness: 0.3,
    transparent: true,
    opacity: 0.92,
  });

  // Build reusable segmented arc (64 slices) whose drawRange scales cleanly with |torque|
  const MAX_ARC = Math.PI * 1.35;
  const ARC_TUBE_RAD = 0.042;
  const arcGeo = new THREE.TorusGeometry(TORQUE_RADIUS, ARC_TUBE_RAD, 10, 48, MAX_ARC);
  const arcMesh = new THREE.Mesh(arcGeo, torqueMat);
  torqueGroup.add(arcMesh);

  const torqueHeadGeo = new THREE.ConeGeometry(0.115, 0.25, 16);
  const torqueHead = new THREE.Mesh(torqueHeadGeo, torqueMat);
  torqueGroup.add(torqueHead);

  // --- 3. Subtle FEA air-gap |B| ring overlay ---
  const agGeo = new THREE.RingGeometry(0.84, 1.09, 72);
  const agMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const agMesh = new THREE.Mesh(agGeo, agMat);
  agMesh.position.z = 2.36;
  agMesh.visible = false;
  group.add(agMesh);

  let agTex: THREE.CanvasTexture | null = null;
  let userVisible = true;

  const setVisible = (visible: boolean): void => {
    userVisible = visible;
    group.visible = visible;
  };

  const setAirgapData = (snap: AirgapFieldSnapshot): void => {
    if (agTex) agTex.dispose();
    agTex = createAirgapBTexture(snap);
    agMat.map = agTex;
    agMat.needsUpdate = true;
  };

  const update: FieldVisualsObject['update'] = (
    thetaRad,
    ia,
    ib,
    ic,
    torqueNm,
    cutawayEnabled,
  ) => {
    group.visible = userVisible;
    if (!userVisible) return;

    // Air-gap |B| overlay rotates with rotor magnets and shows in cutaway mode
    agMesh.visible = Boolean(agTex) && cutawayEnabled;
    if (agMesh.visible) {
      agMesh.rotation.z = thetaRad;
    }

    // 4 Stator MMF arrows strictly from ia, ib, ic
    const spec = computeFieldArrows(ia, ib, ic);
    if (!spec) {
      arrowsGroup.visible = false;
    } else {
      arrowsGroup.visible = true;
      const rBase = 1.06;
      const lenScale = 0.65 + spec.strength * 0.55;
      for (let idx = 0; idx < 4; idx++) {
        const cfg = spec.arrows[idx];
        const a = arrowDefs[idx];
        const cosA = Math.cos(cfg.angleRad);
        const sinA = Math.sin(cfg.angleRad);
        if (cfg.direction === 'outward') {
          a.root.position.set(rBase * cosA, rBase * sinA, 0);
          a.root.rotation.z = cfg.angleRad;
        } else {
          // Start outside and point radially inward toward the airgap
          const rOuter = rBase + 0.62 * lenScale;
          a.root.position.set(rOuter * cosA, rOuter * sinA, 0);
          a.root.rotation.z = cfg.angleRad + Math.PI;
        }
        a.root.scale.set(lenScale, 0.85 + spec.strength * 0.25, 0.85 + spec.strength * 0.25);
        a.shaftMat.opacity = 0.45 + spec.strength * 0.5;
        a.headMat.opacity = 0.5 + spec.strength * 0.48;
      }
    }

    // Curved torque arrow: shrinks visibly as speed rises from 3.22 N·m stall to ~0 no-load
    const absTau = Math.abs(torqueNm);
    if (absTau < 0.002) {
      torqueGroup.visible = false;
    } else {
      torqueGroup.visible = true;
      const norm = Math.min(1, Math.pow(absTau / 3.22, 0.45));
      const sweep = Math.max(0.28, norm * MAX_ARC);
      const frac = sweep / MAX_ARC;
      const totalIndices = arcGeo.index ? arcGeo.index.count : 0;
      // TorusGeometry indexes by radialSegments * 6 per tubular segment
      const segs = Math.max(2, Math.round(48 * frac));
      arcGeo.setDrawRange(0, Math.min(totalIndices, segs * 10 * 6));

      const isPos = torqueNm >= 0;
      const colorHex = isPos ? 0xf59e0b : 0xfb7185;
      torqueMat.color.setHex(colorHex);
      torqueMat.emissive.setHex(colorHex);
      torqueMat.opacity = 0.45 + norm * 0.5;

      // Mirror Y for CW braking arrow so sweep runs clockwise from +X
      torqueGroup.scale.y = isPos ? 1 : -1;
      const tipAngle = (segs / 48) * MAX_ARC;
      torqueHead.position.set(
        TORQUE_RADIUS * Math.cos(tipAngle),
        TORQUE_RADIUS * Math.sin(tipAngle),
        0,
      );
      // Tangent to CCW circle at tipAngle is tipAngle + pi/2; Cone points along +Y by default
      torqueHead.rotation.z = tipAngle;
    }
  };

  const dispose = (): void => {
    for (const a of arrowDefs) {
      a.root.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
      a.shaftMat.dispose();
      a.headMat.dispose();
    }
    arcGeo.dispose();
    torqueHeadGeo.dispose();
    torqueMat.dispose();
    agGeo.dispose();
    agMat.dispose();
    if (agTex) agTex.dispose();
  };

  return { group, setVisible, setAirgapData, update, dispose };
}
