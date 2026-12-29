import * as THREE from 'three';
import type { RigBones } from './gltfAssetLoader';
import {
  createBotanicalLeafTexture,
  createNotebookTexture,
  createWalnutWoodTexture,
} from './officeTextures';
import type { EmployeeActivity, EmployeePosture, VirtualEmployee } from './types';

export interface CharacterRig {
  employee: VirtualEmployee;
  root: THREE.Group;
  deskGroup: THREE.Group;
  chairPivot: THREE.Group;
  personRoot: THREE.Group;
  /** Real loaded FBX / GLB model wrapper */
  modelRoot: THREE.Group | null;
  modelMixer: THREE.AnimationMixer | null;
  modelActions: Map<string, THREE.AnimationAction>;
  modelBones: RigBones | null;
  modelRestQuats: Partial<Record<keyof RigBones, THREE.Quaternion>>;
  modelStandingHipY: number;
  modelLowerLegHeight: number;
  modelDispose: (() => void) | null;
  activeClipName: 'idle' | 'walk' | 'none';
  /** Sleek minimal loading pulse indicator shown only while downloading FBX/GLB */
  loadingRing: THREE.Mesh;
  auraRing: THREE.Mesh;
  auraMat: THREE.MeshBasicMaterial;
  // Autonomous state machine
  activity: EmployeeActivity;
  nextSwitchAt: number;
  blinkAt: number;
  phase: number;
  walkTarget: THREE.Vector3 | null;
  homeLocalPos: THREE.Vector3;
  homeYaw: number;
  currentYaw: number;
  posture: EmployeePosture;
  standProgress: number;
  seatedDropY: number;
  walkOffset: THREE.Vector2;
  walkYaw: number;
}

/** Creates a smooth rounded architectural box via beveled ExtrudeGeometry (centered on origin). */
export function createRoundedBoxGeo(
  width: number,
  height: number,
  depth: number,
  radius = 0.018,
  bevelThickness = 0.01,
  curveSegments = 6
): THREE.BufferGeometry {
  const r = Math.min(radius, width * 0.45, depth * 0.45);
  const w = Math.max(0.004, width - bevelThickness * 2);
  const d = Math.max(0.004, depth - bevelThickness * 2);
  const hw = w / 2;
  const hd = d / 2;

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.004, height - bevelThickness * 2),
    bevelEnabled: true,
    bevelSegments: 3,
    steps: 1,
    bevelSize: bevelThickness,
    bevelThickness,
    curveSegments,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

/** Builds a curved botanical leaf blade (midrib arch + natural tip taper). */
function createCurvedLeafGeometry(length = 0.34, width = 0.16): THREE.BufferGeometry {
  const segL = 7;
  const segW = 4;
  const geo = new THREE.PlaneGeometry(width, length, segW, segL);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const v = Math.max(0, Math.min(1, (y + length / 2) / length));
    const taper = Math.sin(Math.pow(v, 0.72) * Math.PI);
    const nx = x * taper * 1.15;
    const archZ = -Math.sin(v * Math.PI * 0.88) * length * 0.24;
    const curlZ = Math.abs(nx / Math.max(width, 0.01)) * 0.028;
    pos.setXYZ(i, nx, v * length, archZ + curlZ);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Sculpted architectural ceramic planter + curved stems + veined botanical leaves */
export function createRealisticPlant(scale = 1): THREE.Group {
  const g = new THREE.Group();

  const potProfile = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(0.16, 0.0),
    new THREE.Vector2(0.2, 0.08),
    new THREE.Vector2(0.24, 0.28),
    new THREE.Vector2(0.235, 0.42),
    new THREE.Vector2(0.25, 0.445),
    new THREE.Vector2(0.21, 0.45),
    new THREE.Vector2(0.2, 0.39),
  ];
  const potMat = new THREE.MeshPhysicalMaterial({
    color: 0x1d2432,
    roughness: 0.42,
    metalness: 0.08,
    clearcoat: 0.35,
    clearcoatRoughness: 0.38,
  });
  const pot = new THREE.Mesh(new THREE.LatheGeometry(potProfile, 28), potMat);
  pot.castShadow = true;
  pot.receiveShadow = true;
  g.add(pot);

  const soilMat = new THREE.MeshStandardMaterial({ color: 0x261c15, roughness: 0.96 });
  const soil = new THREE.Mesh(new THREE.SphereGeometry(0.215, 18, 10), soilMat);
  soil.scale.y = 0.22;
  soil.position.y = 0.4;
  g.add(soil);

  const leafTex = createBotanicalLeafTexture(false);
  const leafBump = createBotanicalLeafTexture(true);
  const leafMat = new THREE.MeshPhysicalMaterial({
    map: leafTex,
    bumpMap: leafBump,
    bumpScale: 0.01,
    roughness: 0.42,
    metalness: 0.02,
    sheen: 0.25,
    sheenColor: new THREE.Color(0x6fb862),
    side: THREE.DoubleSide,
  });
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x3b4d2e, roughness: 0.86 });
  const leafGeo = createCurvedLeafGeometry(0.36, 0.19);

  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + (i % 2) * 0.25;
    const h = 0.56 + (i % 3) * 0.28 + Math.sin(i * 1.9) * 0.1;
    const spread = 0.16 + (i % 2) * 0.09;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(angle) * 0.04, 0.39, Math.sin(angle) * 0.04),
      new THREE.Vector3(Math.cos(angle) * spread * 0.6, 0.39 + h * 0.52, Math.sin(angle) * spread * 0.6),
      new THREE.Vector3(Math.cos(angle) * spread, 0.39 + h, Math.sin(angle) * spread),
    ]);
    const stem = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.012, 7, false), stemMat);
    stem.castShadow = true;
    g.add(stem);

    for (let j = 0; j < 2; j++) {
      const leaf = new THREE.Mesh(leafGeo, leafMat);
      const tPos = j === 0 ? 0.68 : 1.0;
      leaf.position.copy(curve.getPoint(tPos));
      leaf.rotation.set(0.55 + j * 0.28, -angle + (j === 0 ? 0.65 : -0.45), (j % 2 === 0 ? 1 : -1) * 0.18);
      leaf.scale.setScalar(0.75 + j * 0.32);
      g.add(leaf);
    }
  }

  g.scale.setScalar(scale);
  return g;
}

function createSmallDeskPlant(): THREE.Group {
  const g = new THREE.Group();
  const profile = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(0.04, 0),
    new THREE.Vector2(0.056, 0.055),
    new THREE.Vector2(0.05, 0.088),
    new THREE.Vector2(0.044, 0.088),
    new THREE.Vector2(0.042, 0.072),
  ];
  const potMat = new THREE.MeshPhysicalMaterial({ color: 0xe7e5e0, roughness: 0.45, clearcoat: 0.25 });
  g.add(new THREE.Mesh(new THREE.LatheGeometry(profile, 22), potMat));

  const leafGeo = createCurvedLeafGeometry(0.11, 0.05);
  const leafMat = new THREE.MeshPhysicalMaterial({ color: 0x2f7d42, roughness: 0.46, side: THREE.DoubleSide });
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const leaf = new THREE.Mesh(leafGeo, leafMat);
    leaf.position.set(Math.cos(a) * 0.015, 0.075, Math.sin(a) * 0.015);
    leaf.rotation.set(0.45 + (i % 2) * 0.22, -a, 0);
    g.add(leaf);
  }
  return g;
}

function createLatheMug(emblemTex: THREE.CanvasTexture): THREE.Group {
  const g = new THREE.Group();
  const profile = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(0.032, 0),
    new THREE.Vector2(0.037, 0.015),
    new THREE.Vector2(0.038, 0.09),
    new THREE.Vector2(0.034, 0.095),
    new THREE.Vector2(0.032, 0.088),
    new THREE.Vector2(0.03, 0.016),
    new THREE.Vector2(0.001, 0.016),
  ];
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x111726,
    roughness: 0.22,
    metalness: 0.15,
    clearcoat: 0.72,
    clearcoatRoughness: 0.16,
  });
  g.add(new THREE.Mesh(new THREE.LatheGeometry(profile, 24), mat));

  const handleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.035, 0.074, 0),
    new THREE.Vector3(0.056, 0.068, 0),
    new THREE.Vector3(0.058, 0.04, 0),
    new THREE.Vector3(0.035, 0.028, 0),
  ]);
  g.add(new THREE.Mesh(new THREE.TubeGeometry(handleCurve, 12, 0.005, 8, false), mat));

  const coffee = new THREE.Mesh(
    new THREE.CircleGeometry(0.031, 18),
    new THREE.MeshPhysicalMaterial({ color: 0x2c1910, roughness: 0.1, clearcoat: 0.9 })
  );
  coffee.rotation.x = -Math.PI / 2;
  coffee.position.y = 0.076;
  g.add(coffee);

  const logo = new THREE.Mesh(
    new THREE.PlaneGeometry(0.032, 0.032),
    new THREE.MeshBasicMaterial({ map: emblemTex, transparent: true })
  );
  logo.position.set(0, 0.048, 0.0385);
  g.add(logo);
  return g;
}

function createLatheBottle(emblemTex: THREE.CanvasTexture): THREE.Group {
  const g = new THREE.Group();
  const profile = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(0.034, 0),
    new THREE.Vector2(0.037, 0.012),
    new THREE.Vector2(0.037, 0.175),
    new THREE.Vector2(0.024, 0.215),
    new THREE.Vector2(0.02, 0.235),
    new THREE.Vector2(0.021, 0.262),
    new THREE.Vector2(0.001, 0.265),
  ];
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x101725,
    roughness: 0.26,
    metalness: 0.65,
    clearcoat: 0.35,
  });
  g.add(new THREE.Mesh(new THREE.LatheGeometry(profile, 24), mat));

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.0205, 0.003, 8, 20),
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.2, metalness: 0.92 })
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.238;
  g.add(ring);

  const logo = new THREE.Mesh(
    new THREE.PlaneGeometry(0.036, 0.036),
    new THREE.MeshBasicMaterial({ map: emblemTex, transparent: true })
  );
  logo.position.set(0, 0.11, 0.0378);
  g.add(logo);
  return g;
}

function createSculptedHeadset(): THREE.Group {
  const g = new THREE.Group();
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.28, metalness: 0.8 });
  const padMat = new THREE.MeshPhysicalMaterial({ color: 0x14161c, roughness: 0.52, sheen: 0.2 });

  const bandCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.075, 0.035, 0),
    new THREE.Vector3(-0.055, 0.072, -0.04),
    new THREE.Vector3(0, 0.088, -0.065),
    new THREE.Vector3(0.055, 0.072, -0.04),
    new THREE.Vector3(0.075, 0.035, 0),
  ]);
  g.add(new THREE.Mesh(new THREE.TubeGeometry(bandCurve, 18, 0.011, 10, false), metalMat));

  for (const side of [-1, 1]) {
    const cup = new THREE.Mesh(createRoundedBoxGeo(0.03, 0.076, 0.064, 0.014, 0.008), padMat);
    cup.position.set(side * 0.078, 0.03, 0.01);
    g.add(cup);
  }
  return g;
}

function createInstancedKeyboard(): THREE.Group {
  const g = new THREE.Group();
  const chassis = new THREE.Mesh(
    createRoundedBoxGeo(0.42, 0.018, 0.142, 0.01, 0.004),
    new THREE.MeshStandardMaterial({ color: 0x202736, roughness: 0.36, metalness: 0.65 })
  );
  chassis.position.y = 0.009;
  g.add(chassis);

  const keyGeo = new THREE.BoxGeometry(0.022, 0.01, 0.021);
  const keyMat = new THREE.MeshStandardMaterial({ color: 0x111622, roughness: 0.52, metalness: 0.15 });
  const rows = 4;
  const cols = 14;
  const inst = new THREE.InstancedMesh(keyGeo, keyMat, rows * cols);
  const dummy = new THREE.Object3D();
  let idx = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      dummy.position.set(-0.175 + c * 0.0265, 0.021, -0.042 + r * 0.0265);
      dummy.updateMatrix();
      inst.setMatrixAt(idx++, dummy.matrix);
    }
  }
  inst.instanceMatrix.needsUpdate = true;
  g.add(inst);
  return g;
}

function createErgonomicChair(): THREE.Group {
  const chairPivot = new THREE.Group();

  const meshMat = new THREE.MeshPhysicalMaterial({
    color: 0x1a1f2b,
    roughness: 0.72,
    metalness: 0.08,
    sheen: 0.35,
    sheenColor: new THREE.Color(0x475569),
  });
  const alumMat = new THREE.MeshStandardMaterial({ color: 0xb8c2d0, roughness: 0.22, metalness: 0.9 });
  const darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x131720, roughness: 0.38, metalness: 0.45 });
  const ledCyanMat = new THREE.MeshBasicMaterial({ color: 0x60a5fa });

  const colProfile = [
    new THREE.Vector2(0.001, 0.08),
    new THREE.Vector2(0.044, 0.08),
    new THREE.Vector2(0.032, 0.25),
    new THREE.Vector2(0.028, 0.41),
    new THREE.Vector2(0.075, 0.43),
  ];
  chairPivot.add(new THREE.Mesh(new THREE.LatheGeometry(colProfile, 18), alumMat));

  const wheelGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.046, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelInst = new THREE.InstancedMesh(wheelGeo, darkTrimMat, 5);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spokeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.11, 0),
      new THREE.Vector3(Math.sin(a) * 0.18, 0.085, Math.cos(a) * 0.18),
      new THREE.Vector3(Math.sin(a) * 0.31, 0.048, Math.cos(a) * 0.31),
    ]);
    chairPivot.add(new THREE.Mesh(new THREE.TubeGeometry(spokeCurve, 10, 0.017, 8, false), alumMat));

    dummy.position.set(Math.sin(a) * 0.31, 0.028, Math.cos(a) * 0.31);
    dummy.rotation.set(0, a, 0);
    dummy.updateMatrix();
    wheelInst.setMatrixAt(i, dummy.matrix);
  }
  wheelInst.instanceMatrix.needsUpdate = true;
  chairPivot.add(wheelInst);

  const seat = new THREE.Mesh(createRoundedBoxGeo(0.51, 0.075, 0.48, 0.07, 0.022, 8), meshMat);
  seat.position.set(0, 0.445, 0);
  seat.castShadow = true;
  seat.receiveShadow = true;
  chairPivot.add(seat);

  const backGeo = new THREE.PlaneGeometry(0.45, 0.62, 12, 16);
  const bp = backGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i);
    const y = bp.getY(i);
    const yn = y / 0.31;
    const taper = 1 - Math.max(0, yn) * 0.18;
    const lumbar = -Math.cos(yn * Math.PI * 0.85) * 0.036;
    const wrap = x * x * 0.32;
    bp.setXYZ(i, x * taper, y, lumbar - wrap);
  }
  backGeo.computeVertexNormals();
  const backrest = new THREE.Mesh(backGeo, meshMat);
  backrest.position.set(0, 0.83, 0.245);
  backrest.rotation.x = -0.09;
  backrest.castShadow = true;
  chairPivot.add(backrest);

  const frameCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.21, 0.52, 0.21),
    new THREE.Vector3(-0.23, 0.78, 0.255),
    new THREE.Vector3(-0.18, 1.13, 0.275),
    new THREE.Vector3(0, 1.16, 0.285),
    new THREE.Vector3(0.18, 1.13, 0.275),
    new THREE.Vector3(0.23, 0.78, 0.255),
    new THREE.Vector3(0.21, 0.52, 0.21),
  ]);
  chairPivot.add(new THREE.Mesh(new THREE.TubeGeometry(frameCurve, 28, 0.016, 10, false), darkTrimMat));

  const ledCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.222, 0.58, 0.245),
    new THREE.Vector3(-0.238, 0.82, 0.268),
    new THREE.Vector3(-0.18, 1.135, 0.292),
    new THREE.Vector3(0, 1.165, 0.302),
    new THREE.Vector3(0.18, 1.135, 0.292),
    new THREE.Vector3(0.238, 0.82, 0.268),
    new THREE.Vector3(0.222, 0.58, 0.245),
  ]);
  chairPivot.add(new THREE.Mesh(new THREE.TubeGeometry(ledCurve, 28, 0.0055, 6, false), ledCyanMat));

  for (const sx of [-0.27, 0.27]) {
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.82, 0.43, 0.04),
      new THREE.Vector3(sx, 0.48, 0.04),
      new THREE.Vector3(sx, 0.65, 0.02),
    ]);
    chairPivot.add(new THREE.Mesh(new THREE.TubeGeometry(armCurve, 12, 0.015, 8, false), alumMat));
    const pad = new THREE.Mesh(createRoundedBoxGeo(0.072, 0.026, 0.24, 0.02, 0.008), darkTrimMat);
    pad.position.set(sx, 0.66, -0.02);
    chairPivot.add(pad);
  }

  return chairPivot;
}

export function createWalnutSlatWallInstanced(
  woodTex: THREE.CanvasTexture,
  woodBump: THREE.CanvasTexture
): THREE.Group {
  const g = new THREE.Group();
  const backing = new THREE.Mesh(
    new THREE.BoxGeometry(3.5, 4.25, 0.14),
    new THREE.MeshStandardMaterial({ color: 0x151110, roughness: 0.96 })
  );
  backing.position.set(-3.65, 2.125, -4.68);
  g.add(backing);

  const slatCount = 34;
  const slatGeo = new THREE.BoxGeometry(0.056, 4.22, 0.085);
  const slatMat = new THREE.MeshPhysicalMaterial({
    map: woodTex,
    bumpMap: woodBump,
    bumpScale: 0.014,
    roughness: 0.56,
    metalness: 0.04,
    clearcoat: 0.12,
    clearcoatRoughness: 0.55,
  });
  const inst = new THREE.InstancedMesh(slatGeo, slatMat, slatCount);
  inst.receiveShadow = true;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < slatCount; i++) {
    dummy.position.set(-5.3 + i * 0.102, 2.11, -4.57);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
  g.add(inst);
  return g;
}

export function createCurvedLoungeSofa(
  woodTex: THREE.CanvasTexture,
  woodBump: THREE.CanvasTexture
): THREE.Group {
  const sofaGroup = new THREE.Group();
  sofaGroup.position.set(0.95, 0, -3.55);

  const fabricMat = new THREE.MeshPhysicalMaterial({
    color: 0x4b5162,
    roughness: 0.88,
    metalness: 0.02,
    sheen: 0.65,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color(0x8892a8),
  });
  const walnutMat = new THREE.MeshPhysicalMaterial({
    map: woodTex,
    bumpMap: woodBump,
    bumpScale: 0.01,
    roughness: 0.42,
    clearcoat: 0.25,
  });

  const plinth = new THREE.Mesh(createRoundedBoxGeo(2.74, 0.09, 0.9, 0.06, 0.015), walnutMat);
  plinth.position.y = 0.14;
  plinth.castShadow = true;
  sofaGroup.add(plinth);

  for (const lx of [-1.18, 1.18]) {
    for (const lz of [-0.32, 0.32]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.014, 0.14, 10), walnutMat);
      leg.position.set(lx, 0.07, lz);
      sofaGroup.add(leg);
    }
  }

  for (let i = 0; i < 3; i++) {
    const c = new THREE.Mesh(createRoundedBoxGeo(0.78, 0.2, 0.78, 0.065, 0.04, 8), fabricMat);
    c.position.set(-0.8 + i * 0.8, 0.29, 0.04);
    c.castShadow = true;
    c.receiveShadow = true;
    sofaGroup.add(c);
  }

  const back = new THREE.Mesh(createRoundedBoxGeo(2.72, 0.56, 0.22, 0.08, 0.045, 8), fabricMat);
  back.position.set(0, 0.58, -0.35);
  back.rotation.x = -0.06;
  back.castShadow = true;
  sofaGroup.add(back);

  for (const sx of [-1.29, 1.29]) {
    const arm = new THREE.Mesh(createRoundedBoxGeo(0.2, 0.44, 0.9, 0.075, 0.04, 8), fabricMat);
    arm.position.set(sx, 0.42, 0);
    arm.castShadow = true;
    sofaGroup.add(arm);
  }

  const pillowColors = [0x94a3b8, 0x3b4860, 0x64748b, 0x4c5870];
  for (let i = 0; i < 4; i++) {
    const pillow = new THREE.Mesh(
      createRoundedBoxGeo(0.35, 0.3, 0.11, 0.08, 0.035, 8),
      new THREE.MeshPhysicalMaterial({
        color: pillowColors[i],
        roughness: 0.9,
        sheen: 0.7,
        sheenColor: new THREE.Color(0xcbd5e1),
      })
    );
    pillow.position.set(-0.92 + i * 0.62, 0.54, -0.15);
    pillow.rotation.set(-0.22, (i % 2 === 0 ? 1 : -1) * 0.18, (i % 2 === 0 ? 1 : -1) * 0.08);
    sofaGroup.add(pillow);
  }

  const tableTop = new THREE.Mesh(
    createRoundedBoxGeo(1.32, 0.032, 0.68, 0.31, 0.01, 14),
    new THREE.MeshPhysicalMaterial({
      color: 0x161d2b,
      roughness: 0.06,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.78,
    })
  );
  tableTop.position.set(0, 0.36, 0.98);
  tableTop.castShadow = true;
  sofaGroup.add(tableTop);

  for (const lx of [-0.42, 0.42]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.018, 0.35, 12), walnutMat);
    leg.position.set(lx, 0.175, 0.98);
    sofaGroup.add(leg);
  }
  const cross = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.84, 10), walnutMat);
  cross.rotation.z = Math.PI / 2;
  cross.position.set(0, 0.16, 0.98);
  sofaGroup.add(cross);

  const mag = new THREE.Mesh(
    createRoundedBoxGeo(0.24, 0.016, 0.32, 0.008, 0.003),
    new THREE.MeshStandardMaterial({ color: 0xdbe4f0, roughness: 0.38 })
  );
  mag.position.set(-0.22, 0.385, 0.98);
  mag.rotation.y = 0.22;
  sofaGroup.add(mag);

  return sofaGroup;
}

export function buildSharedOfficeMaps(maxAnisotropy: number) {
  return {
    walnutTex: createWalnutWoodTexture(maxAnisotropy, false),
    walnutBump: createWalnutWoodTexture(maxAnisotropy, true),
    notebookTex: createNotebookTexture(),
  };
}

/**
 * Builds a high-detail workstation + clean mount rig ready to host the REAL FBX / GLB agent models.
 * Zero low-poly/doll procedural characters are rendered!
 */
export function buildWorkstationRig(
  employee: VirtualEmployee,
  index: number,
  screenTex: THREE.CanvasTexture,
  emblemTex: THREE.CanvasTexture,
  shared: ReturnType<typeof buildSharedOfficeMaps>
): CharacterRig {
  const root = new THREE.Group();
  root.position.set(employee.seatPos[0], employee.seatPos[1], employee.seatPos[2]);
  root.rotation.y = employee.deskYaw;
  root.userData.employeeId = employee.id;

  const deskGroup = new THREE.Group();
  root.add(deskGroup);

  const deskTopMat = new THREE.MeshPhysicalMaterial({
    map: shared.walnutTex,
    bumpMap: shared.walnutBump,
    bumpScale: 0.008,
    color: 0xd2cbc2,
    roughness: 0.34,
    metalness: 0.04,
    clearcoat: 0.28,
    clearcoatRoughness: 0.34,
  });
  const deskBodyMat = new THREE.MeshStandardMaterial({ color: 0x181e2c, roughness: 0.38, metalness: 0.65 });
  const alumTrimMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.24, metalness: 0.88 });
  const ledBlueMat = new THREE.MeshBasicMaterial({ color: 0x3b82f6 });
  const ledCyanMat = new THREE.MeshBasicMaterial({ color: 0x60a5fa });
  const monitorFrameMat = new THREE.MeshStandardMaterial({ color: 0x0d121c, roughness: 0.28, metalness: 0.78 });
  const screenMat = new THREE.MeshPhysicalMaterial({
    map: screenTex,
    emissive: 0xffffff,
    emissiveMap: screenTex,
    emissiveIntensity: 0.78,
    roughness: 0.12,
    metalness: 0.08,
    clearcoat: 0.6,
    clearcoatRoughness: 0.12,
  });

  // Slightly elevated executive standing-friendly desk height for natural proportion with 1.75m models
  const deskHeight = employee.id === 'javlon' ? 0.76 : 0.76;
  const top = new THREE.Mesh(createRoundedBoxGeo(1.82, 0.052, 0.9, 0.045, 0.014, 8), deskTopMat);
  top.position.set(0, deskHeight - 0.018, -0.58);
  top.castShadow = true;
  top.receiveShadow = true;
  deskGroup.add(top);

  for (const sx of [-0.82, 0.82]) {
    const leg = new THREE.Mesh(createRoundedBoxGeo(0.068, 0.72, 0.78, 0.025, 0.012), deskBodyMat);
    leg.position.set(sx, 0.36, -0.58);
    leg.castShadow = true;
    leg.receiveShadow = true;
    deskGroup.add(leg);

    const footPad = new THREE.Mesh(createRoundedBoxGeo(0.09, 0.02, 0.8, 0.02, 0.005), alumTrimMat);
    footPad.position.set(sx, 0.01, -0.58);
    deskGroup.add(footPad);

    const ledFront = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.6, 8), ledBlueMat);
    ledFront.position.set(sx, 0.37, -0.184);
    deskGroup.add(ledFront);

    const ledEdge = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.74, 8), ledCyanMat);
    ledEdge.rotation.x = Math.PI / 2;
    ledEdge.position.set(sx, 0.71, -0.58);
    deskGroup.add(ledEdge);
  }

  const modesty = new THREE.Mesh(createRoundedBoxGeo(1.56, 0.42, 0.036, 0.016, 0.008), deskBodyMat);
  modesty.position.set(0, 0.5, -0.92);
  deskGroup.add(modesty);

  const underLed = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1.56, 8), ledBlueMat);
  underLed.rotation.z = Math.PI / 2;
  underLed.position.set(0, 0.708, -0.15);
  deskGroup.add(underLed);

  const makeMonitor = (mx: number, mz: number, yaw: number) => {
    const mg = new THREE.Group();
    mg.position.set(mx, deskHeight + 0.008, mz);
    mg.rotation.y = yaw;

    const base = new THREE.Mesh(createRoundedBoxGeo(0.2, 0.012, 0.145, 0.02, 0.003), alumTrimMat);
    base.position.y = 0.006;
    mg.add(base);

    const standCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.01, -0.04),
      new THREE.Vector3(0, 0.16, -0.055),
      new THREE.Vector3(0, 0.31, -0.015),
    ]);
    mg.add(new THREE.Mesh(new THREE.TubeGeometry(standCurve, 10, 0.014, 8, false), alumTrimMat));

    const frame = new THREE.Mesh(createRoundedBoxGeo(0.69, 0.41, 0.02, 0.018, 0.006), monitorFrameMat);
    frame.position.set(0, 0.34, 0.01);
    frame.castShadow = true;
    mg.add(frame);

    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.655, 0.372), screenMat);
    screen.position.set(0, 0.34, 0.0215);
    mg.add(screen);

    return mg;
  };
  deskGroup.add(makeMonitor(-0.35, -0.78, 0.19));
  deskGroup.add(makeMonitor(0.36, -0.76, -0.22));

  const pad = new THREE.Mesh(
    createRoundedBoxGeo(0.72, 0.005, 0.3, 0.028, 0.002),
    new THREE.MeshStandardMaterial({ color: 0x0e121c, roughness: 0.92 })
  );
  pad.position.set(0.0, deskHeight + 0.01, -0.4);
  deskGroup.add(pad);

  const kb = createInstancedKeyboard();
  kb.position.set(-0.04, deskHeight + 0.013, -0.42);
  deskGroup.add(kb);

  const mouseBody = new THREE.Mesh(
    new THREE.SphereGeometry(0.036, 16, 12),
    new THREE.MeshPhysicalMaterial({ color: 0x1a2030, roughness: 0.25, metalness: 0.35, clearcoat: 0.5 })
  );
  mouseBody.scale.set(0.78, 0.48, 1.32);
  mouseBody.position.set(0.25, deskHeight + 0.018, -0.41);
  deskGroup.add(mouseBody);

  const notebook = new THREE.Mesh(
    createRoundedBoxGeo(0.28, 0.012, 0.2, 0.006, 0.003),
    new THREE.MeshStandardMaterial({ map: shared.notebookTex, roughness: 0.88 })
  );
  notebook.position.set(-0.47, deskHeight + 0.014, -0.34);
  notebook.rotation.y = 0.12 + index * 0.08;
  deskGroup.add(notebook);

  const pen = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0042, 0.0032, 0.145, 10),
    new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.26, metalness: 0.75 })
  );
  pen.rotation.z = Math.PI / 2;
  pen.rotation.y = -0.35;
  pen.position.set(-0.34, deskHeight + 0.023, -0.29);
  deskGroup.add(pen);

  if (index === 0 || index === 1) {
    const folder = new THREE.Mesh(
      createRoundedBoxGeo(0.24, 0.018, 0.31, 0.01, 0.004),
      new THREE.MeshStandardMaterial({ color: index === 0 ? 0x1e293b : 0x334155, roughness: 0.65 })
    );
    folder.position.set(0.58, deskHeight + 0.017, -0.58);
    folder.rotation.y = -0.18;
    deskGroup.add(folder);
  }

  const deskPlant = createSmallDeskPlant();
  deskPlant.position.set(-0.69, deskHeight + 0.008, -0.45);
  deskGroup.add(deskPlant);

  const deskMug = createLatheMug(emblemTex);
  deskMug.position.set(0.56, deskHeight + 0.008, -0.34);
  deskGroup.add(deskMug);

  if (index === 0 || index === 2) {
    const bottle = createLatheBottle(emblemTex);
    bottle.position.set(0.7, deskHeight + 0.008, -0.58);
    deskGroup.add(bottle);
  }
  if (index === 2) {
    const headset = createSculptedHeadset();
    headset.position.set(0.49, deskHeight + 0.008, -0.42);
    headset.rotation.y = 0.6;
    deskGroup.add(headset);
  }

  // Position ergonomic chair directly in front of the desk keyboard & monitors (facing -Z)
  const chairPivot = createErgonomicChair();
  chairPivot.position.set(0, 0, 0.08);
  chairPivot.rotation.y = 0;
  chairPivot.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.userData.employeeId = employee.id;
    }
  });
  root.add(chairPivot);

  // Mount employee directly INSIDE chairPivot so chair + seated body swivel together naturally!
  // Models face +Z natively -> rotate Math.PI so every employee faces their -Z monitors directly.
  const homeLocalPos = new THREE.Vector3(0, 0, 0.08);
  const homeYaw = 0; // chairPivot yaw (0 = facing desk/monitors at -Z)

  const personRoot = new THREE.Group();
  personRoot.position.set(0, 0, 0.05);
  personRoot.rotation.y = Math.PI;
  personRoot.userData.employeeId = employee.id;
  chairPivot.add(personRoot);

  // Subtle floor selection glow ring directly under the chair
  const auraMat = new THREE.MeshBasicMaterial({
    color: 0x3b82f6,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const auraRing = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.56, 48), auraMat);
  auraRing.rotation.x = -Math.PI / 2;
  auraRing.position.set(0, 0.016, 0.08);
  root.add(auraRing);

  // Sleek translucent floor pulse while real FBX/GLB finishes loading
  const loadingRing = new THREE.Mesh(
    new THREE.RingGeometry(0.26, 0.32, 36),
    new THREE.MeshBasicMaterial({
      color: 0x60a5fa,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  loadingRing.rotation.x = -Math.PI / 2;
  loadingRing.position.set(0, 0.025, 0);
  personRoot.add(loadingRing);

  const initialActivity: EmployeeActivity =
    employee.defaultActivity === 'typing'
      ? 'typing'
      : employee.defaultActivity === 'talking'
        ? 'talking_colleague'
        : 'reading';

  return {
    employee,
    root,
    deskGroup,
    chairPivot,
    personRoot,
    modelRoot: null,
    modelMixer: null,
    modelActions: new Map(),
    modelBones: null,
    modelRestQuats: {},
    modelStandingHipY: 0.94,
    modelLowerLegHeight: 0.49,
    modelDispose: null,
    activeClipName: 'none',
    loadingRing,
    auraRing,
    auraMat,
    activity: initialActivity,
    nextSwitchAt: 6 + index * 2.5,
    blinkAt: 1.5 + index * 0.9,
    phase: index * 1.7,
    walkTarget: null,
    homeLocalPos,
    homeYaw,
    currentYaw: homeYaw,
    posture: 'seated',
    standProgress: 0,
    seatedDropY: -0.4,
    walkOffset: new THREE.Vector2(0, 0),
    walkYaw: 0,
  };
}
