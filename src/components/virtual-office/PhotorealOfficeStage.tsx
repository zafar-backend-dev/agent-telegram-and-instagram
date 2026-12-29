import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Eye } from 'lucide-react';
import hubOfficeImg from '../../assets/images/ue5_office_hub_1798549984059.jpg';
import focusJavlonImg from '../../assets/images/ue5_focus_javlon_1798549986153.jpg';
import focusSardorImg from '../../assets/images/ue5_focus_sardor_1798549986891.jpg';
import focusMadinaImg from '../../assets/images/ue5_focus_madina_1798549987125.jpg';
import focusAzizImg from '../../assets/images/ue5_focus_aziz_1798549986291.jpg';
import type { VirtualEmployee } from './types';

export interface PhotorealOfficeStageProps {
  employees: VirtualEmployee[];
  activeEmployeeId: string | null;
  focusedView: boolean;
  isListening: boolean;
  isSpeaking: boolean;
  speakingLevel: number;
  officeActive: boolean;
  resetCameraSignal: number;
  colleaguePair: { fromId: string; toId: string; at: number } | null;
  onSelectEmployee: (employeeId: string) => void;
  onReturnToHub: () => void;
}

const FOCUS_PLATES: Record<string, string> = {
  javlon: focusJavlonImg,
  sardor: focusSardorImg,
  madina: focusMadinaImg,
  aziz: focusAzizImg,
};

// Calibrated 16:9 spatial positions matching the 4 real employees inside ue5_office_hub
const HUB_HOTSPOTS: Record<string, { xPct: number; yPct: number; headYPct: number }> = {
  sardor: { xPct: 26, yPct: 58, headYPct: 45 },
  madina: { xPct: 45, yPct: 48, headYPct: 41 },
  javlon: { xPct: 65.5, yPct: 57, headYPct: 45 },
  aziz: { xPct: 80.5, yPct: 50, headYPct: 44 },
};

interface DustMote {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  alpha: number;
  warm: boolean;
}

export const PhotorealOfficeStage: React.FC<PhotorealOfficeStageProps> = ({
  employees,
  activeEmployeeId,
  focusedView,
  isListening,
  isSpeaking,
  speakingLevel,
  officeActive,
  resetCameraSignal,
  colleaguePair,
  onSelectEmployee,
  onReturnToHub,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // First-person 24mm parallax & drag camera offsets
  const targetCamRef = useRef({ rx: 0, ry: 0, tx: 0, ty: 0, zoom: 1.07 });
  const currentCamRef = useRef({ rx: 0, ry: 0, tx: 0, ty: 0, zoom: 1.07 });
  const dragRef = useRef({ active: false, lastX: 0, lastY: 0, moved: false });
  const [camTransform, setCamTransform] = useState(
    'perspective(1400px) rotateX(0deg) rotateY(0deg) translate3d(0px,0px,0px) scale(1.07)'
  );
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [beamVisible, setBeamVisible] = useState(false);

  // Preload all 5 photorealistic UE5 plates so focus transitions feel instant & cinematic
  useEffect(() => {
    [hubOfficeImg, focusJavlonImg, focusSardorImg, focusMadinaImg, focusAzizImg].forEach((src) => {
      const img = new Image();
      img.src = src;
    });
  }, []);

  // Reset camera signal
  useEffect(() => {
    targetCamRef.current = { rx: 0, ry: 0, tx: 0, ty: 0, zoom: focusedView ? 1.05 : 1.07 };
  }, [resetCameraSignal, focusedView]);

  // Brief electric-blue colleague communication beam when employees talk
  useEffect(() => {
    if (!colleaguePair) return;
    setBeamVisible(true);
    const t = window.setTimeout(() => setBeamVisible(false), 4200);
    return () => window.clearTimeout(t);
  }, [colleaguePair]);

  // Smooth first-person breathing & parallax camera loop
  useEffect(() => {
    let raf = 0;
    const start = performance.now();

    const loop = (now: number) => {
      const t = (now - start) * 0.001;
      const cur = currentCamRef.current;
      const tgt = targetCamRef.current;

      // Subtle living breathing sway
      const breathX = officeActive ? Math.sin(t * 0.55) * 3.5 : 0;
      const breathY = officeActive ? Math.cos(t * 0.42) * 2.5 : 0;
      const breathZoom = officeActive ? Math.sin(t * 0.35) * 0.004 : 0;

      cur.rx += (tgt.rx - cur.rx) * 0.075;
      cur.ry += (tgt.ry - cur.ry) * 0.075;
      cur.tx += (tgt.tx + breathX - cur.tx) * 0.07;
      cur.ty += (tgt.ty + breathY - cur.ty) * 0.07;
      cur.zoom += (tgt.zoom + breathZoom - cur.zoom) * 0.06;

      setCamTransform(
        `perspective(1400px) rotateX(${cur.rx.toFixed(2)}deg) rotateY(${cur.ry.toFixed(2)}deg) translate3d(${cur.tx.toFixed(1)}px,${cur.ty.toFixed(1)}px,0px) scale(${cur.zoom.toFixed(3)})`
      );
      raf = window.requestAnimationFrame(loop);
    };

    raf = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(raf);
  }, [officeActive]);

  // Subtle volumetric sunset dust motes + soft window light shafts (lightweight 2D canvas)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let w = (canvas.width = canvas.clientWidth || 1280);
    let h = (canvas.height = canvas.clientHeight || 720);

    let resizeRaf = 0;
    const resize = () => {
      if (resizeRaf) window.cancelAnimationFrame(resizeRaf);
      resizeRaf = window.requestAnimationFrame(() => {
        resizeRaf = 0;
        if (!canvas) return;
        const nw = canvas.clientWidth || 1280;
        const nh = canvas.clientHeight || 720;
        if (nw === w && nh === h) return;
        w = canvas.width = nw;
        h = canvas.height = nh;
      });
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const motes: DustMote[] = Array.from({ length: 38 }, (_, i) => ({
      x: ((i * 97) % 1000) / 1000,
      y: ((i * 173) % 1000) / 1000,
      r: 1.0 + (i % 4) * 0.55,
      vx: 0.00018 + (i % 5) * 0.00008,
      vy: -0.00014 - (i % 3) * 0.00006,
      alpha: 0.14 + (i % 5) * 0.07,
      warm: i % 3 !== 0,
    }));

    const draw = () => {
      ctx.clearRect(0, 0, w, h);

      // Soft golden-hour volumetric god-ray shafts slanting from the left panoramic windows
      const rayGrad = ctx.createLinearGradient(0, h * 0.1, w * 0.62, h * 0.85);
      rayGrad.addColorStop(0, 'rgba(255, 204, 138, 0.10)');
      rayGrad.addColorStop(0.45, 'rgba(255, 190, 120, 0.035)');
      rayGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = rayGrad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(w * 0.34, 0);
      ctx.lineTo(w * 0.68, h);
      ctx.lineTo(w * 0.14, h);
      ctx.closePath();
      ctx.fill();

      // Floating dust motes catching sunlight & neon blue glow
      for (const m of motes) {
        m.x += m.vx;
        m.y += m.vy;
        if (m.x > 1.02) m.x = -0.02;
        if (m.y < -0.02) m.y = 1.02;
        ctx.fillStyle = m.warm
          ? `rgba(255, 226, 178, ${m.alpha})`
          : `rgba(125, 211, 252, ${m.alpha * 0.9})`;
        ctx.beginPath();
        ctx.arc(m.x * w, m.y * h, m.r, 0, Math.PI * 2);
        ctx.fill();
      }

      raf = window.requestAnimationFrame(draw);
    };
    raf = window.requestAnimationFrame(draw);

    return () => {
      window.cancelAnimationFrame(raf);
      if (resizeRaf) window.cancelAnimationFrame(resizeRaf);
      ro.disconnect();
    };
  }, []);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.lastX;
      const dy = e.clientY - dragRef.current.lastY;
      dragRef.current.lastX = e.clientX;
      dragRef.current.lastY = e.clientY;
      if (Math.abs(dx) + Math.abs(dy) > 2) dragRef.current.moved = true;
      targetCamRef.current.tx = Math.max(-46, Math.min(46, targetCamRef.current.tx + dx * 0.55));
      targetCamRef.current.ty = Math.max(-28, Math.min(28, targetCamRef.current.ty + dy * 0.55));
      return;
    }

    targetCamRef.current.ry = nx * -2.6;
    targetCamRef.current.rx = ny * 1.9;
    targetCamRef.current.tx = nx * -20;
    targetCamRef.current.ty = ny * -12;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const next = targetCamRef.current.zoom - e.deltaY * 0.0005;
    targetCamRef.current.zoom = Math.max(1.03, Math.min(1.28, next));
  };

  const activeEmp = useMemo(
    () => employees.find((e) => e.id === activeEmployeeId) ?? null,
    [activeEmployeeId, employees]
  );

  const showFocusPlate =
    focusedView && activeEmp && Boolean(FOCUS_PLATES[activeEmp.id]);

  const beamCoords = useMemo(() => {
    if (!beamVisible || !colleaguePair || showFocusPlate) return null;
    const a = HUB_HOTSPOTS[colleaguePair.fromId];
    const b = HUB_HOTSPOTS[colleaguePair.toId];
    if (!a || !b) return null;
    const mx = (a.xPct + b.xPct) / 2;
    const my = Math.min(a.headYPct, b.headYPct) - 10;
    return { a, b, mx, my };
  }, [beamVisible, colleaguePair, showFocusPlate]);

  const auraScale = 1 + (isSpeaking || isListening ? speakingLevel * 0.16 : 0.02);

  return (
    <div
      ref={stageRef}
      onPointerDown={(e) => {
        dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY, moved: false };
      }}
      onPointerMove={handlePointerMove}
      onPointerUp={() => {
        dragRef.current.active = false;
      }}
      onPointerLeave={() => {
        dragRef.current.active = false;
        targetCamRef.current.rx = 0;
        targetCamRef.current.ry = 0;
        targetCamRef.current.tx = 0;
        targetCamRef.current.ty = 0;
      }}
      onWheel={handleWheel}
      className="absolute inset-0 cursor-grab select-none overflow-hidden bg-[#060b18] active:cursor-grabbing"
    >
      {/* Moving 24mm eye-level camera layer */}
      <div
        className="relative h-full w-full will-change-transform"
        style={{ transform: camTransform, transformOrigin: 'center center' }}
      >
        {/* Master UE5 / Octane Render Photorealistic Office Hub */}
        <img
          src={hubOfficeImg}
          alt="AGENT AI Virtual Office"
          draggable={false}
          className={`absolute inset-0 h-full w-full object-cover object-center transition-all duration-700 ${
            showFocusPlate ? 'scale-105 opacity-0 blur-[2px]' : 'scale-100 opacity-100'
          }`}
        />

        {/* Individual MetaHuman Eye-Contact Focus Close-Up Plates */}
        {Object.entries(FOCUS_PLATES).map(([id, src]) => {
          const isCurrent = showFocusPlate && activeEmp?.id === id;
          return (
            <img
              key={id}
              src={src}
              alt={id}
              draggable={false}
              className={`absolute inset-0 h-full w-full object-cover object-center transition-all duration-700 ${
                isCurrent ? 'scale-100 opacity-100' : 'pointer-events-none scale-[1.03] opacity-0'
              }`}
            />
          );
        })}

        {/* Animated subtle colleague communication AR arc on hub view */}
        {beamCoords && (
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            <defs>
              <linearGradient id="voBeamGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.15" />
                <stop offset="50%" stopColor="#60a5fa" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#a78bfa" stopOpacity="0.25" />
              </linearGradient>
            </defs>
            <path
              d={`M ${beamCoords.a.xPct} ${beamCoords.a.headYPct} Q ${beamCoords.mx} ${beamCoords.my} ${beamCoords.b.xPct} ${beamCoords.b.headYPct}`}
              fill="none"
              stroke="url(#voBeamGrad)"
              strokeWidth="0.45"
              strokeDasharray="1.6 1.1"
              className="animate-pulse"
            />
          </svg>
        )}

        {/* Interactive Clickable AR Hotspots over Real Employees (Hub view only) */}
        {!showFocusPlate &&
          employees.map((emp) => {
            const spot = HUB_HOTSPOTS[emp.id];
            if (!spot) return null;
            const isActive = activeEmployeeId === emp.id;
            const isHover = hoveredId === emp.id;
            return (
              <button
                key={emp.id}
                type="button"
                aria-label={`${emp.name} — ${emp.role}`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!dragRef.current.moved) onSelectEmployee(emp.id);
                }}
                onMouseEnter={() => setHoveredId(emp.id)}
                onMouseLeave={() => setHoveredId(null)}
                style={{
                  left: `${spot.xPct}%`,
                  top: `${spot.yPct}%`,
                  transform: 'translate(-50%, -50%)',
                }}
                className="group absolute z-10 flex h-28 w-24 flex-col items-center justify-end focus:outline-none sm:h-36 sm:w-28"
              >
                {/* Speaking / Listening soft holographic halo beneath active employee */}
                {isActive && (isSpeaking || isListening) && (
                  <span
                    className="pointer-events-none absolute top-1/2 left-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full border border-sky-300/70 bg-sky-400/10 shadow-[0_0_28px_rgba(56,189,248,0.6)] transition-transform duration-100"
                    style={{ transform: `translate(-50%, -50%) scale(${auraScale})` }}
                  />
                )}

                {/* Minimal hover / active floating AR nameplate */}
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold backdrop-blur-md transition-all duration-200 ${
                    isActive
                      ? 'border-sky-300/60 bg-[#0d1736]/80 text-white shadow-[0_0_16px_rgba(56,189,248,0.5)] opacity-100'
                      : isHover
                        ? 'border-white/35 bg-[#0d1736]/75 text-white opacity-100'
                        : 'border-white/15 bg-[#0d1736]/45 text-slate-100/90 opacity-0 group-hover:opacity-100'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isActive ? 'bg-sky-400 shadow-[0_0_6px_#38bdf8]' : 'bg-emerald-400'
                    }`}
                  />
                  <span>{emp.name}</span>
                </span>
              </button>
            );
          })}

        {/* Subtle holographic speaking aura ring on focus close-up plate */}
        {showFocusPlate && (isSpeaking || isListening) && (
          <div
            className="pointer-events-none absolute top-[44%] left-1/2 h-64 w-64 -translate-x-1/2 -translate-y-1/2 rounded-full border border-sky-300/35 bg-sky-400/5 shadow-[0_0_70px_rgba(56,189,248,0.28)] transition-transform duration-100"
            style={{ transform: `translate(-50%, -50%) scale(${auraScale})` }}
          />
        )}
      </div>

      {/* Real-time Volumetric God-Rays & Floating Sunset Dust Motes */}
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 z-[2] h-full w-full mix-blend-screen"
        aria-hidden="true"
      />

      {/* Return to full 4-employee office pill when zoomed onto one employee */}
      {showFocusPlate && activeEmp && (
        <div className="pointer-events-auto absolute top-4 left-1/2 z-20 -translate-x-1/2">
          <button
            type="button"
            onClick={onReturnToHub}
            className="inline-flex items-center gap-2 rounded-full border border-blue-200/30 bg-[#0d1633]/75 px-4 py-1.5 text-xs font-semibold text-white backdrop-blur-xl shadow-[0_8px_28px_rgba(0,0,0,0.55)] transition hover:border-sky-300/60 hover:bg-blue-500/25"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-sky-300" />
            <span>Butun ofis</span>
            <span className="h-1 w-1 rounded-full bg-white/40" />
            <span className="inline-flex items-center gap-1 text-sky-200">
              <Eye className="h-3 w-3" />
              {activeEmp.name}
            </span>
          </button>
        </div>
      )}
    </div>
  );
};
