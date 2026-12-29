import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  applyWorldAxisBoneDelta,
  areAllAgentModelsWarm,
  createSunsetOfficeEnvironment,
  findAnimationAction,
  isAgentModelCached,
  isAgentModelPersisted,
  loadAgentModel,
  normalizeAgentModelUrl,
  restoreRigRestQuats,
} from './gltfAssetLoader';
import {
  buildSharedOfficeMaps,
  buildWorkstationRig,
  createCurvedLoungeSofa,
  createRealisticPlant,
  createWalnutSlatWallInstanced,
  type CharacterRig,
} from './officeGeometry';
import {
  createAgentEmblemTexture,
  createAgentWallLogoTexture,
  createBookshelfTexture,
  createDarkMarbleTexture,
  createFloorBumpMap,
  createFloorRoughnessMap,
  createMarbleRoughnessMap,
  createMonitorScreenTexture,
  createOfficeFloorTexture,
  createTwilightSkylineTexture,
} from './officeTextures';
import type { EmployeeActivity, EmployeePosture, VirtualEmployee } from './types';

export interface VirtualOffice3DProps {
  employees: VirtualEmployee[];
  activeEmployeeId: string | null;
  employeePostures?: Record<string, EmployeePosture>;
  isListening: boolean;
  isSpeaking: boolean;
  speakingLevel: number;
  officeActive: boolean;
  fpsTarget: 30 | 60;
  lowQuality?: boolean;
  resetCameraSignal: number;
  colleaguePair: { fromId: string; toId: string; at: number } | null;
  onSelectEmployee: (employeeId: string) => void;
  onActivityChange?: (employeeId: string, activity: EmployeeActivity) => void;
  onPostureChange?: (employeeId: string, posture: EmployeePosture) => void;
  paused?: boolean;
}

type CameraMode = 'fps' | 'orbit';

let cachedSoftwareGlProbe: boolean | null = null;
function probeSoftwareGl(): boolean {
  if (cachedSoftwareGlProbe !== null) return cachedSoftwareGlProbe;
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) {
      cachedSoftwareGlProbe = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '').toLowerCase();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedSoftwareGlProbe = /swiftshader|llvmpipe|softpipe|software|mesa offscreen|subzero|basic render/.test(gpu);
    return cachedSoftwareGlProbe;
  } catch {
    cachedSoftwareGlProbe = false;
    return false;
  }
}

function isLowPowerViewport(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const cores = navigator.hardwareConcurrency || 4;
    const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    return window.innerWidth < 900 || cores <= 4 || (typeof mem === 'number' && mem <= 4);
  } catch {
    return false;
  }
}

// Once initial model download finishes during a session, never show the loading pill again.
let sessionModelsLoadedOnce = false;

function resolveDefaultModelUrl(emp: VirtualEmployee): string {
  if (emp.glbUrl && emp.glbUrl.trim().length > 0) return normalizeAgentModelUrl(emp.glbUrl);
  if (emp.id === 'javlon') return '/agents/agent-javlon.fbx';
  if (emp.id === 'madina') return '/agents/agent-madina.glb';
  if (emp.id === 'sardor') return '/agents/agent-sardor.glb';
  if (emp.id === 'aziz') return '/agents/agent-aziz.glb';
  // Never show low-poly/doll placeholders for extra agents (5–10)
  return emp.gender === 'female' ? '/agents/agent-madina.glb' : '/agents/agent-aziz.glb';
}

function switchRigClip(rig: CharacterRig, target: 'idle' | 'walk'): void {
  if (rig.activeClipName === target || rig.modelActions.size === 0) return;
  const idleAction = findAnimationAction(rig.modelActions, ['idle', 'stand', 'breath']);
  const sitAction = findAnimationAction(rig.modelActions, ['sit', 'typing', 'type']);
  const walkAction = findAnimationAction(rig.modelActions, ['walk', 'run']);
  const next = target === 'walk' ? walkAction ?? idleAction : sitAction ?? idleAction;

  if (next) {
    rig.modelActions.forEach((act) => {
      if (act !== next) act.fadeOut(0.28);
    });
    const speed = target === 'walk' ? 1.05 : sitAction ? 0.95 : 0.48;
    next.reset().setEffectiveTimeScale(speed).setEffectiveWeight(1).fadeIn(0.28).play();
    rig.activeClipName = target;
  }
}

const VirtualOffice3DInner: React.FC<VirtualOffice3DProps> = ({
  employees,
  activeEmployeeId,
  employeePostures,
  isListening,
  isSpeaking,
  speakingLevel,
  officeActive,
  fpsTarget,
  lowQuality = false,
  resetCameraSignal,
  colleaguePair,
  onSelectEmployee,
  onActivityChange,
  onPostureChange,
  paused = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraMode>('fps');
  const [loadProgress, setLoadProgress] = useState(() => {
    const entries = employees.map((e) => ({
      url: resolveDefaultModelUrl(e),
      targetHeight: e.modelHeight ?? (e.gender === 'female' ? 1.71 : 1.75),
    }));
    const warm = sessionModelsLoadedOnce || areAllAgentModelsWarm(entries);
    if (warm) sessionModelsLoadedOnce = true;
    const cachedCount = entries.filter((e) => isAgentModelCached(e.url, e.targetHeight)).length;
    return {
      loaded: warm ? employees.length : cachedCount,
      total: employees.length,
      showIndicator: !warm && cachedCount < employees.length,
    };
  });
  const pausedRef = useRef(paused);
  const loopControlRef = useRef<{ syncPause: () => void } | null>(null);

  const propsRef = useRef({
    activeEmployeeId,
    employeePostures,
    isListening,
    isSpeaking,
    speakingLevel,
    officeActive,
    fpsTarget,
    lowQuality,
    colleaguePair,
    cameraMode,
    onSelectEmployee,
    onActivityChange,
    onPostureChange,
  });
  propsRef.current = {
    activeEmployeeId,
    employeePostures,
    isListening,
    isSpeaking,
    speakingLevel,
    officeActive,
    fpsTarget,
    lowQuality,
    colleaguePair,
    cameraMode,
    onSelectEmployee,
    onActivityChange,
    onPostureChange,
  };

  pausedRef.current = paused;
  useEffect(() => {
    pausedRef.current = paused;
    loopControlRef.current?.syncPause();
  }, [paused]);

  const EYE_HEIGHT = 1.56;
  const DEFAULT_POS = useRef(new THREE.Vector3(0.35, EYE_HEIGHT, 5.15));
  const DEFAULT_LOOK = useRef(new THREE.Vector3(0.0, 1.32, -1.4));

  const computeLookAngles = (from: THREE.Vector3, to: THREE.Vector3) => {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const horiz = Math.max(0.001, Math.hypot(dx, dz));
    const yaw = Math.atan2(-dx, -dz);
    const pitch = THREE.MathUtils.clamp(Math.atan2(dy, horiz), -0.78, 0.68);
    return { yaw, pitch };
  };

  const initialAngles = computeLookAngles(DEFAULT_POS.current, DEFAULT_LOOK.current);

  const cameraGoalRef = useRef<{
    movePos: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
    yaw: number;
    pitch: number;
    active: boolean;
  }>({
    movePos: false,
    pos: DEFAULT_POS.current.clone(),
    target: DEFAULT_LOOK.current.clone(),
    yaw: initialAngles.yaw,
    pitch: initialAngles.pitch,
    active: false,
  });

  const fpsStateRef = useRef({
    yaw: initialAngles.yaw,
    pitch: initialAngles.pitch,
    walkDist: 0,
    dragging: false,
  });

  const rigsMapRef = useRef<Map<string, CharacterRig>>(new Map());
  const cameraPosRef = useRef(DEFAULT_POS.current.clone());
  const orbitRef = useRef<OrbitControls | null>(null);

  useEffect(() => {
    const orbit = orbitRef.current;
    if (!orbit) return;
    orbit.enabled = cameraMode === 'orbit';
    if (cameraMode === 'orbit') {
      const forward = new THREE.Vector3(
        -Math.sin(fpsStateRef.current.yaw) * Math.cos(fpsStateRef.current.pitch),
        Math.sin(fpsStateRef.current.pitch),
        -Math.cos(fpsStateRef.current.yaw) * Math.cos(fpsStateRef.current.pitch)
      );
      orbit.target.copy(cameraPosRef.current).addScaledVector(forward, 3.8);
      orbit.update();
    }
  }, [cameraMode]);

  useEffect(() => {
    if (!activeEmployeeId) return;
    const rig = rigsMapRef.current.get(activeEmployeeId);
    if (!rig) return;
    const worldCenter = new THREE.Vector3();
    rig.personRoot.getWorldPosition(worldCenter);
    worldCenter.y = 1.38;
    if (propsRef.current.cameraMode === 'orbit') {
      cameraGoalRef.current.movePos = true;
      cameraGoalRef.current.pos.set(worldCenter.x + (worldCenter.x > 0 ? -0.55 : 0.55), 1.65, worldCenter.z + 2.65);
      cameraGoalRef.current.target.copy(worldCenter);
      cameraGoalRef.current.active = true;
    } else {
      const { yaw, pitch } = computeLookAngles(cameraPosRef.current, worldCenter);
      cameraGoalRef.current.movePos = false;
      cameraGoalRef.current.yaw = yaw;
      cameraGoalRef.current.pitch = pitch;
      cameraGoalRef.current.active = true;
    }
  }, [activeEmployeeId]);

  useEffect(() => {
    if (resetCameraSignal > 0) {
      const { yaw, pitch } = computeLookAngles(DEFAULT_POS.current, DEFAULT_LOOK.current);
      cameraGoalRef.current.movePos = true;
      cameraGoalRef.current.pos.copy(DEFAULT_POS.current);
      cameraGoalRef.current.target.copy(DEFAULT_LOOK.current);
      cameraGoalRef.current.yaw = yaw;
      cameraGoalRef.current.pitch = pitch;
      cameraGoalRef.current.active = true;
    }
  }, [resetCameraSignal]);

  const employeeSignature = employees
    .map(
      (e) =>
        `${e.id}:${e.screenTheme}:${e.seatPos.join(',')}:${e.deskYaw}:${e.glbUrl ?? ''}:${e.modelHeight ?? 1.75}`
    )
    .join('|');

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isSoftware = probeSoftwareGl();
    const isLowPower = isLowPowerViewport();
    const perfLow = lowQuality || isSoftware || isLowPower;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !perfLow,
        alpha: false,
        powerPreference: perfLow ? 'low-power' : 'default',
      });
    } catch {
      setWebglError(true);
      return;
    }

    renderer.setPixelRatio(perfLow ? 1 : Math.min(window.devicePixelRatio || 1, 1.25));
    renderer.setSize(container.clientWidth || 1280, container.clientHeight || 720);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.shadowMap.enabled = !perfLow;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    container.innerHTML = '';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    let contextLost = false;
    let isDisposedLocal = false;
    let stopLoopFn: () => void = () => {};
    let syncLoopFn: () => void = () => {};

    const onContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
      stopLoopFn();
      setWebglError(true);
    };
    const onContextRestored = () => {
      if (isDisposedLocal) return;
      contextLost = false;
      setWebglError(false);
      syncLoopFn();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored, false);

    const maxAnisotropy = perfLow ? 1 : Math.min(renderer.capabilities.getMaxAnisotropy(), 2);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0c1326);
    scene.fog = new THREE.FogExp2(0x111a31, 0.022);

    // Lightweight HDRI/PMREM environment map (skipped in lowQuality for fast boot & low GPU)
    const sunsetEnv = perfLow ? null : createSunsetOfficeEnvironment(renderer);
    if (sunsetEnv) {
      scene.environment = sunsetEnv.texture;
    }

    const camera = new THREE.PerspectiveCamera(
      54,
      (container.clientWidth || 1280) / (container.clientHeight || 720),
      0.1,
      85
    );
    camera.rotation.order = 'YXZ';
    camera.position.copy(DEFAULT_POS.current);
    cameraPosRef.current.copy(camera.position);
    camera.rotation.set(fpsStateRef.current.pitch, fpsStateRef.current.yaw, 0, 'YXZ');

    const orbit = new OrbitControls(camera, renderer.domElement);
    orbit.target.copy(DEFAULT_LOOK.current);
    orbit.enableDamping = !isSoftware;
    orbit.dampingFactor = 0.06;
    orbit.minDistance = 1.8;
    orbit.maxDistance = 9.8;
    orbit.minPolarAngle = 0.52;
    orbit.maxPolarAngle = Math.PI / 2 - 0.04;
    orbit.minAzimuthAngle = -Math.PI / 1.9;
    orbit.maxAzimuthAngle = Math.PI / 1.9;
    orbit.enabled = propsRef.current.cameraMode === 'orbit';
    orbit.addEventListener('start', () => {
      cameraGoalRef.current.active = false;
    });
    orbitRef.current = orbit;

    // --- Architectural Sunset + Twilight Lighting ---
    const hemi = new THREE.HemisphereLight(0xc2d2ff, 0x3b3446, 0.78);
    scene.add(hemi);

    const sunKey = new THREE.DirectionalLight(0xffb874, perfLow ? 1.95 : 1.72);
    sunKey.position.set(-6.5, 4.4, 2.5);
    sunKey.castShadow = !perfLow;
    sunKey.shadow.mapSize.set(perfLow ? 256 : 512, perfLow ? 256 : 512);
    sunKey.shadow.radius = 1.5;
    sunKey.shadow.camera.near = 0.5;
    sunKey.shadow.camera.far = 20;
    sunKey.shadow.camera.left = -7.5;
    sunKey.shadow.camera.right = 7.5;
    sunKey.shadow.camera.top = 6;
    sunKey.shadow.camera.bottom = -6;
    sunKey.shadow.bias = -0.0005;
    sunKey.shadow.normalBias = 0.025;
    scene.add(sunKey);

    const skyFill = new THREE.DirectionalLight(0x88c0ff, 1.0);
    skyFill.position.set(5.5, 3.8, 3.8);
    scene.add(skyFill);

    const frontKey = new THREE.DirectionalLight(0xfff1e2, 0.65);
    frontKey.position.set(1.2, 2.9, 6.2);
    scene.add(frontKey);

    const logoGlow = new THREE.PointLight(0x3b82f6, 4.2, 10.5, 2);
    logoGlow.position.set(1.45, 2.5, -3.7);
    scene.add(logoGlow);

    const shelfGlow = new THREE.PointLight(0xffcc90, 2.8, 7.4, 2);
    shelfGlow.position.set(-2.45, 2.2, -3.5);
    scene.add(shelfGlow);

    // --- Volumetric Golden-Hour Sunset Light Shafts ---
    const shaftCanvas = document.createElement('canvas');
    shaftCanvas.width = 256;
    shaftCanvas.height = 512;
    const sctx = shaftCanvas.getContext('2d');
    if (sctx) {
      const grad = sctx.createLinearGradient(0, 0, 0, 512);
      grad.addColorStop(0, 'rgba(255, 184, 112, 0.22)');
      grad.addColorStop(0.45, 'rgba(255, 198, 138, 0.09)');
      grad.addColorStop(1, 'rgba(128, 174, 255, 0)');
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, 256, 512);

      const hMask = sctx.createLinearGradient(0, 0, 256, 0);
      hMask.addColorStop(0, 'rgba(0,0,0,1)');
      hMask.addColorStop(0.18, 'rgba(0,0,0,0)');
      hMask.addColorStop(0.82, 'rgba(0,0,0,0)');
      hMask.addColorStop(1, 'rgba(0,0,0,1)');
      sctx.globalCompositeOperation = 'destination-out';
      sctx.fillStyle = hMask;
      sctx.fillRect(0, 0, 256, 512);
      sctx.globalCompositeOperation = 'source-over';
    }
    const shaftTex = new THREE.CanvasTexture(shaftCanvas);
    shaftTex.colorSpace = THREE.SRGBColorSpace;
    const shaftGeo = new THREE.PlaneGeometry(2.7, 7.4);
    const shaftMat = new THREE.MeshBasicMaterial({
      map: shaftTex,
      transparent: true,
      opacity: 0.38,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const shaftPlacements: Array<[number, number, number, number]> = [
      [-2.8, 2.05, -2.15, -0.18],
      [-2.5, 2.05, 0.15, -0.14],
      [-2.2, 2.05, 2.45, -0.1],
    ];
    shaftPlacements.forEach(([sx, sy, sz, rotY]) => {
      const m = new THREE.Mesh(shaftGeo, shaftMat);
      m.position.set(sx, sy, sz);
      m.rotation.set(0.06, rotY, -1.04);
      scene.add(m);
    });

    // --- Floating Sunset Dust Motes (reduced/disabled for smooth low-power rendering) ---
    const dustCount = perfLow ? 0 : 48;
    const dustPositions = new Float32Array(Math.max(1, dustCount) * 3);
    const dustSeeds = new Float32Array(Math.max(1, dustCount));
    for (let i = 0; i < dustCount; i++) {
      dustPositions[i * 3] = (Math.random() - 0.5) * 10.6;
      dustPositions[i * 3 + 1] = 0.4 + Math.random() * 3.5;
      dustPositions[i * 3 + 2] = -4.2 + Math.random() * 9.2;
      dustSeeds[i] = Math.random() * Math.PI * 2;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
    const dustMat = new THREE.PointsMaterial({
      color: 0xffdfba,
      size: 0.028,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const dustPoints = new THREE.Points(dustGeo, dustMat);
    dustPoints.visible = dustCount > 0;
    scene.add(dustPoints);

    // --- Procedural PBR Textures ---
    const skylineTex = createTwilightSkylineTexture(maxAnisotropy);
    const marbleTex = createDarkMarbleTexture(maxAnisotropy);
    const marbleRough = createMarbleRoughnessMap(maxAnisotropy);
    const logoTex = createAgentWallLogoTexture(maxAnisotropy);
    const floorTex = createOfficeFloorTexture(maxAnisotropy);
    const floorRough = createFloorRoughnessMap(maxAnisotropy);
    const floorBump = createFloorBumpMap(maxAnisotropy);
    const bookshelfTex = createBookshelfTexture(maxAnisotropy);
    const emblemTex = createAgentEmblemTexture(maxAnisotropy);
    const sharedMaps = buildSharedOfficeMaps(maxAnisotropy);
    const screenTextures = {
      executive: createMonitorScreenTexture('executive', maxAnisotropy),
      analytics: createMonitorScreenTexture('analytics', maxAnisotropy),
      code: createMonitorScreenTexture('code', maxAnisotropy),
      marketing: createMonitorScreenTexture('marketing', maxAnisotropy),
    };

    // --- Office Architectural Shell ---
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(22, 16),
      new THREE.MeshStandardMaterial({
        map: floorTex,
        roughnessMap: floorRough,
        bumpMap: perfLow ? null : floorBump,
        bumpScale: 0.008,
        roughness: 0.88,
        metalness: 0.05,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = !perfLow;
    scene.add(floor);

    const ceil = new THREE.Mesh(
      new THREE.PlaneGeometry(22, 16),
      new THREE.MeshStandardMaterial({ color: 0x353948, roughness: 0.82 })
    );
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = 4.25;
    scene.add(ceil);

    const ringGlowMat = new THREE.MeshBasicMaterial({ color: 0xf4f7ff });
    const ringFrameMat = new THREE.MeshStandardMaterial({ color: 0x1c2231, roughness: 0.28, metalness: 0.82 });
    const makeHaloRing = (radius: number, y: number, z: number) => {
      const hg = new THREE.Group();
      hg.position.set(0.3, y, z);
      const housing = new THREE.Mesh(
        new THREE.TorusGeometry(radius, 0.056, perfLow ? 8 : 12, perfLow ? 32 : 48),
        ringFrameMat
      );
      housing.rotation.x = Math.PI / 2;
      hg.add(housing);
      const glow = new THREE.Mesh(
        new THREE.TorusGeometry(radius, 0.036, perfLow ? 6 : 8, perfLow ? 32 : 48),
        ringGlowMat
      );
      glow.rotation.x = Math.PI / 2;
      glow.position.y = -0.026;
      hg.add(glow);
      scene.add(hg);
    };
    makeHaloRing(2.15, 3.68, 0.15);
    makeHaloRing(1.18, 3.74, 0.15);

    const ceilStripGeo = new THREE.BoxGeometry(0.08, 0.02, 10.5);
    const ceilStripMat = new THREE.MeshBasicMaterial({ color: 0xfef3e2 });
    const ceilStripInst = new THREE.InstancedMesh(ceilStripGeo, ceilStripMat, 3);
    const dummy = new THREE.Object3D();
    [-4.2, -3.5, 4.4].forEach((sx, i) => {
      dummy.position.set(sx, 4.23, -1.0);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      ceilStripInst.setMatrixAt(i, dummy.matrix);
    });
    ceilStripInst.instanceMatrix.needsUpdate = true;
    scene.add(ceilStripInst);

    const marbleWall = new THREE.Mesh(
      new THREE.BoxGeometry(8.8, 4.25, 0.25),
      new THREE.MeshStandardMaterial({
        map: marbleTex,
        roughnessMap: marbleRough,
        roughness: 0.72,
        metalness: 0.1,
      })
    );
    marbleWall.position.set(2.35, 2.125, -4.65);
    marbleWall.receiveShadow = !perfLow;
    scene.add(marbleWall);

    const wallLogo = new THREE.Mesh(
      new THREE.PlaneGeometry(4.65, 1.74),
      new THREE.MeshBasicMaterial({ map: logoTex, transparent: true })
    );
    wallLogo.position.set(1.65, 2.68, -4.5);
    scene.add(wallLogo);

    scene.add(createWalnutSlatWallInstanced(sharedMaps.walnutTex, sharedMaps.walnutBump));

    const warmStripMat = new THREE.MeshBasicMaterial({ color: 0xffdeb0 });
    for (const lx of [-2.02, -1.78, -1.56]) {
      const vs = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 4.1, 8), warmStripMat);
      vs.position.set(lx, 2.1, -4.51);
      scene.add(vs);
    }

    const shelfFrame = new THREE.Mesh(
      new THREE.BoxGeometry(1.56, 2.82, 0.36),
      new THREE.MeshStandardMaterial({
        map: sharedMaps.walnutTex,
        bumpMap: sharedMaps.walnutBump,
        bumpScale: 0.01,
        roughness: 0.56,
      })
    );
    shelfFrame.position.set(-2.78, 1.85, -4.44);
    scene.add(shelfFrame);

    const shelfFront = new THREE.Mesh(
      new THREE.PlaneGeometry(1.42, 2.66),
      new THREE.MeshStandardMaterial({
        map: bookshelfTex,
        emissive: 0xffe4b8,
        emissiveMap: bookshelfTex,
        emissiveIntensity: 0.36,
        roughness: 0.68,
      })
    );
    shelfFront.position.set(-2.78, 1.85, -4.25);
    scene.add(shelfFront);

    const skylinePlane = new THREE.Mesh(
      new THREE.PlaneGeometry(15.5, 5.2),
      new THREE.MeshBasicMaterial({ map: skylineTex })
    );
    skylinePlane.position.set(-6.9, 2.2, -1.4);
    skylinePlane.rotation.y = Math.PI * 0.44;
    scene.add(skylinePlane);

    const skylineBack = new THREE.Mesh(
      new THREE.PlaneGeometry(8.5, 5.2),
      new THREE.MeshBasicMaterial({ map: skylineTex })
    );
    skylineBack.position.set(-6.1, 2.2, -5.8);
    scene.add(skylineBack);

    const windowPane = new THREE.Mesh(
      new THREE.PlaneGeometry(11.4, 4.25),
      new THREE.MeshStandardMaterial({
        color: 0xaad4ff,
        transparent: true,
        opacity: 0.06,
        roughness: 0.18,
        metalness: 0.04,
        side: THREE.DoubleSide,
      })
    );
    windowPane.position.set(-5.24, 2.125, -0.5);
    windowPane.rotation.y = Math.PI * 0.44;
    scene.add(windowPane);

    const mullionGeo = new THREE.BoxGeometry(0.095, 4.3, 0.14);
    const mullionMat = new THREE.MeshStandardMaterial({ color: 0x151b2a, roughness: 0.3, metalness: 0.85 });
    const mullionInst = new THREE.InstancedMesh(mullionGeo, mullionMat, 6);
    for (let i = 0; i < 6; i++) {
      dummy.position.set(-5.8 + i * 0.24, 2.15, -4.4 + i * 1.48);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      mullionInst.setMatrixAt(i, dummy.matrix);
    }
    mullionInst.instanceMatrix.needsUpdate = true;
    scene.add(mullionInst);

    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.11, 10.5), mullionMat);
    sill.position.set(-5.2, 0.055, -0.5);
    sill.rotation.y = -0.18;
    scene.add(sill);

    const glassWall = new THREE.Mesh(
      new THREE.PlaneGeometry(10.5, 4.25),
      new THREE.MeshStandardMaterial({
        color: 0x93c5fd,
        transparent: true,
        opacity: 0.08,
        roughness: 0.18,
        metalness: 0.05,
        side: THREE.DoubleSide,
      })
    );
    glassWall.position.set(6.4, 2.125, -0.4);
    glassWall.rotation.y = -Math.PI / 2;
    scene.add(glassWall);

    scene.add(createCurvedLoungeSofa(sharedMaps.walnutTex, sharedMaps.walnutBump));

    const stand = new THREE.Mesh(
      new THREE.LatheGeometry(
        [
          new THREE.Vector2(0.001, 0),
          new THREE.Vector2(0.18, 0),
          new THREE.Vector2(0.15, 0.06),
          new THREE.Vector2(0.09, 0.52),
          new THREE.Vector2(0.13, 0.56),
        ],
        24
      ),
      new THREE.MeshStandardMaterial({ color: 0x1b2232, roughness: 0.28, metalness: 0.72 })
    );
    stand.position.set(-4.35, 0, 0.45);
    scene.add(stand);

    const chromeGlobe = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, perfLow ? 12 : 18, perfLow ? 10 : 14),
      new THREE.MeshStandardMaterial({
        color: 0xdbeafe,
        roughness: 0.18,
        metalness: 0.78,
      })
    );
    chromeGlobe.position.set(-4.35, 0.84, 0.45);
    scene.add(chromeGlobe);

    const plantPlacements: Array<[number, number, number]> = [
      [-4.65, 1.85, 1.35],
      [-1.38, -4.1, 1.25],
      [3.85, -4.05, 1.15],
      [-3.9, -2.5, 1.02],
    ];
    plantPlacements.forEach(([px, pz, sc]) => {
      const p = createRealisticPlant(sc);
      p.position.set(px, 0, pz);
      scene.add(p);
    });

    // --- Workstations + REAL FBX/GLB Agent Models (ZERO low-poly/doll placeholders!) ---
    const rigsMap = new Map<string, CharacterRig>();
    let disposed = false;
    const totalCount = employees.length;
    const loadedIds = new Set<string>();
    const allPersisted = employees.every((emp) => isAgentModelPersisted(resolveDefaultModelUrl(emp)));
    employees.forEach((emp) => {
      const u = resolveDefaultModelUrl(emp);
      const h = emp.modelHeight ?? (emp.gender === 'female' ? 1.71 : 1.75);
      if (isAgentModelCached(u, h)) loadedIds.add(emp.id);
    });
    const suppressIndicator = sessionModelsLoadedOnce || allPersisted || loadedIds.size >= totalCount;
    if (suppressIndicator) sessionModelsLoadedOnce = true;
    setLoadProgress({
      loaded: loadedIds.size,
      total: totalCount,
      showIndicator: !suppressIndicator,
    });

    employees.forEach((emp, i) => {
      const rig = buildWorkstationRig(
        emp,
        i,
        screenTextures[emp.screenTheme],
        emblemTex,
        sharedMaps
      );
      scene.add(rig.root);
      rigsMap.set(emp.id, rig);

      const modelUrl = resolveDefaultModelUrl(emp);
      const targetHeight = emp.modelHeight ?? (emp.gender === 'female' ? 1.71 : 1.75);

      loadAgentModel(modelUrl, targetHeight)
        .then((loaded) => {
          if (disposed) {
            loaded.dispose();
            return;
          }
          loaded.group.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              obj.userData.employeeId = emp.id;
            }
          });
          rig.loadingRing.visible = false;
          rig.modelRoot = loaded.group;
          rig.modelMixer = loaded.mixer;
          rig.modelActions = loaded.actions;
          rig.modelBones = loaded.bones;
          rig.modelRestQuats = loaded.restQuats;
          rig.modelStandingHipY = loaded.standingHipY;
          rig.modelLowerLegHeight = loaded.lowerLegHeight;
          rig.modelDispose = loaded.dispose;
          rig.personRoot.add(loaded.group);
          switchRigClip(rig, 'idle');

          // Seat model cleanly onto chair cushion (top of seat cushion is y = 0.482m, hips center ~0.545m)
          const seatedHipY = Math.min(0.56, Math.max(0.51, loaded.lowerLegHeight + 0.055));
          const dropY = -(loaded.standingHipY - seatedHipY);
          rig.seatedDropY = dropY;
          loaded.group.position.set(0, dropY, -0.02);

          // Apply initial seated bone pose once immediately so passive agents look natural with 0 CPU overhead
          const b0 = loaded.bones;
          if (b0 && !findAnimationAction(loaded.actions, ['sit'])) {
            restoreRigRestQuats(b0, loaded.restQuats);
            loaded.group.updateMatrixWorld(true);
            const initQ = new THREE.Quaternion();
            loaded.group.getWorldQuaternion(initQ);
            applyWorldAxisBoneDelta(b0.leftUpLeg, [1, 0, 0], -1.5, initQ, true);
            applyWorldAxisBoneDelta(b0.leftUpLeg, [0, 0, 1], 0.08, initQ, true);
            applyWorldAxisBoneDelta(b0.rightUpLeg, [1, 0, 0], -1.5, initQ, true);
            applyWorldAxisBoneDelta(b0.rightUpLeg, [0, 0, 1], -0.08, initQ, true);
            applyWorldAxisBoneDelta(b0.leftLeg, [1, 0, 0], 1.48, initQ, true);
            applyWorldAxisBoneDelta(b0.rightLeg, [1, 0, 0], 1.48, initQ, true);
            applyWorldAxisBoneDelta(b0.leftArm, [1, 0, 0], -0.52, initQ, true);
            applyWorldAxisBoneDelta(b0.rightArm, [1, 0, 0], -0.52, initQ, true);
            applyWorldAxisBoneDelta(b0.leftForeArm, [1, 0, 0], -0.9, initQ, true);
            applyWorldAxisBoneDelta(b0.rightForeArm, [1, 0, 0], -0.9, initQ, true);
          }

          loadedIds.add(emp.id);
          if (loadedIds.size >= totalCount) {
            sessionModelsLoadedOnce = true;
          }
          setLoadProgress((prev) => ({
            loaded: loadedIds.size,
            total: totalCount,
            showIndicator: prev.showIndicator && loadedIds.size < totalCount,
          }));
        })
        .catch(() => {
          loadedIds.add(emp.id);
          if (loadedIds.size >= totalCount) {
            sessionModelsLoadedOnce = true;
          }
          setLoadProgress((prev) => ({
            loaded: loadedIds.size,
            total: totalCount,
            showIndicator: prev.showIndicator && loadedIds.size < totalCount,
          }));
        });
    });
    rigsMapRef.current = rigsMap;

    const pulseLineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 1.4, 0),
      new THREE.Vector3(0, 2.0, 0),
      new THREE.Vector3(0, 1.4, 0),
    ]);
    const pulseLineMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0 });
    const pulseLine = new THREE.Line(pulseLineGeo, pulseLineMat);
    scene.add(pulseLine);

    // --- Controls (WASD FPS + Orbit Toggle + Raycast Click-to-Chat) ---
    const pressedKeys = new Set<string>();
    const isTypingElement = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingElement(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const code = e.code;
      if (
        code === 'KeyW' ||
        code === 'KeyA' ||
        code === 'KeyS' ||
        code === 'KeyD' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'ShiftLeft' ||
        code === 'ShiftRight'
      ) {
        pressedKeys.add(code);
        cameraGoalRef.current.active = false;
      } else if (code === 'KeyR') {
        const { yaw, pitch } = computeLookAngles(DEFAULT_POS.current, DEFAULT_LOOK.current);
        cameraGoalRef.current.movePos = true;
        cameraGoalRef.current.pos.copy(DEFAULT_POS.current);
        cameraGoalRef.current.target.copy(DEFAULT_LOOK.current);
        cameraGoalRef.current.yaw = yaw;
        cameraGoalRef.current.pitch = pitch;
        cameraGoalRef.current.active = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => pressedKeys.delete(e.code);
    const onBlur = () => pressedKeys.clear();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };
    let lastPointer = { x: 0, y: 0 };
    let activePointerId: number | null = null;

    const onPointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
      lastPointer = { x: e.clientX, y: e.clientY };
      if (propsRef.current.cameraMode === 'fps') {
        activePointerId = e.pointerId;
        fpsStateRef.current.dragging = true;
        try {
          renderer.domElement.setPointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (
        propsRef.current.cameraMode !== 'fps' ||
        !fpsStateRef.current.dragging ||
        activePointerId !== e.pointerId
      ) {
        return;
      }
      const dx = e.clientX - lastPointer.x;
      const dy = e.clientY - lastPointer.y;
      lastPointer = { x: e.clientX, y: e.clientY };
      if (Math.abs(dx) + Math.abs(dy) > 0) {
        cameraGoalRef.current.active = false;
        fpsStateRef.current.yaw -= dx * 0.0042;
        fpsStateRef.current.pitch = THREE.MathUtils.clamp(
          fpsStateRef.current.pitch - dy * 0.0036,
          -0.78,
          0.68
        );
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      if (activePointerId === e.pointerId) {
        fpsStateRef.current.dragging = false;
        activePointerId = null;
        try {
          renderer.domElement.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      }
      const dx = e.clientX - downPos.x;
      const dy = e.clientY - downPos.y;
      if (dx * dx + dy * dy > 36) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const targets: THREE.Object3D[] = [];
      rigsMap.forEach((r) => targets.push(r.personRoot, r.chairPivot));
      const hits = raycaster.intersectObjects(targets, true);
      if (hits.length > 0) {
        const hitId = hits[0].object.userData.employeeId as string | undefined;
        if (hitId) propsRef.current.onSelectEmployee(hitId);
      }
    };
    const onPointerCancel = () => {
      fpsStateRef.current.dragging = false;
      activePointerId = null;
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointercancel', onPointerCancel);

    let resizeRaf = 0;
    let lastW = container.clientWidth || window.innerWidth;
    let lastH = container.clientHeight || window.innerHeight;
    const onResize = () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        if (disposed || !container) return;
        const w = container.clientWidth || window.innerWidth;
        const h = container.clientHeight || window.innerHeight;
        if (w <= 0 || h <= 0 || (w === lastW && h === lastH)) return;
        lastW = w;
        lastH = h;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      });
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    const tmpWorld = new THREE.Vector3();
    const tmpRootQuat = new THREE.Quaternion();
    const tmpColA = new THREE.Vector3();
    const tmpColB = new THREE.Vector3();
    const tmpMid = new THREE.Vector3();
    const moveForward = new THREE.Vector3();
    const moveRight = new THREE.Vector3();
    const moveDelta = new THREE.Vector3();
    const velocity = new THREE.Vector2(0, 0);
    const deskObstacles = employees.map((e) => ({ x: e.seatPos[0], z: e.seatPos[2] - 0.52 }));

    let rafId = 0;
    let softTimerId = 0;
    let loopRunning = false;
    let lastRenderAt = 0;
    const clock = new THREE.Clock();

    const shouldPause = () =>
      disposed || contextLost || pausedRef.current || document.hidden;

    const stopLoop = () => {
      loopRunning = false;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (softTimerId) {
        window.clearTimeout(softTimerId);
        softTimerId = 0;
      }
      renderer.setAnimationLoop(null);
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (shouldPause()) {
            if (sync) gl.deleteSync(sync);
            stopLoop();
            return;
          }
          const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.ALREADY_SIGNALED;
          if (state === gl.UNSIGNALED) {
            softTimerId = window.setTimeout(poll, 6);
          } else {
            if (sync) gl.deleteSync(sync);
            softTimerId = window.setTimeout(cb, 80);
          }
        };
        softTimerId = window.setTimeout(poll, 6);
      } else {
        softTimerId = window.setTimeout(cb, 90);
      }
    };

    const scheduleNextFrame = () => {
      if (shouldPause()) {
        stopLoop();
        return;
      }
      if (isSoftware) {
        afterDraw(animate);
      } else {
        rafId = requestAnimationFrame(animate);
      }
    };

    const animate = () => {
      if (shouldPause()) {
        stopLoop();
        return;
      }

      const nowMs = performance.now();
      const effectiveFps = perfLow ? 24 : propsRef.current.fpsTarget;
      const targetInterval = 1000 / effectiveFps - 1;
      if (!isSoftware && nowMs - lastRenderAt < targetInterval) {
        rafId = requestAnimationFrame(animate);
        return;
      }
      lastRenderAt = nowMs;

      const dt = Math.min(clock.getDelta(), 0.08);
      const t = clock.getElapsedTime();
      const state = propsRef.current;

      // Dust motes + gentle volumetric shaft shimmer (skipped on low-power devices)
      if (dustCount > 0) {
        const dAttr = dustPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < dustCount; i++) {
          const seed = dustSeeds[i];
          let y = dAttr.getY(i) + Math.sin(t * 0.35 + seed) * dt * 0.028;
          if (y > 3.92) y = 0.42;
          if (y < 0.35) y = 3.85;
          dAttr.setY(i, y);
        }
        dAttr.needsUpdate = true;
      }
      shaftMat.opacity = perfLow ? 0.24 : 0.3 + Math.sin(t * 0.28) * 0.04;

      // Camera movement
      if (state.cameraMode === 'orbit') {
        if (cameraGoalRef.current.active) {
          camera.position.x = THREE.MathUtils.damp(camera.position.x, cameraGoalRef.current.pos.x, 3.6, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, cameraGoalRef.current.pos.y, 3.6, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, cameraGoalRef.current.pos.z, 3.6, dt);
          orbit.target.x = THREE.MathUtils.damp(orbit.target.x, cameraGoalRef.current.target.x, 3.8, dt);
          orbit.target.y = THREE.MathUtils.damp(orbit.target.y, cameraGoalRef.current.target.y, 3.8, dt);
          orbit.target.z = THREE.MathUtils.damp(orbit.target.z, cameraGoalRef.current.target.z, 3.8, dt);
          if (camera.position.distanceTo(cameraGoalRef.current.pos) < 0.05) {
            cameraGoalRef.current.active = false;
          }
        }
        orbit.update();
        cameraPosRef.current.copy(camera.position);
      } else {
        let inputF = 0;
        let inputR = 0;
        if (pressedKeys.has('KeyW') || pressedKeys.has('ArrowUp')) inputF += 1;
        if (pressedKeys.has('KeyS') || pressedKeys.has('ArrowDown')) inputF -= 1;
        if (pressedKeys.has('KeyD') || pressedKeys.has('ArrowRight')) inputR += 1;
        if (pressedKeys.has('KeyA') || pressedKeys.has('ArrowLeft')) inputR -= 1;

        const moveSpeed = pressedKeys.has('ShiftLeft') || pressedKeys.has('ShiftRight') ? 4.2 : 2.35;
        moveForward.set(-Math.sin(fpsStateRef.current.yaw), 0, -Math.cos(fpsStateRef.current.yaw));
        moveRight.set(Math.cos(fpsStateRef.current.yaw), 0, -Math.sin(fpsStateRef.current.yaw));
        moveDelta.set(0, 0, 0);
        if (inputF !== 0 || inputR !== 0) {
          moveDelta.addScaledVector(moveForward, inputF).addScaledVector(moveRight, inputR);
          if (moveDelta.lengthSq() > 0) moveDelta.normalize().multiplyScalar(moveSpeed);
        }

        velocity.x = THREE.MathUtils.damp(velocity.x, moveDelta.x, 9.5, dt);
        velocity.y = THREE.MathUtils.damp(velocity.y, moveDelta.z, 9.5, dt);

        const speedNow = Math.hypot(velocity.x, velocity.y);
        if (speedNow > 0.01) {
          camera.position.x += velocity.x * dt;
          camera.position.z += velocity.y * dt;
          fpsStateRef.current.walkDist += speedNow * dt;
        }

        if (cameraGoalRef.current.active) {
          let dyaw = cameraGoalRef.current.yaw - fpsStateRef.current.yaw;
          while (dyaw > Math.PI) dyaw -= Math.PI * 2;
          while (dyaw < -Math.PI) dyaw += Math.PI * 2;
          fpsStateRef.current.yaw += dyaw * Math.min(1, dt * 4.2);
          fpsStateRef.current.pitch = THREE.MathUtils.damp(
            fpsStateRef.current.pitch,
            cameraGoalRef.current.pitch,
            4.2,
            dt
          );
          if (cameraGoalRef.current.movePos) {
            camera.position.x = THREE.MathUtils.damp(camera.position.x, cameraGoalRef.current.pos.x, 3.8, dt);
            camera.position.z = THREE.MathUtils.damp(camera.position.z, cameraGoalRef.current.pos.z, 3.8, dt);
          }
          const posDone =
            !cameraGoalRef.current.movePos ||
            Math.hypot(camera.position.x - cameraGoalRef.current.pos.x, camera.position.z - cameraGoalRef.current.pos.z) < 0.05;
          if (posDone && Math.abs(dyaw) < 0.01 && Math.abs(cameraGoalRef.current.pitch - fpsStateRef.current.pitch) < 0.01) {
            cameraGoalRef.current.active = false;
          }
        }

        camera.position.x = THREE.MathUtils.clamp(camera.position.x, -4.85, 5.45);
        camera.position.z = THREE.MathUtils.clamp(camera.position.z, -2.95, 5.55);

        for (const obs of deskObstacles) {
          const ox = camera.position.x - obs.x;
          const oz = camera.position.z - obs.z;
          const dist = Math.hypot(ox, oz);
          const minR = 0.85;
          if (dist > 0.001 && dist < minR) {
            const push = (minR - dist) / dist;
            camera.position.x += ox * push;
            camera.position.z += oz * push;
          }
        }
        if (camera.position.x > -0.65 && camera.position.x < 2.55 && camera.position.z < -2.65) {
          camera.position.z = -2.65;
        }

        const bob = speedNow > 0.15 ? Math.sin(fpsStateRef.current.walkDist * 6.5) * 0.022 : 0;
        camera.position.y = THREE.MathUtils.damp(camera.position.y, EYE_HEIGHT + bob, 10, dt);
        camera.rotation.set(fpsStateRef.current.pitch, fpsStateRef.current.yaw, 0, 'YXZ');
        cameraPosRef.current.copy(camera.position);
      }

      // Colleague dialogue pulse arc
      if (state.colleaguePair && nowMs - state.colleaguePair.at < 4800) {
        const rigA = rigsMap.get(state.colleaguePair.fromId);
        const rigB = rigsMap.get(state.colleaguePair.toId);
        if (rigA && rigB) {
          rigA.personRoot.getWorldPosition(tmpColA);
          rigB.personRoot.getWorldPosition(tmpColB);
          tmpColA.y = 1.62;
          tmpColB.y = 1.62;
          tmpMid.addVectors(tmpColA, tmpColB).multiplyScalar(0.5);
          tmpMid.y = 2.18 + Math.sin(t * 4) * 0.06;
          const posAttr = pulseLine.geometry.getAttribute('position') as THREE.BufferAttribute;
          posAttr.setXYZ(0, tmpColA.x, tmpColA.y, tmpColA.z);
          posAttr.setXYZ(1, tmpMid.x, tmpMid.y, tmpMid.z);
          posAttr.setXYZ(2, tmpColB.x, tmpColB.y, tmpColB.z);
          posAttr.needsUpdate = true;
          pulseLineMat.opacity = 0.58 + Math.sin(t * 6) * 0.24;
        }
      } else {
        pulseLineMat.opacity = THREE.MathUtils.damp(pulseLineMat.opacity, 0, 5, dt);
      }

      // Animate only the active/called agent (Javlon by default) every frame;
      // keep passive seated agents stationary so CPU/GPU stay cool and never freeze!
      rigsMap.forEach((rig) => {
        const isCalled = state.activeEmployeeId === rig.employee.id;
        const isPrimaryAnimated = isCalled || (rig.employee.id === 'javlon' && !state.activeEmployeeId);
        const p = rig.phase;
        const requestedPosture: EmployeePosture =
          state.employeePostures?.[rig.employee.id] ?? 'seated';
        if (requestedPosture !== rig.posture) {
          rig.posture = requestedPosture;
        }

        if (rig.loadingRing.visible) {
          rig.loadingRing.scale.setScalar(0.94 + Math.sin(t * 3 + p) * 0.06);
        }

        const targetAura = isCalled ? (state.isSpeaking ? 0.85 : 0.55) : 0;
        rig.auraMat.opacity = THREE.MathUtils.damp(rig.auraMat.opacity, targetAura, 6, dt);

        const isMoving = rig.posture === 'walking_to_boss' || rig.posture === 'returning';
        const isUpright = rig.posture !== 'seated';

        // Skip expensive skeletal mixer + bone matrix recalculations for passive seated agents
        if (!isPrimaryAnimated && !isMoving && !isUpright) {
          rig.chairPivot.rotation.y = THREE.MathUtils.damp(rig.chairPivot.rotation.y, 0, 3, dt);
          return;
        }

        const targetStand = isUpright ? 1 : 0;
        rig.standProgress = THREE.MathUtils.damp(rig.standProgress, targetStand, 4.4, dt);
        const s = rig.standProgress;

        // Smooth clip swap: Walk when moving across office, Idle/Sit otherwise
        switchRigClip(rig, isMoving ? 'walk' : 'idle');

        // Keep chair neatly parked when standing/walking; swivel chair+body together when seated!
        let goalChairYaw = 0;
        if (!isUpright) {
          if (isCalled) {
            rig.chairPivot.getWorldPosition(tmpWorld);
            const worldAngleToCam = Math.atan2(
              tmpWorld.x - camera.position.x,
              tmpWorld.z - camera.position.z
            );
            goalChairYaw = worldAngleToCam - rig.employee.deskYaw;
          } else if (rig.activity === 'talking_colleague' && rig.employee.id === 'aziz') {
            goalChairYaw = -0.32;
          } else if (rig.activity === 'talking_colleague' && rig.employee.id === 'javlon') {
            goalChairYaw = 0.28;
          } else if (rig.activity === 'looking_around') {
            goalChairYaw = Math.sin(t * 0.55 + p) * 0.18;
          }
        }

        let dyChair = goalChairYaw - rig.currentYaw;
        while (dyChair > Math.PI) dyChair -= Math.PI * 2;
        while (dyChair < -Math.PI) dyChair += Math.PI * 2;
        rig.currentYaw += dyChair * Math.min(1, dt * (isCalled ? 5.2 : 2.6));
        rig.chairPivot.rotation.y = rig.currentYaw;

        // Compute movement offset & facing yaw inside chairPivot local space
        if (rig.posture === 'walking_to_boss') {
          // Aim for a comfortable spot ~2.1m in front of camera inside office bounds
          const worldToCamX = camera.position.x;
          const worldToCamZ = camera.position.z;
          const destWorldX = THREE.MathUtils.clamp(worldToCamX * 0.62, -2.8, 2.8);
          const destWorldZ = THREE.MathUtils.clamp(worldToCamZ - 2.25, -1.6, 3.1);
          tmpColA.set(destWorldX, 0, destWorldZ);
          rig.chairPivot.worldToLocal(tmpColA);

          const dx = tmpColA.x - rig.walkOffset.x;
          const dz = tmpColA.z - rig.walkOffset.y;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.14) {
            const step = Math.min(dist, dt * 1.48);
            rig.walkOffset.x += (dx / dist) * step;
            rig.walkOffset.y += (dz / dist) * step;
            const travelYaw = Math.atan2(dx, dz);
            let dw = travelYaw - rig.walkYaw;
            while (dw > Math.PI) dw -= Math.PI * 2;
            while (dw < -Math.PI) dw += Math.PI * 2;
            rig.walkYaw += dw * Math.min(1, dt * 7.0);
          } else {
            rig.posture = 'standing';
            state.onPostureChange?.(rig.employee.id, 'standing');
          }
        } else if (rig.posture === 'returning') {
          const targetX = 0;
          const targetZ = 0.05;
          const dx = targetX - rig.walkOffset.x;
          const dz = targetZ - rig.walkOffset.y;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.1) {
            const step = Math.min(dist, dt * 1.55);
            rig.walkOffset.x += (dx / dist) * step;
            rig.walkOffset.y += (dz / dist) * step;
            const travelYaw = Math.atan2(dx, dz);
            let dw = travelYaw - rig.walkYaw;
            while (dw > Math.PI) dw -= Math.PI * 2;
            while (dw < -Math.PI) dw += Math.PI * 2;
            rig.walkYaw += dw * Math.min(1, dt * 7.0);
          } else {
            rig.walkOffset.set(0, 0.05);
            rig.posture = 'seated';
            state.onPostureChange?.(rig.employee.id, 'seated');
          }
        } else if (rig.posture === 'standing') {
          // Step cleanly in front of the chair if still near cushion
          const localGoalZ = Math.max(rig.walkOffset.y, 0.42);
          rig.walkOffset.y = THREE.MathUtils.damp(rig.walkOffset.y, localGoalZ, 4.5, dt);
          rig.personRoot.getWorldPosition(tmpWorld);
          const worldAngleToCam = Math.atan2(
            camera.position.x - tmpWorld.x,
            camera.position.z - tmpWorld.z
          );
          const localFaceYaw = worldAngleToCam - rig.employee.deskYaw - rig.currentYaw;
          let dw = localFaceYaw - rig.walkYaw;
          while (dw > Math.PI) dw -= Math.PI * 2;
          while (dw < -Math.PI) dw += Math.PI * 2;
          rig.walkYaw += dw * Math.min(1, dt * 5.2);
        } else {
          // Seated back onto chair cushion facing monitors (-Z = Math.PI)
          rig.walkOffset.x = THREE.MathUtils.damp(rig.walkOffset.x, 0, 6.0, dt);
          rig.walkOffset.y = THREE.MathUtils.damp(rig.walkOffset.y, 0.05, 6.0, dt);
          let dw = Math.PI - rig.walkYaw;
          while (dw > Math.PI) dw -= Math.PI * 2;
          while (dw < -Math.PI) dw += Math.PI * 2;
          rig.walkYaw += dw * Math.min(1, dt * 6.0);
        }

        rig.personRoot.position.set(rig.walkOffset.x, 0, rig.walkOffset.y);
        rig.personRoot.rotation.y = rig.walkYaw;

        // 1) Reset untracked bone rest poses, then advance embedded Idle/Walk clip
        restoreRigRestQuats(rig.modelBones, rig.modelRestQuats);
        if (rig.modelMixer) {
          rig.modelMixer.update(dt);
        }

        // Smoothly interpolate vertical drop: seated cushion height ↔ upright standing height
        if (rig.modelRoot) {
          const walkBob = isMoving ? Math.abs(Math.sin(t * 7.8 + p)) * 0.022 : 0;
          rig.modelRoot.position.set(0, THREE.MathUtils.lerp(rig.seatedDropY, 0, s) + walkBob, -0.02 * (1 - s));
        }

        // 2) Enforce exact hierarchical SEATED / STANDING / WALKING POSE + lip-sync overlays!
        const b = rig.modelBones;
        if (b && rig.modelRoot) {
          rig.modelRoot.updateMatrixWorld(true);
          rig.modelRoot.getWorldQuaternion(tmpRootQuat);

          const hasNativeSit = !!findAnimationAction(rig.modelActions, ['sit']);
          const sitFactor = hasNativeSit ? 0 : 1 - s;
          if (sitFactor > 0.01) {
            applyWorldAxisBoneDelta(b.leftUpLeg, [1, 0, 0], -1.5 * sitFactor, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.leftUpLeg, [0, 0, 1], 0.08 * sitFactor, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.rightUpLeg, [1, 0, 0], -1.5 * sitFactor, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.rightUpLeg, [0, 0, 1], -0.08 * sitFactor, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.leftLeg, [1, 0, 0], 1.48 * sitFactor, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.rightLeg, [1, 0, 0], 1.48 * sitFactor, tmpRootQuat, true);
          }

          // Natural posture lean (upright when standing/walking; leaning slightly when seated)
          const baseLean = isUpright ? 0.01 : rig.activity === 'typing' && !isCalled ? 0.1 : -0.08;
          applyWorldAxisBoneDelta(b.spine, [1, 0, 0], baseLean, tmpRootQuat, true);

          // Continuous natural chest breathing for every employee
          applyWorldAxisBoneDelta(b.spine1, [1, 0, 0], Math.sin(t * 2.0 + p) * 0.03, tmpRootQuat, true);

          // Subtle natural eye saccades
          if (b.leftEye || b.rightEye) {
            const lookX = Math.sin(t * 0.9 + p) * 0.05;
            applyWorldAxisBoneDelta(b.leftEye, [0, 1, 0], lookX, tmpRootQuat, false);
            applyWorldAxisBoneDelta(b.rightEye, [0, 1, 0], lookX, tmpRootQuat, false);
          }

          if (isMoving) {
            // Let embedded Walk clip drive arms/legs cleanly with gentle head look-ahead
            applyWorldAxisBoneDelta(b.head, [0, 1, 0], Math.sin(t * 1.4 + p) * 0.05, tmpRootQuat, false);
          } else if (isCalled) {
            const lvl = state.isSpeaking ? 0.32 + state.speakingLevel * 0.88 : 0;
            applyWorldAxisBoneDelta(b.neck, [1, 0, 0], -0.03, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.head, [0, 1, 0], Math.sin(t * 1.2 + p) * 0.05, tmpRootQuat, false);
            applyWorldAxisBoneDelta(
              b.head,
              [1, 0, 0],
              state.isSpeaking ? Math.sin(t * 4.5) * 0.04 : -0.02,
              tmpRootQuat,
              false
            );
            if (!isUpright) {
              applyWorldAxisBoneDelta(b.leftArm, [1, 0, 0], -0.45, tmpRootQuat, true);
              applyWorldAxisBoneDelta(b.leftForeArm, [1, 0, 0], -0.85, tmpRootQuat, true);
              applyWorldAxisBoneDelta(b.rightArm, [1, 0, 0], -0.48 - Math.sin(t * 3.8) * 0.14 * lvl, tmpRootQuat, true);
              applyWorldAxisBoneDelta(b.rightForeArm, [1, 0, 0], -0.82 - Math.cos(t * 4.2) * 0.18 * lvl, tmpRootQuat, true);
            } else {
              // Natural relaxed standing gesture while talking to the boss
              applyWorldAxisBoneDelta(b.leftArm, [1, 0, 0], -0.08 - Math.cos(t * 2.8) * 0.08 * lvl, tmpRootQuat, true);
              applyWorldAxisBoneDelta(b.rightArm, [1, 0, 0], -0.18 - Math.sin(t * 3.6) * 0.16 * lvl, tmpRootQuat, true);
              applyWorldAxisBoneDelta(b.rightForeArm, [1, 0, 0], -0.35 - Math.cos(t * 4.1) * 0.22 * lvl, tmpRootQuat, true);
            }
            if (state.isSpeaking) {
              applyWorldAxisBoneDelta(b.jaw, [1, 0, 0], Math.abs(Math.sin(t * 15)) * 0.15 * lvl, tmpRootQuat, false);
            }
          } else if (!isUpright && rig.activity === 'typing') {
            applyWorldAxisBoneDelta(b.neck, [1, 0, 0], 0.06, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.head, [0, 1, 0], Math.sin(t * 1.1 + p) * 0.16, tmpRootQuat, false);
            applyWorldAxisBoneDelta(b.head, [1, 0, 0], 0.09 + Math.sin(t * 2.1 + p) * 0.028, tmpRootQuat, false);
            applyWorldAxisBoneDelta(b.leftArm, [1, 0, 0], -0.58 + Math.sin(t * 9.8 + p) * 0.028, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.leftArm, [0, 0, 1], -0.14, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.rightArm, [1, 0, 0], -0.58 + Math.cos(t * 10.4 + p) * 0.028, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.rightArm, [0, 0, 1], 0.14, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.leftForeArm, [1, 0, 0], -0.92 + Math.sin(t * 15 + p) * 0.055, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.rightForeArm, [1, 0, 0], -0.92 + Math.cos(t * 16 + p) * 0.055, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.leftHand, [1, 0, 0], 0.18 + Math.sin(t * 19 + p) * 0.12, tmpRootQuat, false);
            applyWorldAxisBoneDelta(b.rightHand, [1, 0, 0], 0.18 + Math.cos(t * 20 + p) * 0.12, tmpRootQuat, false);
          } else if (!isUpright && rig.activity === 'talking_colleague') {
            const g = Math.sin(t * 3.4 + p);
            applyWorldAxisBoneDelta(b.head, [0, 1, 0], Math.sin(t * 1.5 + p) * 0.16, tmpRootQuat, false);
            applyWorldAxisBoneDelta(b.head, [1, 0, 0], Math.sin(t * 3.0 + p) * 0.045, tmpRootQuat, false);
            applyWorldAxisBoneDelta(b.jaw, [1, 0, 0], Math.abs(Math.sin(t * 10.5 + p)) * 0.075, tmpRootQuat, false);
            applyWorldAxisBoneDelta(b.leftArm, [1, 0, 0], -0.44 - g * 0.07, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.leftForeArm, [1, 0, 0], -0.88 + g * 0.09, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.rightArm, [1, 0, 0], -0.48 + g * 0.11, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.rightForeArm, [1, 0, 0], -0.85 - g * 0.14, tmpRootQuat, true);
          } else if (!isUpright && rig.activity === 'thinking') {
            applyWorldAxisBoneDelta(b.head, [0, 1, 0], Math.sin(t * 0.7 + p) * 0.18, tmpRootQuat, false);
            applyWorldAxisBoneDelta(b.head, [1, 0, 0], -0.04, tmpRootQuat, false);
            applyWorldAxisBoneDelta(b.leftArm, [1, 0, 0], -0.45, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.leftForeArm, [1, 0, 0], -0.85, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.rightArm, [1, 0, 0], -0.62, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.rightForeArm, [1, 0, 0], -1.25, tmpRootQuat, true);
          } else if (!isUpright) {
            applyWorldAxisBoneDelta(b.head, [0, 1, 0], Math.sin(t * 0.8 + p) * 0.15, tmpRootQuat, false);
            applyWorldAxisBoneDelta(b.head, [1, 0, 0], 0.05 + Math.sin(t * 1.4 + p) * 0.03, tmpRootQuat, false);
            applyWorldAxisBoneDelta(b.leftArm, [1, 0, 0], -0.46, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.leftForeArm, [1, 0, 0], -0.88, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.rightArm, [1, 0, 0], -0.46, tmpRootQuat, true);
            applyWorldAxisBoneDelta(b.rightForeArm, [1, 0, 0], -0.88, tmpRootQuat, true);
          }
        }
      });

      renderer.render(scene, camera);
      scheduleNextFrame();
    };

    const syncLoop = () => {
      if (shouldPause()) {
        stopLoop();
        return;
      }
      if (!loopRunning) {
        loopRunning = true;
        // Flush accumulated elapsed delta so characters don't jump after pausing
        clock.getDelta();
        lastRenderAt = 0;
        onResize();
        rafId = requestAnimationFrame(animate);
      }
    };

    stopLoopFn = stopLoop;
    syncLoopFn = syncLoop;
    loopControlRef.current = { syncPause: syncLoop };

    const onVisibilityChange = () => {
      syncLoop();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    // Render one initial frame even if paused so canvas is never blank on entry
    if (shouldPause() && !contextLost) {
      renderer.render(scene, camera);
    } else {
      syncLoop();
    }

    return () => {
      disposed = true;
      isDisposedLocal = true;
      loopControlRef.current = null;
      stopLoop();
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      ro.disconnect();
      orbit.dispose();
      orbitRef.current = null;
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointercancel', onPointerCancel);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      // Detach cached shared character instances before traversing scene disposal
      // so shared CPU-side templates stay intact for smooth re-entry while mixers stop cleanly.
      rigsMap.forEach((rig) => {
        if (rig.modelRoot?.parent) {
          rig.modelRoot.parent.remove(rig.modelRoot);
        }
        rig.modelDispose?.();
      });
      rigsMap.clear();

      // Traverse scene to dispose all scene-owned geometries, materials, and textures
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      const textures = new Set<THREE.Texture>();
      const TEX_PROPS = [
        'map',
        'normalMap',
        'roughnessMap',
        'metalnessMap',
        'emissiveMap',
        'bumpMap',
        'alphaMap',
        'aoMap',
        'lightMap',
        'displacementMap',
        'specularMap',
        'envMap',
      ] as const;

      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry && typeof mesh.geometry.dispose === 'function') {
          geometries.add(mesh.geometry);
        }
        const mat = mesh.material;
        if (Array.isArray(mat)) {
          mat.forEach((m) => m && materials.add(m));
        } else if (mat) {
          materials.add(mat);
        }
      });

      materials.forEach((mat) => {
        const rec = mat as unknown as Record<string, unknown>;
        for (const prop of TEX_PROPS) {
          const val = rec[prop];
          if (val && typeof (val as THREE.Texture).dispose === 'function') {
            textures.add(val as THREE.Texture);
          }
        }
        mat.dispose();
      });
      geometries.forEach((geo) => geo.dispose());
      textures.forEach((tx) => tx.dispose());

      shaftGeo.dispose();
      shaftMat.dispose();
      shaftTex.dispose();
      dustGeo.dispose();
      dustMat.dispose();
      ceilStripGeo.dispose();
      ceilStripMat.dispose();
      mullionGeo.dispose();
      mullionMat.dispose();
      pulseLineGeo.dispose();
      pulseLineMat.dispose();
      skylineTex.dispose();
      marbleTex.dispose();
      marbleRough.dispose();
      logoTex.dispose();
      floorTex.dispose();
      floorRough.dispose();
      floorBump.dispose();
      bookshelfTex.dispose();
      emblemTex.dispose();
      Object.values(sharedMaps).forEach((tx) => tx.dispose());
      Object.values(screenTextures).forEach((tx) => tx.dispose());
      sunsetEnv?.dispose();
      scene.environment = null;
      scene.clear();

      try {
        renderer.dispose();
        renderer.forceContextLoss();
      } catch {
        // Ignore if browser already released the WebGL context
      }
    };
  }, [employeeSignature, lowQuality]);

  if (webglError) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#0b1228] via-[#101836] to-[#080d1d] p-6 text-center text-slate-200">
        <div className="max-w-md rounded-2xl border border-blue-400/30 bg-slate-950/70 p-6 backdrop-blur-md">
          <p className="font-display text-lg font-semibold text-white">3D Ofis muhiti qayta yuklanmoqda</p>
          <p className="mt-2 text-sm text-slate-300">
            Qurilmangizda WebGL konteksti vaqtincha to‘xtadi. Sahifani yangilab ko‘ring.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full select-none">
      <div
        ref={containerRef}
        className="h-full w-full cursor-grab active:cursor-grabbing"
        aria-label="AGENT AI Virtual Office 3D sahna"
      />

      {/* Camera mode toggle (WASD ↔ Orbit) — absolute + translucent solid surface (no WebGL blur stall) */}
      {!paused && (
        <div className="absolute left-1/2 top-4 z-20 hidden -translate-x-1/2 items-center gap-2 rounded-full border border-white/15 bg-slate-950/82 px-2.5 py-1 text-[11px] font-medium tracking-wide text-slate-200/95 md:flex">
          <div className="flex items-center rounded-full bg-white/10 p-0.5">
            <button
              type="button"
              onClick={() => setCameraMode('fps')}
              className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold transition ${
                cameraMode === 'fps' ? 'bg-blue-500 text-white shadow' : 'text-slate-300 hover:text-white'
              }`}
            >
              WASD
            </button>
            <button
              type="button"
              onClick={() => setCameraMode('orbit')}
              className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold transition ${
                cameraMode === 'orbit' ? 'bg-blue-500 text-white shadow' : 'text-slate-300 hover:text-white'
              }`}
            >
              Orbit
            </button>
          </div>
          <span className="pointer-events-none text-white/30">·</span>
          <span className="pointer-events-none">
            {cameraMode === 'fps'
              ? 'WASD yurish · Sichqoncha qarash · Bosish chat · R reset'
              : 'Sudrab aylantirish · G‘ildirak zoom · Bosish chat'}
          </span>
        </div>
      )}

      {/* One-time non-blocking loading indicator: strictly shown on first uncached load only */}
      {!paused && loadProgress.showIndicator && loadProgress.loaded < loadProgress.total && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute left-1/2 top-14 z-20 flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-sky-400/30 bg-slate-950/88 px-4 py-1.5 text-[11.5px] font-medium text-sky-100 shadow-lg"
        >
          <span className="h-2.5 w-2.5 animate-spin rounded-full border-2 border-sky-300/30 border-t-sky-400" />
          <span>3D agentlar yuklanmoqda</span>
          <span className="tabular-nums text-sky-300">
            {loadProgress.loaded}/{loadProgress.total}
          </span>
          <span className="h-1 w-14 overflow-hidden rounded-full bg-white/10">
            <span
              className="block h-full rounded-full bg-sky-400 transition-all duration-300"
              style={{
                width: `${Math.round((loadProgress.loaded / Math.max(loadProgress.total, 1)) * 100)}%`,
              }}
            />
          </span>
        </div>
      )}
    </div>
  );
};

export const VirtualOffice3D = React.memo(VirtualOffice3DInner);
