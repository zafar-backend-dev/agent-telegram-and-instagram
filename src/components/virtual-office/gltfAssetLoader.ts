import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';

export interface RigBones {
  hips: THREE.Object3D | null;
  spine: THREE.Object3D | null;
  spine1: THREE.Object3D | null;
  spine2: THREE.Object3D | null;
  neck: THREE.Object3D | null;
  head: THREE.Object3D | null;
  jaw: THREE.Object3D | null;
  leftEye: THREE.Object3D | null;
  rightEye: THREE.Object3D | null;
  leftShoulder: THREE.Object3D | null;
  leftArm: THREE.Object3D | null;
  leftForeArm: THREE.Object3D | null;
  leftHand: THREE.Object3D | null;
  rightShoulder: THREE.Object3D | null;
  rightArm: THREE.Object3D | null;
  rightForeArm: THREE.Object3D | null;
  rightHand: THREE.Object3D | null;
  leftUpLeg: THREE.Object3D | null;
  leftLeg: THREE.Object3D | null;
  rightUpLeg: THREE.Object3D | null;
  rightLeg: THREE.Object3D | null;
}

export interface LoadedAgentModel {
  group: THREE.Group;
  mixer: THREE.AnimationMixer | null;
  actions: Map<string, THREE.AnimationAction>;
  bones: RigBones;
  /** Initial rest quaternions captured before any animation mixer tick to prevent overlay drift */
  restQuats: Partial<Record<keyof RigBones, THREE.Quaternion>>;
  /** Standing world-space Y of Hips bone after normalization to targetHeight */
  standingHipY: number;
  /** Approximate lower-leg (knee to sole) vertical drop in meters */
  lowerLegHeight: number;
  dispose: () => void;
}

const DRACO_DECODER_PATH = '/draco/';

export const DEFAULT_AGENT_MODEL_PRELOAD_LIST: ReadonlyArray<{ url: string; targetHeight: number }> = [
  { url: '/agents/agent-javlon.fbx', targetHeight: 1.76 },
  { url: '/agents/agent-madina.glb', targetHeight: 1.71 },
  { url: '/agents/agent-sardor.glb', targetHeight: 1.76 },
  { url: '/agents/agent-aziz.glb', targetHeight: 1.75 },
];

interface CachedModelTemplate {
  rawRoot: THREE.Group;
  animations: THREE.AnimationClip[];
  standingHipY: number;
  lowerLegHeight: number;
}

// Persistent module-level global store: survives React unmount/remount & route navigation!
const modelTemplateCache = new Map<string, CachedModelTemplate>();
const modelInflightCache = new Map<string, Promise<CachedModelTemplate>>();

// Persistent IndexedDB + Cache API stores: survive full page reloads so the 4 models are fetched once!
const IDB_NAME = 'agent_vo_models_db_v1';
const IDB_STORE = 'models';
const CACHE_API_NAME = 'agent-vo-models-v1';
const PERSISTED_FLAG_KEY = 'agent_vo_models_persisted_v1';

let openDbPromise: Promise<IDBDatabase | null> | null = null;

function openModelsDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (openDbPromise) return openDbPromise;
  openDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        openDbPromise = null;
        resolve(null);
      };
    } catch {
      openDbPromise = null;
      resolve(null);
    }
  });
  return openDbPromise;
}

async function readModelFromIdb(key: string): Promise<ArrayBuffer | null> {
  try {
    const db = await openModelsDb();
    if (!db) return null;
    return await new Promise<ArrayBuffer | null>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const getReq = tx.objectStore(IDB_STORE).get(key);
        getReq.onsuccess = () => {
          const val = getReq.result;
          resolve(val instanceof ArrayBuffer && val.byteLength > 0 ? val : null);
        };
        getReq.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  } catch {
    return null;
  }
}

async function writeModelToIdb(key: string, buffer: ArrayBuffer): Promise<void> {
  try {
    const db = await openModelsDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(buffer, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  } catch {
    // Silently ignore IndexedDB quota/privacy errors
  }
}

async function readModelFromCacheApi(key: string): Promise<ArrayBuffer | null> {
  try {
    if (typeof caches === 'undefined') return null;
    const cache = await caches.open(CACHE_API_NAME);
    const match = await cache.match(key);
    if (!match || !match.ok) return null;
    const buf = await match.arrayBuffer();
    return buf.byteLength > 0 ? buf : null;
  } catch {
    return null;
  }
}

async function writeModelToCacheApi(key: string, buffer: ArrayBuffer): Promise<void> {
  try {
    if (typeof caches === 'undefined') return;
    const cache = await caches.open(CACHE_API_NAME);
    const response = new Response(buffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
    await cache.put(key, response);
  } catch {
    // Silently ignore Cache API quota/privacy errors
  }
}

const persistedUrlSet = new Set<string>();

function readPersistedFlagSet(): Set<string> {
  const out = new Set<string>(persistedUrlSet);
  try {
    const raw = window.localStorage.getItem(PERSISTED_FLAG_KEY);
    if (!raw) return out;
    const arr = JSON.parse(raw) as unknown;
    if (Array.isArray(arr)) {
      arr.forEach((item) => {
        if (typeof item === 'string' && item) out.add(item);
      });
    }
  } catch {
    // ignore storage errors
  }
  return out;
}

function markModelUrlPersisted(cleanUrl: string): void {
  persistedUrlSet.add(cleanUrl);
  try {
    const existing = readPersistedFlagSet();
    existing.add(cleanUrl);
    window.localStorage.setItem(PERSISTED_FLAG_KEY, JSON.stringify([...existing]));
  } catch {
    // ignore storage errors
  }
}

/** Returns true if the normalized URL is known to be persisted in IndexedDB / Cache API from an earlier visit. */
export function isAgentModelPersisted(url: string): boolean {
  const normalized = normalizeAgentModelUrl(url);
  if (!isSafeModelUrl(normalized)) return false;
  return readPersistedFlagSet().has(normalized);
}

/** Always map known agent model URLs (legacy /models/ or GitHub links) to fast local /agents/ files. */
export function normalizeAgentModelUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const match = trimmed.match(/(agent-(?:javlon\.fbx|madina\.glb|sardor\.glb|aziz\.glb))(?:[?#].*)?$/i);
  if (match && match[1]) {
    return `/agents/${match[1].toLowerCase()}`;
  }
  return trimmed;
}

function getCacheKey(url: string, targetHeight: number): string {
  return `${normalizeAgentModelUrl(url)}::${targetHeight.toFixed(2)}`;
}

/** Returns true if the normalized FBX/GLB template is already loaded in memory cache. */
export function isAgentModelCached(url: string, targetHeight = 1.75): boolean {
  const normalized = normalizeAgentModelUrl(url);
  if (!isSafeModelUrl(normalized)) return false;
  return modelTemplateCache.has(getCacheKey(normalized, targetHeight));
}

/** Returns true if every default agent model is either in memory or persisted on disk (IDB / Cache API). */
export function areAllAgentModelsWarm(
  entries: ReadonlyArray<{ url: string; targetHeight?: number }> = DEFAULT_AGENT_MODEL_PRELOAD_LIST
): boolean {
  if (entries.length === 0) return true;
  return entries.every(({ url, targetHeight = 1.75 }) => {
    const norm = normalizeAgentModelUrl(url);
    return isAgentModelCached(norm, targetHeight) || isAgentModelPersisted(norm);
  });
}

let sharedDracoLoader: DRACOLoader | null = null;
let sharedGltfLoader: GLTFLoader | null = null;
let sharedFbxLoader: FBXLoader | null = null;

function getGltfLoader(): GLTFLoader {
  if (!sharedGltfLoader) {
    sharedDracoLoader = new DRACOLoader();
    sharedDracoLoader.setDecoderPath(DRACO_DECODER_PATH);
    sharedDracoLoader.preload();

    sharedGltfLoader = new GLTFLoader();
    sharedGltfLoader.setDRACOLoader(sharedDracoLoader);
    sharedGltfLoader.setMeshoptDecoder(MeshoptDecoder);
  }
  return sharedGltfLoader;
}

function getFbxLoader(): FBXLoader {
  if (!sharedFbxLoader) {
    sharedFbxLoader = new FBXLoader();
  }
  return sharedFbxLoader;
}

function isSafeModelUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function normalizeBoneName(raw: string): string {
  return raw
    .replace(/^mixamorig\d*:?/i, '')
    .replace(/^Armature\|/i, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toLowerCase();
}

function collectRigBones(root: THREE.Object3D): RigBones {
  const map = new Map<string, THREE.Object3D>();
  root.traverse((obj) => {
    const key = normalizeBoneName(obj.name);
    if (key && !map.has(key)) {
      map.set(key, obj);
    }
  });

  const pick = (...names: string[]) => {
    for (const n of names) {
      const found = map.get(normalizeBoneName(n));
      if (found) return found;
    }
    return null;
  };

  return {
    hips: pick('Hips'),
    spine: pick('Spine'),
    spine1: pick('Spine1'),
    spine2: pick('Spine2'),
    neck: pick('Neck'),
    head: pick('Head'),
    jaw: pick('Jaw'),
    leftEye: pick('LeftEye'),
    rightEye: pick('RightEye'),
    leftShoulder: pick('LeftShoulder'),
    leftArm: pick('LeftArm', 'LeftUpperArm'),
    leftForeArm: pick('LeftForeArm', 'LeftLowerArm'),
    leftHand: pick('LeftHand'),
    rightShoulder: pick('RightShoulder'),
    rightArm: pick('RightArm', 'RightUpperArm'),
    rightForeArm: pick('RightForeArm', 'RightLowerArm'),
    rightHand: pick('RightHand'),
    leftUpLeg: pick('LeftUpLeg', 'LeftThigh'),
    leftLeg: pick('LeftLeg', 'LeftShin', 'LeftKnee'),
    rightUpLeg: pick('RightUpLeg', 'RightThigh'),
    rightLeg: pick('RightLeg', 'RightShin', 'RightKnee'),
  };
}

/**
 * Refines loaded FBX/GLB materials for photorealistic office rendering:
 * - Natural matte skin (no plastic specular shine)
 * - Glossy realistic eyes
 * - Clean alpha blending/cutout on eyebrows, eyelashes, hair, and skin detail overlays
 * - Balanced HDRI/PMREM envMap reflections
 */
function refineAgentMaterials(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false; // Prevent skeletal animation bounds culling

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const updatedMats = mats.map((m) => {
      if (!m) return m;
      const mat = m as THREE.MeshStandardMaterial;
      const name = (mat.name || '').toLowerCase();

      if ('envMapIntensity' in mat) {
        mat.envMapIntensity = 0.45;
      }

      // Natural matte human skin (eliminates waxy/plastic look & reduces shader cost)
      if (/(skin|face|body|head|neck|hand)/.test(name) && !/detail/.test(name)) {
        if ('roughness' in mat) mat.roughness = Math.max(mat.roughness ?? 0.68, 0.72);
        if ('metalness' in mat) mat.metalness = 0.0;
        if ('envMapIntensity' in mat) mat.envMapIntensity = 0.35;
      } else if (/skin\s*detail/.test(name)) {
        mat.transparent = true;
        mat.depthWrite = false;
        mat.polygonOffset = true;
        mat.polygonOffsetFactor = -1;
        if ('roughness' in mat) mat.roughness = 0.8;
      } else if (/(eye(?!brow|lash)|cornea)/.test(name)) {
        if ('roughness' in mat) mat.roughness = 0.14;
        if ('metalness' in mat) mat.metalness = 0.05;
        if ('envMapIntensity' in mat) mat.envMapIntensity = 0.8;
      } else if (/(eyelash|eyebrow|hair)/.test(name)) {
        mat.side = THREE.DoubleSide;
        if (mat.map) {
          mat.transparent = true;
          mat.alphaTest = /hair/.test(name) ? 0.25 : 0.15;
          mat.depthWrite = /hair/.test(name);
        }
        if ('roughness' in mat) mat.roughness = Math.max(mat.roughness ?? 0.65, 0.68);
        if ('metalness' in mat) mat.metalness = 0.02;
      } else if (/(suit|trouser|blouse|jacket|shirt|cloth|fabric|tie|sweater|coat)/.test(name)) {
        if ('roughness' in mat) mat.roughness = Math.max(mat.roughness ?? 0.74, 0.78);
        if ('metalness' in mat) mat.metalness = 0.0;
        if ('envMapIntensity' in mat) mat.envMapIntensity = 0.35;
      } else if (/(shoe|boot|leather)/.test(name)) {
        if ('roughness' in mat) mat.roughness = 0.42;
        if ('metalness' in mat) mat.metalness = 0.08;
      } else if (/(crease|detail)/.test(name)) {
        mat.transparent = true;
        mat.depthWrite = false;
      } else if (/(teeth|tongue|mouth)/.test(name)) {
        if ('roughness' in mat) mat.roughness = 0.4;
      }

      // Ensure proper sRGB color space with lightweight anisotropy
      if (mat.map) {
        mat.map.colorSpace = THREE.SRGBColorSpace;
        mat.map.anisotropy = 1;
      }
      // Avoid FBX specular/shininess blowing out into white plastic
      if ('isMeshPhongMaterial' in m && (m as THREE.MeshPhongMaterial).isMeshPhongMaterial) {
        const phong = m as THREE.MeshPhongMaterial;
        phong.shininess = Math.min(phong.shininess ?? 16, 14);
      }

      mat.needsUpdate = true;
      return mat;
    });

    mesh.material = Array.isArray(mesh.material) ? updatedMats : updatedMats[0];
  });
}

function buildCachedTemplate(
  rawRoot: THREE.Group,
  animations: THREE.AnimationClip[],
  targetHeight: number
): CachedModelTemplate {
  rawRoot.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rawRoot);
  const size = new THREE.Vector3();
  box.getSize(size);

  const scale = size.y > 0.05 ? targetHeight / size.y : 1;
  rawRoot.scale.multiplyScalar(scale);

  rawRoot.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(rawRoot);
  const center = new THREE.Vector3();
  scaledBox.getCenter(center);

  rawRoot.position.x -= center.x;
  rawRoot.position.z -= center.z;
  rawRoot.position.y -= scaledBox.min.y;

  refineAgentMaterials(rawRoot);
  const bones = collectRigBones(rawRoot);

  // Measure actual normalized standing Hips height & lower-leg drop for exact chair seating
  rawRoot.updateMatrixWorld(true);
  const tmpPos = new THREE.Vector3();
  let standingHipY = targetHeight * 0.54;
  let lowerLegHeight = targetHeight * 0.28;
  if (bones.hips) {
    bones.hips.getWorldPosition(tmpPos);
    if (tmpPos.y > 0.3 && tmpPos.y < targetHeight * 0.75) {
      standingHipY = tmpPos.y;
    }
  }
  if (bones.leftLeg) {
    bones.leftLeg.getWorldPosition(tmpPos);
    if (tmpPos.y > 0.12 && tmpPos.y < standingHipY) {
      lowerLegHeight = tmpPos.y;
    }
  }

  return { rawRoot, animations, standingHipY, lowerLegHeight };
}

function instantiateFromTemplate(template: CachedModelTemplate): LoadedAgentModel {
  // Wrap a fresh SkeletonUtils clone so geometries/textures/materials stay shared in cache,
  // while each mounted scene owns independent bones and its own AnimationMixer!
  const clonedRoot = cloneSkeleton(template.rawRoot) as THREE.Group;
  const holder = new THREE.Group();
  holder.add(clonedRoot);

  const bones = collectRigBones(clonedRoot);
  const restQuats: Partial<Record<keyof RigBones, THREE.Quaternion>> = {};
  (Object.keys(bones) as Array<keyof RigBones>).forEach((key) => {
    const bone = bones[key];
    if (bone) restQuats[key] = bone.quaternion.clone();
  });

  let mixer: THREE.AnimationMixer | null = null;
  const actions = new Map<string, THREE.AnimationAction>();
  if (template.animations && template.animations.length > 0) {
    mixer = new THREE.AnimationMixer(clonedRoot);
    template.animations.forEach((clip) => {
      const action = mixer!.clipAction(clip);
      actions.set(clip.name.toLowerCase(), action);
    });
  }

  const dispose = () => {
    // Only stop & detach this instance's mixer — NEVER destroy cached shared GPU assets!
    if (mixer) {
      mixer.stopAllAction();
      mixer.uncacheRoot(clonedRoot);
    }
    holder.clear();
  };

  return {
    group: holder,
    mixer,
    actions,
    bones,
    restQuats,
    standingHipY: template.standingHipY,
    lowerLegHeight: template.lowerLegHeight,
    dispose,
  };
}

function fetchModelTemplate(url: string, targetHeight = 1.75): Promise<CachedModelTemplate> {
  const cleanUrl = normalizeAgentModelUrl(url);
  if (!isSafeModelUrl(cleanUrl)) {
    return Promise.reject(new Error(`Invalid model URL: ${url}`));
  }

  const key = getCacheKey(cleanUrl, targetHeight);

  const cached = modelTemplateCache.get(key);
  if (cached) return Promise.resolve(cached);

  const inflight = modelInflightCache.get(key);
  if (inflight) return inflight;

  const isFbx = /\.fbx(\?|#|$)/i.test(cleanUrl);
  const resourcePath = cleanUrl.slice(0, cleanUrl.lastIndexOf('/') + 1);

  const parseArrayBuffer = (buffer: ArrayBuffer): Promise<CachedModelTemplate> =>
    new Promise<CachedModelTemplate>((resolve, reject) => {
      try {
        if (isFbx) {
          const fbx = getFbxLoader().parse(buffer, resourcePath);
          resolve(buildCachedTemplate(fbx, fbx.animations || [], targetHeight));
          return;
        }
        getGltfLoader().parse(
          buffer,
          resourcePath,
          (gltf) => {
            try {
              resolve(buildCachedTemplate(gltf.scene, gltf.animations || [], targetHeight));
            } catch (err) {
              reject(err);
            }
          },
          (err) => reject(err)
        );
      } catch (err) {
        reject(err);
      }
    });

  const promise = (async () => {
    try {
      // 1) Try persistent IndexedDB first, then Cache API fallback (both survive full reloads!)
      let buffer = await readModelFromIdb(cleanUrl);
      if (!buffer) {
        buffer = await readModelFromCacheApi(cleanUrl);
        if (buffer) {
          void writeModelToIdb(cleanUrl, buffer.slice(0));
        }
      }
      if (!buffer) {
        const resp = await fetch(cleanUrl, { cache: 'force-cache' });
        if (!resp.ok) {
          throw new Error(`Failed to fetch model ${cleanUrl}: ${resp.status}`);
        }
        buffer = await resp.arrayBuffer();
        // Persist copies into BOTH IndexedDB and Cache API asynchronously without blocking render
        void Promise.all([
          writeModelToIdb(cleanUrl, buffer.slice(0)),
          writeModelToCacheApi(cleanUrl, buffer.slice(0)),
        ]).then(() => markModelUrlPersisted(cleanUrl));
      } else {
        markModelUrlPersisted(cleanUrl);
      }
      const tpl = await parseArrayBuffer(buffer);
      modelTemplateCache.set(key, tpl);
      return tpl;
    } finally {
      modelInflightCache.delete(key);
    }
  })();

  modelInflightCache.set(key, promise);
  return promise;
}

/**
 * Loads a real 3D human character model using FBXLoader (.fbx) or GLTFLoader (Meshopt + Draco + WebP).
 * Backed by a persistent global memory cache + IndexedDB + Cache API so models load once and reuse instantly.
 */
export function loadAgentModel(url: string, targetHeight = 1.75): Promise<LoadedAgentModel> {
  const key = getCacheKey(url, targetHeight);
  const cached = modelTemplateCache.get(key);
  if (cached) {
    return Promise.resolve(instantiateFromTemplate(cached));
  }
  return fetchModelTemplate(url, targetHeight).then((tpl) => instantiateFromTemplate(tpl));
}

let preloadRunning = false;

/**
 * Idempotently preloads all agent 3D models sequentially in the background so heavy FBX/GLB
 * parsing never freezes the UI thread on initial load.
 */
export function preloadAgentModels(
  entries: ReadonlyArray<{ url: string; targetHeight?: number }> = DEFAULT_AGENT_MODEL_PRELOAD_LIST
): void {
  if (preloadRunning) return;
  const queue = entries.filter(({ url, targetHeight = 1.75 }) => {
    if (!isSafeModelUrl(url)) return false;
    const key = getCacheKey(url, targetHeight);
    return !modelTemplateCache.has(key) && !modelInflightCache.has(key);
  });
  if (queue.length === 0) return;

  preloadRunning = true;
  void (async () => {
    try {
      for (const { url, targetHeight = 1.75 } of queue) {
        const key = getCacheKey(url, targetHeight);
        if (modelTemplateCache.has(key) || modelInflightCache.has(key)) continue;
        try {
          await fetchModelTemplate(url, targetHeight);
        } catch {
          // Ignore background preload failures; UI will retry cleanly when entering /agent-chat
        }
        // Yield to main thread between heavy parses so UI stays silky responsive
        await new Promise<void>((resolve) => window.setTimeout(resolve, 120));
      }
    } finally {
      preloadRunning = false;
    }
  })();
}

/** Finds a matching animation clip action by fuzzy keyword list (e.g., ['idle'], ['walk'], ['type']) */
export function findAnimationAction(
  actions: Map<string, THREE.AnimationAction>,
  keywords: string[]
): THREE.AnimationAction | null {
  for (const kw of keywords) {
    const k = kw.toLowerCase();
    for (const [name, action] of actions.entries()) {
      if (name === k || name.includes(k)) return action;
    }
  }
  return null;
}

/** Restores captured rest quaternions before mixer.update(dt) so untracked bones never accumulate drift */
export function restoreRigRestQuats(
  bones: RigBones | null,
  restQuats: Partial<Record<keyof RigBones, THREE.Quaternion>>
): void {
  if (!bones) return;
  (Object.keys(restQuats) as Array<keyof RigBones>).forEach((key) => {
    const bone = bones[key];
    const q = restQuats[key];
    if (bone && q) bone.quaternion.copy(q);
  });
}

/** Applies a smooth incremental rotation to a rigged bone around a world-space axis (works across FBX & GLB!) */
const _parentQuat = new THREE.Quaternion();
const _invParentQuat = new THREE.Quaternion();
const _worldDelta = new THREE.Quaternion();
const _localDelta = new THREE.Quaternion();
const _axisScratch = new THREE.Vector3();

export function applyWorldAxisBoneDelta(
  bone: THREE.Object3D | null,
  worldAxis: [number, number, number],
  angle: number,
  rootWorldQuat: THREE.Quaternion,
  refreshHierarchy = false
): void {
  if (!bone || Math.abs(angle) < 0.0001) return;
  if (refreshHierarchy && bone.parent) {
    bone.parent.updateMatrixWorld(true);
  }
  _axisScratch.set(worldAxis[0], worldAxis[1], worldAxis[2]).applyQuaternion(rootWorldQuat).normalize();
  _worldDelta.setFromAxisAngle(_axisScratch, angle);
  if (bone.parent) {
    bone.parent.getWorldQuaternion(_parentQuat);
    _invParentQuat.copy(_parentQuat).invert();
    _localDelta.copy(_invParentQuat).multiply(_worldDelta).multiply(_parentQuat);
    bone.quaternion.premultiply(_localDelta);
    if (refreshHierarchy) {
      bone.updateMatrixWorld(true);
    }
  } else {
    bone.quaternion.premultiply(_worldDelta);
  }
}

/**
 * Generates an HDRI-equivalent PMREM environment texture matching the actual sunset AGENT office:
 * warm golden-amber panoramic windows (-X), electric blue marble wall glow (-Z),
 * overhead warm LED rings (+Y), and cool twilight sky/fill (+X/+Z).
 */
export function createSunsetOfficeEnvironment(renderer: THREE.WebGLRenderer): {
  texture: THREE.Texture;
  dispose: () => void;
} {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x131b30);

  const addPanel = (
    w: number,
    h: number,
    color: number,
    intensity: number,
    pos: [number, number, number],
    rot: [number, number, number]
  ) => {
    const col = new THREE.Color(color).multiplyScalar(intensity);
    const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    envScene.add(mesh);
  };

  addPanel(14, 5.5, 0xffb36c, 3.4, [-9, 2.2, 0], [0, Math.PI / 2, 0]);
  addPanel(14, 2.6, 0x9b89d9, 1.9, [-9, 6.2, 0], [0, Math.PI / 2, 0]);
  addPanel(10, 4.5, 0x2f6df6, 2.4, [1.5, 2.2, -8.5], [0, 0, 0]);
  addPanel(5, 1.6, 0x93c5fd, 3.2, [1.5, 2.8, -8.2], [0, 0, 0]);
  addPanel(3.5, 4.5, 0xffcf94, 2.8, [-4.5, 2.2, -8.3], [0, 0.2, 0]);
  addPanel(14, 6.5, 0x6ba8ff, 1.8, [9, 3.2, 0], [0, -Math.PI / 2, 0]);
  addPanel(7, 4.0, 0x8b5cf6, 1.4, [8.8, 1.8, -4], [0, -Math.PI / 2, 0]);

  const ringMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xfff4e6).multiplyScalar(2.6),
    side: THREE.DoubleSide,
  });
  const outerRing = new THREE.Mesh(new THREE.RingGeometry(2.8, 3.15, 36), ringMat);
  outerRing.position.set(0, 7.2, 0);
  outerRing.rotation.x = Math.PI / 2;
  envScene.add(outerRing);

  const innerRing = new THREE.Mesh(new THREE.RingGeometry(1.4, 1.68, 32), ringMat);
  innerRing.position.set(0, 7.2, 0);
  innerRing.rotation.x = Math.PI / 2;
  envScene.add(innerRing);

  addPanel(20, 20, 0x1e2538, 0.7, [0, -4.5, 0], [-Math.PI / 2, 0, 0]);

  const rt = pmrem.fromScene(envScene, 0.035);

  envScene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
    else mesh.material.dispose();
  });
  pmrem.dispose();

  return {
    texture: rt.texture,
    dispose: () => rt.dispose(),
  };
}
