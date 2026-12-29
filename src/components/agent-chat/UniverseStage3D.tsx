import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { AgentPersonaId } from '../../types';
import { type AgentActivityState, UNIVERSE_AGENT_MAP } from './agents';

interface UniverseStage3DProps {
  mode: 'hub' | AgentPersonaId;
  activeState: AgentActivityState;
  className?: string;
}

function detectSoftwareWebGL(): boolean {
  try {
    const test = document.createElement('canvas');
    const gl = test.getContext('webgl2') || test.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    return /swiftshader|llvmpipe|software/i.test(renderer);
  } catch {
    return true;
  }
}

/**
 * Lightweight transparent WebGL particle & hologram shimmer overlay that floats
 * over the photorealistic UE5 virtual office backdrops without obscuring them.
 */
export const UniverseStage3D: React.FC<UniverseStage3DProps> = ({
  mode,
  activeState,
  className = '',
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef({ mode, activeState });

  useEffect(() => {
    stateRef.current = { mode, activeState };
  }, [mode, activeState]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const isSoftware = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftware,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    const width = Math.max(host.clientWidth, 1);
    const height = Math.max(host.clientHeight, 1);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoftware ? 1 : 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.pointerEvents = 'none';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 40);
    camera.position.set(0, 0, 7);

    // Delicate glowing data motes floating through the virtual office
    const count = isSoftware ? 85 : 170;
    const positions = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const cyan = new THREE.Color('#38bdf8');
    const violet = new THREE.Color('#a855f7');
    const tempColor = new THREE.Color();

    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 14;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 7.5;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 5;
      speeds[i] = 0.08 + Math.random() * 0.22;
      tempColor.lerpColors(cyan, violet, Math.random());
      colors[i * 3] = tempColor.r;
      colors[i * 3 + 1] = tempColor.g;
      colors[i * 3 + 2] = tempColor.b;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    // Soft circular glow sprite
    const spriteCanvas = document.createElement('canvas');
    spriteCanvas.width = 64;
    spriteCanvas.height = 64;
    const ctx = spriteCanvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.28, 'rgba(180,235,255,0.75)');
      grad.addColorStop(0.65, 'rgba(139,92,246,0.2)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 64, 64);
    }
    const spriteTex = new THREE.CanvasTexture(spriteCanvas);

    const material = new THREE.PointsMaterial({
      size: 0.14,
      map: spriteTex,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
    });

    const motes = new THREE.Points(geometry, material);
    scene.add(motes);

    // Subtle secondary ambient energy tint ring far behind for hub pulse
    const accentGlowGeo = new THREE.RingGeometry(1.15, 1.55, 64);
    const accentGlowMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const accentRing = new THREE.Mesh(accentGlowGeo, accentGlowMat);
    accentRing.position.set(0, -0.1, -1.5);
    scene.add(accentRing);

    const pointer = { x: 0, y: 0 };
    const onPointerMove = (ev: PointerEvent) => {
      const rect = host.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointer.x = ((ev.clientX - rect.left) / rect.width - 0.5) * 2;
      pointer.y = ((ev.clientY - rect.top) / rect.height - 0.5) * 2;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    let resizeRaf = 0;
    let lastW = Math.max(host.clientWidth, 1);
    let lastH = Math.max(host.clientHeight, 1);
    const onResize = () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        if (!alive || !host) return;
        const w = Math.max(host.clientWidth, 1);
        const h = Math.max(host.clientHeight, 1);
        if (w === lastW && h === lastH) return;
        lastW = w;
        lastH = h;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      });
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(host);

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let alive = true;
    const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
    const accentColor = new THREE.Color('#38bdf8');
    let lastTime = performance.now();

    const tick = (now: number) => {
      if (!alive) return;
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const cur = stateRef.current;
      const agent = cur.mode === 'hub' ? null : UNIVERSE_AGENT_MAP[cur.mode];
      const isActive =
        cur.activeState === 'thinking' ||
        cur.activeState === 'listening' ||
        cur.activeState === 'speaking';

      const speedMult = isActive ? 2.1 : 0.85;
      if (!prefersReduced) {
        for (let i = 0; i < count; i++) {
          let y = posAttr.getY(i) + speeds[i] * dt * speedMult;
          const x = posAttr.getX(i) + Math.sin(now * 0.0005 + i) * dt * 0.08;
          if (y > 4.2) y = -4.2;
          posAttr.setXY(i, x, y);
        }
        posAttr.needsUpdate = true;
      }

      material.opacity = THREE.MathUtils.lerp(
        material.opacity,
        isActive ? 0.88 : 0.52,
        dt * 3
      );

      camera.position.x = THREE.MathUtils.damp(
        camera.position.x,
        pointer.x * 0.25,
        2.4,
        dt
      );
      camera.position.y = THREE.MathUtils.damp(
        camera.position.y,
        -pointer.y * 0.14,
        2.4,
        dt
      );
      camera.lookAt(0, 0, 0);

      // Gentle hub halo breathing around Earth globe area
      if (cur.mode === 'hub') {
        accentColor.set('#38bdf8');
        accentGlowMat.color.copy(accentColor);
        accentGlowMat.opacity = 0.05 + Math.sin(now * 0.0018) * 0.025;
        const s = 1 + Math.sin(now * 0.0012) * 0.05;
        accentRing.scale.set(s, s, 1);
      } else if (agent) {
        accentColor.set(agent.accentHex);
        accentGlowMat.color.copy(accentColor);
        accentGlowMat.opacity = isActive ? 0.08 + Math.sin(now * 0.004) * 0.04 : 0.0;
      }

      renderer.render(scene, camera);

      if (!isSoftware) {
        rafId = requestAnimationFrame(tick);
      } else {
        window.setTimeout(() => {
          if (alive) rafId = requestAnimationFrame(tick);
        }, 65);
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      alive = false;
      cancelAnimationFrame(rafId);
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      ro.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      geometry.dispose();
      material.dispose();
      spriteTex.dispose();
      accentGlowGeo.dispose();
      accentGlowMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={hostRef} className={className} aria-hidden="true" />;
};
