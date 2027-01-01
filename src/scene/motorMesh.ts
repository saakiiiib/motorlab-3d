import * as THREE from 'three';

export interface RotorSceneObject {
  root: THREE.Group;
  rotor: THREE.Group;
  update: (thetaRad: number, tWindingC: number, lockedRotor: boolean) => void;
  dispose: () => void;
}

/**
 * Phase 3 simple rotor disc with 4 magnets (2 pole pairs, alternating N/S),
 * rotating counterclockwise about +Z for positive ω, plus a minimal stationary
 * stator reference ring. Full 6-coil cutaway arrives in Phase 4.
 */
export function createRotorMesh(): RotorSceneObject {
  const root = new THREE.Group();
  const rotor = new THREE.Group();
  root.add(rotor);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Stationary outer reference ring (copper-tinted, glows subtly with winding temperature 25..155 °C).
  const statorRingGeo = trackGeo(new THREE.TorusGeometry(1.48, 0.08, 18, 64));
  const statorRingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb87333,
      metalness: 0.65,
      roughness: 0.35,
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0,
    }),
  );
  const statorRing = new THREE.Mesh(statorRingGeo, statorRingMat);
  root.add(statorRing);

  // Stationary reference ticks every 60° so rotation is easy to judge visually.
  const tickGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.04, 0.14));
  const tickMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.5, roughness: 0.4 }),
  );
  for (let k = 0; k < 6; k++) {
    const angle = (k * Math.PI) / 3;
    const tick = new THREE.Mesh(tickGeo, tickMat);
    tick.position.set(Math.cos(angle) * 1.62, Math.sin(angle) * 1.62, 0);
    tick.rotation.z = angle;
    root.add(tick);
  }

  // Visual lock clamp indicator on the stationary ring (visible only when lockedRotor is true).
  const clampGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.22, 0.52));
  const clampMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: new THREE.Color(0xb45309),
      emissiveIntensity: 0.45,
      metalness: 0.3,
      roughness: 0.4,
    }),
  );
  const lockClamp = new THREE.Mesh(clampGeo, clampMat);
  lockClamp.position.set(0, 1.32, 0);
  lockClamp.visible = false;
  root.add(lockClamp);

  // Rotor core disc (axis along +Z).
  const discGeo = trackGeo(new THREE.CylinderGeometry(1.05, 1.05, 0.36, 48));
  discGeo.rotateX(Math.PI / 2);
  const discMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.32 }),
  );
  const disc = new THREE.Mesh(discGeo, discMat);
  rotor.add(disc);

  // Central steel shaft along +Z.
  const shaftGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.95, 28));
  shaftGeo.rotateX(Math.PI / 2);
  const shaftMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.85, roughness: 0.2 }),
  );
  const shaft = new THREE.Mesh(shaftGeo, shaftMat);
  rotor.add(shaft);

  // 4 permanent magnets (2 pole pairs: N, S, N, S) around the rotor perimeter.
  const northMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xef4444, metalness: 0.35, roughness: 0.35 }),
  );
  const southMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b82f6, metalness: 0.35, roughness: 0.35 }),
  );

  const arcSpan = Math.PI * 0.36; // ~65° per magnet pole, leaving clear gaps between poles
  const magnetInnerR = 0.86;
  const magnetOuterR = 1.22;
  const magnetDepth = 0.42;

  for (let i = 0; i < 4; i++) {
    const centerAngle = (i * Math.PI) / 2;
    const startAngle = centerAngle - arcSpan / 2;
    const endAngle = centerAngle + arcSpan / 2;

    const shape = new THREE.Shape();
    shape.absarc(0, 0, magnetOuterR, startAngle, endAngle, false);
    shape.absarc(0, 0, magnetInnerR, endAngle, startAngle, true);
    shape.closePath();

    const geo = trackGeo(
      new THREE.ExtrudeGeometry(shape, {
        depth: magnetDepth,
        bevelEnabled: true,
        bevelThickness: 0.02,
        bevelSize: 0.02,
        bevelSegments: 2,
        curveSegments: 20,
      }),
    );
    geo.translate(0, 0, -magnetDepth / 2);

    const mesh = new THREE.Mesh(geo, i % 2 === 0 ? northMat : southMat);
    rotor.add(mesh);
  }

  // Bright radial index stripe on pole 0 (+X at θ = 0) so revolution speed & direction are unmistakable.
  const markerGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.1, 0.48));
  const markerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: new THREE.Color(0x94a3b8),
      emissiveIntensity: 0.2,
      metalness: 0.2,
      roughness: 0.3,
    }),
  );
  const marker = new THREE.Mesh(markerGeo, markerMat);
  marker.position.set(0.56, 0, 0.02);
  rotor.add(marker);

  const glowColor = new THREE.Color();

  const update = (thetaRad: number, tWindingC: number, lockedRotor: boolean): void => {
    // Positive ω -> increasing thetaRad -> counterclockwise about +Z.
    rotor.rotation.z = thetaRad;
    lockClamp.visible = lockedRotor;

    // Honest thermal glow on the copper reference ring: scales from 25 °C (0) to 155 °C (1).
    const heat = Math.min(Math.max((tWindingC - 25) / (155 - 25), 0), 1);
    if (heat > 0.02) {
      glowColor.setRGB(1.0, Math.max(0.18, 0.45 - 0.3 * heat), 0.05);
      statorRingMat.emissive.copy(glowColor);
      statorRingMat.emissiveIntensity = heat * heat * 1.4;
    } else {
      statorRingMat.emissive.setRGB(0, 0, 0);
      statorRingMat.emissiveIntensity = 0;
    }
  };

  const dispose = (): void => {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
  };

  return { root, rotor, update, dispose };
}
