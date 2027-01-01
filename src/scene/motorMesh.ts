import * as THREE from 'three';

export interface RotorSceneObject {
  root: THREE.Group;
  rotor: THREE.Group;
  update: (thetaRad: number, tWindingC: number, lockedRotor: boolean) => void;
  dispose: () => void;
}

/** Procedural brushed-metal roughness/bump texture so steel and aluminum catch studio highlights. */
function createBrushedMetalTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y++) {
      const v = 112 + Math.floor(Math.sin(y * 1.9) * 14 + ((y * 37) % 23) - 11);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(0, y, size, 1);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

/** Soft studio contact shadow underneath the motor housing (procedural radial gradient). */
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
      size * 0.06,
      size / 2,
      size / 2,
      size * 0.48,
    );
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  return new THREE.CanvasTexture(canvas);
}

/**
 * Phase 3 machined rotor disc with 4 permanent magnets (2 pole pairs, alternating N/S),
 * brushed steel shaft and back-iron, and a minimal dark anodized housing collar with an
 * honest winding-temperature thermal ring and mechanical lock caliper.
 * Positive ω rotates counterclockwise about +Z.
 */
export function createRotorMesh(): RotorSceneObject {
  const root = new THREE.Group();
  const rotor = new THREE.Group();
  root.add(rotor);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  const brushedTex = trackTex(createBrushedMetalTexture());
  const shadowTex = trackTex(createContactShadowTexture());

  // Soft studio contact shadow below the motor
  const shadowPlane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(4.8, 4.8)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
      }),
    ),
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, -1.78, 0);
  root.add(shadowPlane);

  // --- Stationary dark anodized housing collar ---
  const housingProfile = [
    new THREE.Vector2(1.36, -0.44),
    new THREE.Vector2(1.56, -0.44),
    new THREE.Vector2(1.62, -0.38),
    new THREE.Vector2(1.62, 0.34),
    new THREE.Vector2(1.55, 0.42),
    new THREE.Vector2(1.38, 0.42),
    new THREE.Vector2(1.34, 0.36),
    new THREE.Vector2(1.34, -0.38),
    new THREE.Vector2(1.36, -0.44),
  ];
  const housingGeo = trackGeo(new THREE.LatheGeometry(housingProfile, 48));
  housingGeo.rotateX(Math.PI / 2);
  const housingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1a2029,
      metalness: 0.84,
      roughness: 0.36,
      roughnessMap: brushedTex,
    }),
  );
  root.add(new THREE.Mesh(housingGeo, housingMat));

  // Rear dark backing plate inside the housing
  const backplateGeo = trackGeo(new THREE.CylinderGeometry(1.42, 1.42, 0.1, 48));
  backplateGeo.rotateX(Math.PI / 2);
  const backplate = new THREE.Mesh(
    backplateGeo,
    trackMat(new THREE.MeshStandardMaterial({ color: 0x11151c, metalness: 0.72, roughness: 0.5 })),
  );
  backplate.position.z = -0.36;
  root.add(backplate);

  // Recessed copper winding-temperature indicator ring seated inside the front bezel
  const thermalRingGeo = trackGeo(new THREE.TorusGeometry(1.41, 0.042, 14, 56));
  const thermalRingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6e472b,
      metalness: 0.78,
      roughness: 0.34,
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0,
    }),
  );
  const thermalRing = new THREE.Mesh(thermalRingGeo, thermalRingMat);
  thermalRing.position.z = 0.39;
  root.add(thermalRing);

  // Subtle machined bezel index ticks every 30°
  const majorTickGeo = trackGeo(new THREE.BoxGeometry(0.1, 0.018, 0.02));
  const minorTickGeo = trackGeo(new THREE.BoxGeometry(0.055, 0.012, 0.015));
  const tickMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x66748a, metalness: 0.7, roughness: 0.35 }),
  );
  for (let k = 0; k < 12; k++) {
    const angle = (k * Math.PI) / 6;
    const isMajor = k % 2 === 0;
    const tick = new THREE.Mesh(isMajor ? majorTickGeo : minorTickGeo, tickMat);
    const r = isMajor ? 1.50 : 1.51;
    tick.position.set(Math.cos(angle) * r, Math.sin(angle) * r, 0.422);
    tick.rotation.z = angle;
    root.add(tick);
  }

  // --- Mechanical rotor lock caliper mounted at top (12 o'clock) of the housing ---
  const lockGroup = new THREE.Group();
  root.add(lockGroup);

  const bracketMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x262f3d, metalness: 0.85, roughness: 0.3 }),
  );
  const bracket = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, 0.2, 0.48)), bracketMat);
  bracket.position.set(0, 1.66, 0.08);
  lockGroup.add(bracket);

  const steelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc8d2de,
      metalness: 0.92,
      roughness: 0.22,
      roughnessMap: brushedTex,
    }),
  );
  const pinGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 0.3, 12));
  for (const xOff of [-0.14, 0.14]) {
    const pin = new THREE.Mesh(pinGeo, steelMat);
    pin.position.set(xOff, 1.55, 0.18);
    lockGroup.add(pin);
  }

  const lockShoe = new THREE.Group();
  const shoeBodyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb8741e,
      metalness: 0.65,
      roughness: 0.32,
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0,
    }),
  );
  const shoePad = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.18, 0.38)), shoeBodyMat);
  shoePad.position.set(0, 1.38, 0.12);
  lockShoe.add(shoePad);
  lockGroup.add(lockShoe);

  // --- Rotor assembly (driven strictly by physics θ) ---
  const hubProfile = [
    new THREE.Vector2(0.24, -0.26),
    new THREE.Vector2(0.88, -0.26),
    new THREE.Vector2(0.92, -0.21),
    new THREE.Vector2(0.92, 0.21),
    new THREE.Vector2(0.86, 0.26),
    new THREE.Vector2(0.62, 0.26),
    new THREE.Vector2(0.58, 0.20),
    new THREE.Vector2(0.34, 0.20),
    new THREE.Vector2(0.30, 0.26),
    new THREE.Vector2(0.24, 0.26),
  ];
  const hubGeo = trackGeo(new THREE.LatheGeometry(hubProfile, 48));
  hubGeo.rotateX(Math.PI / 2);
  const hubMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x333c4a,
      metalness: 0.88,
      roughness: 0.28,
      roughnessMap: brushedTex,
    }),
  );
  rotor.add(new THREE.Mesh(hubGeo, hubMat));

  // 4 stainless socket-head bolts in the recessed hub ring
  const boltGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 12));
  boltGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const bolt = new THREE.Mesh(boltGeo, steelMat);
    bolt.position.set(Math.cos(a) * 0.46, Math.sin(a) * 0.46, 0.21);
    rotor.add(bolt);
  }

  // Stepped brushed-steel output shaft along +Z
  const shaftProfile = [
    new THREE.Vector2(0.0, -0.34),
    new THREE.Vector2(0.24, -0.34),
    new THREE.Vector2(0.24, 0.34),
    new THREE.Vector2(0.21, 0.38),
    new THREE.Vector2(0.21, 0.72),
    new THREE.Vector2(0.17, 0.76),
    new THREE.Vector2(0.0, 0.76),
  ];
  const shaftGeo = trackGeo(new THREE.LatheGeometry(shaftProfile, 32));
  shaftGeo.rotateX(Math.PI / 2);
  rotor.add(new THREE.Mesh(shaftGeo, steelMat));

  // Milled keyway slot on shaft nose (+X side, θ = 0)
  const keyway = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.06, 0.055, 0.32)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x161b22, metalness: 0.7, roughness: 0.45 })),
  );
  keyway.position.set(0.185, 0, 0.54);
  rotor.add(keyway);

  // Laser-inlaid radial index mark on the rotor shoulder at θ = 0 (+X)
  const indexMark = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.28, 0.036, 0.025)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe6edf6,
        metalness: 0.4,
        roughness: 0.25,
        emissive: new THREE.Color(0x3b4859),
        emissiveIntensity: 0.25,
      }),
    ),
  );
  indexMark.position.set(0.74, 0, 0.262);
  rotor.add(indexMark);

  // --- 4 curved permanent magnet arc segments (2 pole pairs: N, S, N, S) ---
  const northBodyMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x7c3638, metalness: 0.55, roughness: 0.32 }),
  );
  const southBodyMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x2d4f73, metalness: 0.55, roughness: 0.32 }),
  );
  const northStripeMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xc95252, metalness: 0.32, roughness: 0.3 }),
  );
  const southStripeMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x4b87c4, metalness: 0.32, roughness: 0.3 }),
  );

  const arcSpan = Math.PI * 0.40;
  const magnetInnerR = 0.92;
  const magnetOuterR = 1.24;
  const magnetDepth = 0.46;

  for (let i = 0; i < 4; i++) {
    const isNorth = i % 2 === 0;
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
        bevelSize: 0.016,
        bevelSegments: 2,
        curveSegments: 18,
      }),
    );
    geo.translate(0, 0, -magnetDepth / 2);
    rotor.add(new THREE.Mesh(geo, isNorth ? northBodyMat : southBodyMat));

    const stripeShape = new THREE.Shape();
    stripeShape.absarc(0, 0, magnetOuterR - 0.015, startAngle + 0.04, endAngle - 0.04, false);
    stripeShape.absarc(0, 0, magnetOuterR - 0.065, endAngle - 0.04, startAngle + 0.04, true);
    stripeShape.closePath();

    const stripeGeo = trackGeo(
      new THREE.ExtrudeGeometry(stripeShape, {
        depth: 0.018,
        bevelEnabled: false,
        curveSegments: 16,
      }),
    );
    stripeGeo.translate(0, 0, magnetDepth / 2 + 0.012);
    rotor.add(new THREE.Mesh(stripeGeo, isNorth ? northStripeMat : southStripeMat));
  }

  const glowColor = new THREE.Color();
  const baseCopper = new THREE.Color(0x6e472b);
  const hotCopper = new THREE.Color(0xb84a27);

  const update = (thetaRad: number, tWindingC: number, lockedRotor: boolean): void => {
    rotor.rotation.z = thetaRad;

    const targetY = lockedRotor ? -0.10 : 0.06;
    lockShoe.position.y += (targetY - lockShoe.position.y) * 0.35;
    shoeBodyMat.emissive.setHex(lockedRotor ? 0x994d00 : 0x000000);
    shoeBodyMat.emissiveIntensity = lockedRotor ? 0.55 : 0;

    const heat = Math.min(Math.max((tWindingC - 25) / (155 - 25), 0), 1);
    thermalRingMat.color.copy(baseCopper).lerp(hotCopper, heat);
    if (heat > 0.05) {
      const r = 1.0;
      const g = Math.max(0.10, 0.52 * (1 - heat * 0.85));
      const b = 0.04;
      glowColor.setRGB(r, g, b);
      thermalRingMat.emissive.copy(glowColor);
      thermalRingMat.emissiveIntensity = Math.pow(heat, 1.7) * 1.9;
    } else {
      thermalRingMat.emissive.setRGB(0, 0, 0);
      thermalRingMat.emissiveIntensity = 0;
    }
  };

  const dispose = (): void => {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    for (const t of textures) t.dispose();
  };

  return { root, rotor, update, dispose };
}
