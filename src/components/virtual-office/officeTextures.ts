import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  maxAnisotropy: number,
  repeat?: [number, number],
  srgb = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = maxAnisotropy;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
  }
  tex.needsUpdate = true;
  return tex;
}

/** Dusk/twilight panoramic skyline inspired by the reference office window */
export function createTwilightSkylineTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(1024, 512);

  // Twilight sky gradient (royal indigo zenith -> soft lavender -> warm peach sunset glow)
  const sky = ctx.createLinearGradient(0, 0, 0, 512);
  sky.addColorStop(0.0, '#2a3d7f');
  sky.addColorStop(0.28, '#4f62ad');
  sky.addColorStop(0.55, '#9d8ec8');
  sky.addColorStop(0.75, '#f0b8b8');
  sky.addColorStop(0.89, '#ffd7b0');
  sky.addColorStop(1.0, '#c89bc0');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1024, 512);

  // Soft twilight cloud streaks
  for (let i = 0; i < 16; i++) {
    const cx = (i * 89) % 1024;
    const cy = 65 + (i % 5) * 42;
    const rx = 80 + (i % 4) * 55;
    const ry = 12 + (i % 3) * 8;
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, rx);
    g.addColorStop(0, i % 2 === 0 ? 'rgba(255,220,210,0.28)' : 'rgba(200,205,255,0.2)');
    g.addColorStop(1, 'rgba(255,220,210,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Far atmospheric skyline silhouettes
  ctx.fillStyle = 'rgba(104, 114, 165, 0.55)';
  let x = 0;
  for (let i = 0; i < 34; i++) {
    const bw = 22 + ((i * 19) % 34);
    const bh = 60 + ((i * 53) % 150);
    ctx.fillRect(x, 512 - bh - 48, bw, bh + 48);
    x += bw - 2;
  }

  // Midground glass skyscrapers with glowing warm/cool windows
  const towers = [
    { x: 30, w: 58, h: 210, col: '#4a578a' },
    { x: 96, w: 46, h: 255, col: '#404c7c' },
    { x: 150, w: 72, h: 190, col: '#556192' },
    { x: 232, w: 38, h: 165, col: '#4c5686' },
    { x: 350, w: 54, h: 240, col: '#3d4a7a' },
    { x: 416, w: 68, h: 295, col: '#3a4673' },
    { x: 492, w: 48, h: 205, col: '#515e90' },
    { x: 552, w: 64, h: 265, col: '#384472' },
    { x: 632, w: 58, h: 195, col: '#4b5788' },
    { x: 702, w: 74, h: 280, col: '#3b4875' },
    { x: 788, w: 56, h: 225, col: '#495686' },
    { x: 856, w: 80, h: 260, col: '#3a4572' },
    { x: 944, w: 68, h: 215, col: '#4a5889' },
  ];

  for (const t of towers) {
    const topY = 512 - t.h;
    const tg = ctx.createLinearGradient(t.x, topY, t.x + t.w, 512);
    tg.addColorStop(0, '#6a75a8');
    tg.addColorStop(0.45, t.col);
    tg.addColorStop(1, '#262f54');
    ctx.fillStyle = tg;
    ctx.fillRect(t.x, topY, t.w, t.h);

    // Subtle rim light
    ctx.fillStyle = 'rgba(255, 224, 200, 0.25)';
    ctx.fillRect(t.x, topY, 2, t.h);

    // Lit windows grid
    const cols = Math.max(3, Math.floor((t.w - 10) / 10));
    const rows = Math.floor((t.h - 24) / 12);
    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        const hash = (t.x * 7 + r * 31 + col * 17) % 10;
        if (hash < 4) {
          ctx.fillStyle =
            hash === 0
              ? 'rgba(255, 232, 175, 0.85)'
              : hash === 1
                ? 'rgba(190, 226, 255, 0.72)'
                : 'rgba(255, 200, 145, 0.55)';
          ctx.fillRect(t.x + 6 + col * 10, topY + 12 + r * 12, 5, 6);
        }
      }
    }
  }

  // Iconic illuminated slender landmark tower (similar silhouette to the reference skyline)
  const tx = 296;
  ctx.fillStyle = '#5c668d';
  ctx.fillRect(tx - 16, 215, 32, 297);
  ctx.fillStyle = '#7b86ab';
  ctx.fillRect(tx - 20, 205, 40, 14);
  ctx.beginPath();
  ctx.moveTo(tx - 16, 205);
  ctx.lineTo(tx, 108);
  ctx.lineTo(tx + 16, 205);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 230, 185, 0.78)';
  ctx.fillRect(tx - 11, 228, 4, 9);
  ctx.fillRect(tx + 7, 228, 4, 9);
  ctx.fillRect(tx - 11, 250, 4, 9);
  ctx.fillRect(tx + 7, 250, 4, 9);
  ctx.fillStyle = '#ffe5b0';
  ctx.fillRect(tx - 1, 90, 2, 22);

  // Soft horizon haze & bokeh city glow at bottom
  const haze = ctx.createLinearGradient(0, 390, 0, 512);
  haze.addColorStop(0, 'rgba(155, 130, 195, 0)');
  haze.addColorStop(0.65, 'rgba(240, 185, 185, 0.28)');
  haze.addColorStop(1, 'rgba(255, 208, 178, 0.55)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, 390, 1024, 122);

  return finalizeTexture(c, maxAnisotropy);
}

/** Dark veined architectural marble wall behind the AGENT logo */
export function createDarkMarbleTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const bg = ctx.createLinearGradient(0, 0, 512, 512);
  bg.addColorStop(0, '#141925');
  bg.addColorStop(0.5, '#1d2433');
  bg.addColorStop(1, '#10141f');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle architectural tile seams
  ctx.strokeStyle = 'rgba(255,255,255,0.04)';
  ctx.lineWidth = 2;
  ctx.strokeRect(2, 2, 252, 508);
  ctx.strokeRect(256, 2, 254, 508);

  // Organic diagonal marble veins
  for (let i = 0; i < 18; i++) {
    ctx.beginPath();
    let vx = (i * 47) % 512;
    let vy = (i * 61) % 240;
    ctx.moveTo(vx, vy);
    for (let s = 0; s < 10; s++) {
      vx += 18 + Math.sin(i + s * 1.4) * 26;
      vy += 26 + Math.cos(i * 0.7 + s) * 18;
      ctx.lineTo(vx, vy);
    }
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(180,198,224,0.16)' : 'rgba(140,155,180,0.09)';
    ctx.lineWidth = i % 4 === 0 ? 2.1 : 1.0;
    ctx.stroke();
  }

  return finalizeTexture(c, maxAnisotropy, [2, 1]);
}

/** Illuminated AGENT brand wall graphic (zero Sineva branding) */
export function createAgentWallLogoTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(1024, 384);
  ctx.clearRect(0, 0, 1024, 384);

  // Electric blue geometric A / prism mark on the left
  ctx.save();
  ctx.translate(215, 192);
  ctx.shadowColor = '#3b82f6';
  ctx.shadowBlur = 34;

  const markGrad = ctx.createLinearGradient(-80, -85, 85, 85);
  markGrad.addColorStop(0, '#60a5fa');
  markGrad.addColorStop(0.5, '#3b82f6');
  markGrad.addColorStop(1, '#7c3aed');

  ctx.strokeStyle = markGrad;
  ctx.lineWidth = 22;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-64, 68);
  ctx.lineTo(-10, -72);
  ctx.lineTo(66, 68);
  ctx.stroke();

  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.moveTo(-36, 18);
  ctx.lineTo(36, 18);
  ctx.stroke();

  // Inner sharp luminous facet
  ctx.strokeStyle = 'rgba(219, 234, 254, 0.9)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-64, 68);
  ctx.lineTo(-10, -72);
  ctx.lineTo(66, 68);
  ctx.stroke();
  ctx.restore();

  // Bold white glowing AGENT wordmark
  ctx.save();
  ctx.shadowColor = 'rgba(147, 197, 253, 0.85)';
  ctx.shadowBlur = 26;
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 128px "Space Grotesk", Inter, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('AGENT', 330, 168);
  ctx.restore();

  // Subtle tagline matching the reference composition
  ctx.save();
  ctx.shadowColor = 'rgba(96, 165, 250, 0.5)';
  ctx.shadowBlur = 12;
  ctx.fillStyle = 'rgba(226, 232, 240, 0.88)';
  ctx.font = '500 32px Inter, system-ui, sans-serif';
  ctx.fillText('Innovate. Create. Grow.', 336, 254);
  ctx.restore();

  return finalizeTexture(c, maxAnisotropy);
}

/** Walnut wood vertical slat texture for left architectural wall */
export function createWoodSlatTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#261710';
  ctx.fillRect(0, 0, 512, 512);

  const slatCount = 14;
  const step = 512 / slatCount;
  for (let i = 0; i < slatCount; i++) {
    const x = i * step;
    const g = ctx.createLinearGradient(x, 0, x + step - 8, 0);
    g.addColorStop(0, '#4f3220');
    g.addColorStop(0.5, '#7a5136');
    g.addColorStop(1, '#3b2417');
    ctx.fillStyle = g;
    ctx.fillRect(x + 2, 0, step - 9, 512);
  }
  return finalizeTexture(c, maxAnisotropy, [2, 1]);
}

/** Polished light concrete / terrazzo floor matching the reference office */
export function createOfficeFloorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const bg = ctx.createLinearGradient(0, 0, 512, 512);
  bg.addColorStop(0, '#5a6070');
  bg.addColorStop(0.5, '#686e7d');
  bg.addColorStop(1, '#505666');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 512);

  // Large architectural stone tile seams
  ctx.strokeStyle = 'rgba(25, 30, 42, 0.25)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 254, 254);
  ctx.strokeRect(256, 1, 255, 254);
  ctx.strokeRect(1, 256, 254, 255);
  ctx.strokeRect(256, 256, 255, 255);

  // Soft mottled terrazzo noise
  for (let i = 0; i < 650; i++) {
    const px = (i * 97) % 512;
    const py = (i * 151) % 512;
    const r = 1 + (i % 3);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(220,226,240,0.06)' : 'rgba(20,24,36,0.06)';
    ctx.fillRect(px, py, r, r);
  }
  return finalizeTexture(c, maxAnisotropy, [6, 6]);
}

/** Crisp procedural monitor screens tailored per employee */
export function createMonitorScreenTexture(
  theme: 'executive' | 'analytics' | 'code' | 'marketing',
  maxAnisotropy: number
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 288);

  if (theme === 'code') {
    ctx.fillStyle = '#090d18';
    ctx.fillRect(0, 0, 512, 288);
    // Sidebar
    ctx.fillStyle = '#0f1629';
    ctx.fillRect(0, 0, 88, 288);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, 512, 24);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(10, 8, 8, 8);
    ctx.fillStyle = '#64748b';
    for (let i = 0; i < 9; i++) {
      ctx.fillRect(12, 38 + i * 18, 42 + ((i * 17) % 24), 6);
    }
    // Syntax-highlighted code lines
    const colors = ['#38bdf8', '#a78bfa', '#34d399', '#cbd5e1', '#fbbf24'];
    for (let row = 0; row < 15; row++) {
      const indent = 104 + ((row % 3) * 16);
      let cursor = indent;
      const segs = 2 + (row % 3);
      for (let s = 0; s < segs; s++) {
        const w = 26 + ((row * 29 + s * 43) % 68);
        ctx.fillStyle = colors[(row + s) % colors.length];
        ctx.fillRect(cursor, 36 + row * 15, Math.min(w, 490 - cursor), 6);
        cursor += w + 10;
        if (cursor > 480) break;
      }
    }
    return finalizeTexture(c, maxAnisotropy);
  }

  if (theme === 'analytics') {
    ctx.fillStyle = '#0a1024';
    ctx.fillRect(0, 0, 512, 288);
    ctx.fillStyle = '#131d3b';
    ctx.fillRect(14, 16, 484, 140);
    ctx.fillRect(14, 168, 234, 104);
    ctx.fillRect(264, 168, 234, 104);
    // Glowing bar chart
    for (let i = 0; i < 12; i++) {
      const bh = 28 + ((i * 37) % 86);
      const bg = ctx.createLinearGradient(0, 144 - bh, 0, 144);
      bg.addColorStop(0, '#38bdf8');
      bg.addColorStop(1, '#6366f1');
      ctx.fillStyle = bg;
      ctx.fillRect(36 + i * 36, 144 - bh, 22, bh);
    }
    // Line graph
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(28, 245);
    for (let i = 1; i <= 8; i++) {
      ctx.lineTo(28 + i * 26, 250 - ((i * 23) % 58));
    }
    ctx.stroke();
    // Donut chart
    ctx.strokeStyle = '#a855f7';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(380, 220, 32, 0, Math.PI * 1.4);
    ctx.stroke();
    ctx.strokeStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(380, 220, 32, Math.PI * 1.4, Math.PI * 2);
    ctx.stroke();
    return finalizeTexture(c, maxAnisotropy);
  }

  if (theme === 'marketing') {
    ctx.fillStyle = '#0f1028';
    ctx.fillRect(0, 0, 512, 288);
    // Colorful campaign cards
    const cardCols = ['#ec4899', '#8b5cf6', '#38bdf8'];
    for (let i = 0; i < 3; i++) {
      const cg = ctx.createLinearGradient(20 + i * 162, 26, 160 + i * 162, 160);
      cg.addColorStop(0, cardCols[i]);
      cg.addColorStop(1, '#1e1b4b');
      ctx.fillStyle = cg;
      ctx.fillRect(20 + i * 162, 26, 144, 134);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillRect(34 + i * 162, 128, 92, 8);
    }
    ctx.fillStyle = '#181c3a';
    ctx.fillRect(20, 178, 472, 90);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(38, 200, 180, 12);
    ctx.fillStyle = '#a78bfa';
    ctx.fillRect(38, 224, 310, 10);
    ctx.fillStyle = '#34d399';
    ctx.fillRect(38, 244, 240, 10);
    return finalizeTexture(c, maxAnisotropy);
  }

  // Executive glowing abstract blue wave wallpaper (matching Javlon's monitor in screenshot)
  const bg = ctx.createLinearGradient(0, 0, 512, 288);
  bg.addColorStop(0, '#071128');
  bg.addColorStop(0.5, '#172554');
  bg.addColorStop(1, '#2e1065');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 288);

  const wave = ctx.createLinearGradient(0, 120, 512, 260);
  wave.addColorStop(0, 'rgba(56, 189, 248, 0.8)');
  wave.addColorStop(0.5, 'rgba(139, 92, 246, 0.72)');
  wave.addColorStop(1, 'rgba(59, 130, 246, 0.3)');
  ctx.fillStyle = wave;
  ctx.beginPath();
  ctx.moveTo(0, 240);
  ctx.bezierCurveTo(140, 110, 290, 260, 512, 90);
  ctx.lineTo(512, 288);
  ctx.lineTo(0, 288);
  ctx.closePath();
  ctx.fill();

  // Translucent executive mini widgets
  ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
  ctx.fillRect(24, 22, 160, 80);
  ctx.fillRect(200, 22, 160, 80);
  ctx.fillStyle = '#60a5fa';
  ctx.fillRect(40, 42, 90, 8);
  ctx.fillStyle = '#34d399';
  ctx.fillRect(216, 42, 108, 8);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(40, 62, 64, 18);
  ctx.fillRect(216, 62, 74, 18);

  return finalizeTexture(c, maxAnisotropy);
}

/** Illuminated bookshelf backing texture with colorful hardcover books */
export function createBookshelfTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 512);
  ctx.fillStyle = '#1b1411';
  ctx.fillRect(0, 0, 256, 512);

  const shelves = 6;
  const sh = 512 / shelves;
  const palette = ['#2563eb', '#94a3b8', '#7c2d12', '#d6d3d1', '#1e3a5f', '#6b7280', '#334155', '#b45309'];
  for (let s = 0; s < shelves; s++) {
    const baseY = (s + 1) * sh;
    // Warm shelf LED glow
    const lg = ctx.createLinearGradient(0, s * sh, 0, s * sh + 24);
    lg.addColorStop(0, 'rgba(255, 210, 150, 0.42)');
    lg.addColorStop(1, 'rgba(255, 210, 150, 0)');
    ctx.fillStyle = lg;
    ctx.fillRect(0, s * sh, 256, 24);

    // Shelf board
    ctx.fillStyle = '#5c3c27';
    ctx.fillRect(0, baseY - 8, 256, 8);

    // Books
    let bx = 10;
    while (bx < 232) {
      const bw = 9 + ((s * 13 + bx) % 10);
      const bh = 36 + ((s * 19 + bx * 3) % 28);
      if ((bx + s) % 5 === 0) {
        bx += 22;
        continue;
      }
      ctx.fillStyle = palette[(bx + s) % palette.length];
      ctx.fillRect(bx, baseY - 8 - bh, bw, bh);
      bx += bw + 3;
    }
  }
  return finalizeTexture(c, maxAnisotropy);
}

/** Brand emblem sticker for desk mugs & water bottles */
export function createAgentEmblemTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(40, 86);
  ctx.lineTo(64, 34);
  ctx.lineTo(88, 86);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(50, 68);
  ctx.lineTo(78, 68);
  ctx.stroke();
  return finalizeTexture(c, maxAnisotropy);
}

/** Subtle procedural skin texture with natural pores, tone variation, and optional stubble */
export function createSkinTexture(
  baseHex: string,
  options: { stubble?: boolean; blush?: boolean } = {}
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle warm/cool undertone mottling so skin never looks plastic
  for (let i = 0; i < 420; i++) {
    const x = (i * 73) % 256;
    const y = (i * 139) % 256;
    const r = 4 + (i % 9);
    ctx.fillStyle =
      i % 3 === 0
        ? 'rgba(186, 108, 86, 0.045)'
        : i % 3 === 1
          ? 'rgba(255, 224, 198, 0.05)'
          : 'rgba(120, 76, 58, 0.035)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Micro-pore grain
  for (let i = 0; i < 900; i++) {
    const x = (i * 47) % 256;
    const y = (i * 91) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(90,55,40,0.04)' : 'rgba(255,240,225,0.03)';
    ctx.fillRect(x, y, 1, 1);
  }

  if (options.blush) {
    const left = ctx.createRadialGradient(84, 128, 4, 84, 128, 34);
    left.addColorStop(0, 'rgba(205, 112, 104, 0.14)');
    left.addColorStop(1, 'rgba(205, 112, 104, 0)');
    ctx.fillStyle = left;
    ctx.fillRect(46, 90, 76, 76);

    const right = ctx.createRadialGradient(172, 128, 4, 172, 128, 34);
    right.addColorStop(0, 'rgba(205, 112, 104, 0.14)');
    right.addColorStop(1, 'rgba(205, 112, 104, 0)');
    ctx.fillStyle = right;
    ctx.fillRect(134, 90, 76, 76);
  }

  if (options.stubble) {
    const g = ctx.createLinearGradient(0, 148, 0, 232);
    g.addColorStop(0, 'rgba(24, 20, 18, 0)');
    g.addColorStop(0.5, 'rgba(24, 20, 18, 0.14)');
    g.addColorStop(1, 'rgba(24, 20, 18, 0.22)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 148, 256, 84);
    for (let i = 0; i < 650; i++) {
      const x = (i * 37) % 256;
      const y = 152 + ((i * 53) % 80);
      ctx.fillStyle = 'rgba(20,16,15,0.22)';
      ctx.fillRect(x, y, 1, 2);
    }
  }

  return finalizeTexture(c, 4);
}

/** Fine directional hair-strand texture so hairstyles read as layered strands */
export function createHairTexture(baseHex: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 240; i++) {
    const x = (i / 240) * 256;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(255,245,235,0.11)' : 'rgba(8,8,10,0.26)';
    ctx.lineWidth = 1 + (i % 2) * 0.6;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + ((i % 7) - 3) * 2, 85, x - ((i % 5) - 2) * 2, 170, x, 256);
    ctx.stroke();
  }
  return finalizeTexture(c, 4);
}

/** Realistic woven office fabric texture (blazer, knit sweater, ribbed blouse, polo) */
export function createFabricTexture(
  baseHex: string,
  kind: 'suit' | 'blouse' | 'hoodie' | 'shirt'
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  if (kind === 'hoodie') {
    for (let y = 0; y < 256; y += 6) {
      for (let x = 0; x < 256; x += 6) {
        ctx.fillStyle = (x + y) % 12 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.12)';
        ctx.fillRect(x, y, 4, 3);
      }
    }
  } else if (kind === 'blouse') {
    for (let x = 0; x < 256; x += 5) {
      ctx.fillStyle = x % 10 === 0 ? 'rgba(0,0,0,0.045)' : 'rgba(255,255,255,0.06)';
      ctx.fillRect(x, 0, 2, 256);
    }
  } else if (kind === 'shirt') {
    for (let y = 0; y < 256; y += 4) {
      ctx.fillStyle = y % 8 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(0, y, 256, 1.5);
    }
    for (let x = 0; x < 256; x += 4) {
      ctx.fillStyle = 'rgba(0,0,0,0.04)';
      ctx.fillRect(x, 0, 1.5, 256);
    }
  } else {
    ctx.strokeStyle = 'rgba(255,255,255,0.035)';
    ctx.lineWidth = 1;
    for (let i = -256; i < 512; i += 6) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 256, 256);
      ctx.stroke();
    }
  }
  return finalizeTexture(c, 4, [2, 2]);
}

/** Open spiral notebook page texture for lived-in desks */
export function createNotebookTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 192);
  ctx.fillStyle = '#f3efe6';
  ctx.fillRect(0, 0, 256, 192);
  ctx.fillStyle = '#d1d5db';
  ctx.fillRect(126, 0, 4, 192);

  for (let y = 24; y < 176; y += 16) {
    ctx.fillStyle = 'rgba(100,116,139,0.28)';
    ctx.fillRect(14, y, 102, 1);
    ctx.fillRect(140, y, 102, 1);
    if (y < 128) {
      ctx.fillStyle = 'rgba(30,41,59,0.55)';
      ctx.fillRect(18, y - 5, 55 + ((y * 13) % 40), 2);
      if (y < 96) ctx.fillRect(144, y - 5, 48 + ((y * 7) % 46), 2);
    }
  }
  return finalizeTexture(c, 4);
}

/** Roughness map for honed architectural concrete/terrazzo floor (NoColorSpace) */
export function createFloorRoughnessMap(maxAnisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#484848'; // Base smooth-satin (~0.28)
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 480; i++) {
    const x = (i * 83) % 512;
    const y = (i * 137) % 512;
    const r = 10 + (i % 34);
    const v = 52 + (i % 48);
    ctx.fillStyle = `rgba(${v},${v},${v},0.16)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Matte grout lines
  ctx.strokeStyle = '#d4d4d4';
  ctx.lineWidth = 3;
  ctx.strokeRect(1, 1, 254, 254);
  ctx.strokeRect(256, 1, 255, 254);
  ctx.strokeRect(1, 256, 254, 255);
  ctx.strokeRect(256, 256, 255, 255);

  return finalizeTexture(c, maxAnisotropy, [6, 6], false);
}

/** Subtle bump map for floor tile seams & micro-aggregate */
export function createFloorBumpMap(maxAnisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#909090';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 900; i++) {
    const px = (i * 97) % 512;
    const py = (i * 151) % 512;
    const v = i % 2 === 0 ? 158 : 132;
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(px, py, 2, 2);
  }
  ctx.strokeStyle = '#202020';
  ctx.lineWidth = 3;
  ctx.strokeRect(1, 1, 254, 254);
  ctx.strokeRect(256, 1, 255, 254);
  ctx.strokeRect(1, 256, 254, 255);
  ctx.strokeRect(256, 256, 255, 255);
  return finalizeTexture(c, maxAnisotropy, [6, 6], false);
}

/** Paired roughness/bump map for veined dark marble wall */
export function createMarbleRoughnessMap(maxAnisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#363636'; // Polished stone (~0.21)
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 18; i++) {
    ctx.beginPath();
    let vx = (i * 47) % 512;
    let vy = (i * 61) % 240;
    ctx.moveTo(vx, vy);
    for (let s = 0; s < 10; s++) {
      vx += 18 + Math.sin(i + s * 1.4) * 26;
      vy += 26 + Math.cos(i * 0.7 + s) * 18;
      ctx.lineTo(vx, vy);
    }
    ctx.strokeStyle = '#9c9c9c'; // Slightly rougher mineral veins
    ctx.lineWidth = i % 4 === 0 ? 3.2 : 1.6;
    ctx.stroke();
  }
  ctx.strokeStyle = '#c8c8c8';
  ctx.lineWidth = 2;
  ctx.strokeRect(2, 2, 252, 508);
  ctx.strokeRect(256, 2, 254, 508);
  return finalizeTexture(c, maxAnisotropy, [2, 1], false);
}

/** Micro-pore bump map so human skin never looks smooth/plastic */
export function createSkinBumpMap(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1800; i++) {
    const x = (i * 53 + (i % 7) * 13) % 256;
    const y = (i * 97 + (i % 11) * 19) % 256;
    const v = i % 2 === 0 ? 114 : 146;
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 1.5, 1.5);
  }
  return finalizeTexture(c, 4, [2, 2], false);
}

/** Realistic skin roughness variation (subtle satin T-zone, softer matte cheeks) */
export function createSkinRoughnessMap(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#a8a8a8';
  ctx.fillRect(0, 0, 256, 256);
  const g = ctx.createRadialGradient(128, 118, 12, 128, 118, 100);
  g.addColorStop(0, '#7c7c7c');
  g.addColorStop(1, '#bdbdbd');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return finalizeTexture(c, 4, undefined, false);
}

/** Directional hair strand bump map */
export function createHairBumpMap(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#606060';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 320; i++) {
    const x = (i / 320) * 256;
    ctx.strokeStyle = i % 2 === 0 ? '#dcdcdc' : '#2f2f2f';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + ((i % 7) - 3) * 2, 85, x - ((i % 5) - 2) * 2, 170, x, 256);
    ctx.stroke();
  }
  return finalizeTexture(c, 4, [2, 2], false);
}

/** Woven cloth bump map matching blazer twill, sweater knit, blouse rib, or polo pique */
export function createFabricBumpMap(kind: 'suit' | 'blouse' | 'hoodie' | 'shirt'): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  if (kind === 'hoodie') {
    for (let y = 0; y < 256; y += 6) {
      for (let x = 0; x < 256; x += 6) {
        ctx.fillStyle = (x + y) % 12 === 0 ? '#c0c0c0' : '#4a4a4a';
        ctx.fillRect(x, y, 4, 3);
      }
    }
  } else if (kind === 'blouse') {
    for (let x = 0; x < 256; x += 5) {
      ctx.fillStyle = x % 10 === 0 ? '#404040' : '#cfcfcf';
      ctx.fillRect(x, 0, 2, 256);
    }
  } else if (kind === 'shirt') {
    for (let y = 0; y < 256; y += 4) {
      for (let x = 0; x < 256; x += 4) {
        ctx.fillStyle = (x + y) % 8 === 0 ? '#b6b6b6' : '#585858';
        ctx.fillRect(x, y, 2, 2);
      }
    }
  } else {
    ctx.strokeStyle = '#c4c4c4';
    ctx.lineWidth = 1.6;
    for (let i = -256; i < 512; i += 5) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 256, 256);
      ctx.stroke();
    }
  }
  return finalizeTexture(c, 4, [3, 3], false);
}

/** Natural walnut wood grain albedo & bump textures for desks, slats, and coffee table */
export function createWalnutWoodTexture(maxAnisotropy: number, bump = false): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = bump ? '#808080' : '#4f3524';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 200; i++) {
    const y = (i / 200) * 512;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) {
      const wave = Math.sin(x * 0.015 + i * 0.35) * (bump ? 2.5 : 4.2);
      ctx.lineTo(x, y + wave);
    }
    if (bump) {
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(220,220,220,0.35)' : 'rgba(40,40,40,0.28)';
    } else {
      ctx.strokeStyle =
        i % 4 === 0
          ? 'rgba(130, 88, 56, 0.32)'
          : i % 3 === 0
            ? 'rgba(42, 24, 14, 0.42)'
            : 'rgba(98, 66, 44, 0.25)';
    }
    ctx.lineWidth = 1.6 + (i % 3);
    ctx.stroke();
  }
  return finalizeTexture(c, maxAnisotropy, [1, 1], !bump);
}

/** Detailed botanical leaf texture with midrib & lateral veins */
export function createBotanicalLeafTexture(bump = false): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  if (bump) {
    ctx.fillStyle = '#707070';
    ctx.fillRect(0, 0, 256, 256);
  } else {
    const g = ctx.createLinearGradient(0, 0, 256, 256);
    g.addColorStop(0, '#1e522b');
    g.addColorStop(0.45, '#2d723c');
    g.addColorStop(1, '#183f22');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
  }
  // Central midrib vein
  ctx.strokeStyle = bump ? '#f0f0f0' : 'rgba(128, 186, 114, 0.65)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(128, 256);
  ctx.quadraticCurveTo(125, 128, 128, 8);
  ctx.stroke();

  // Lateral veins
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = bump ? '#d8d8d8' : 'rgba(116, 174, 102, 0.48)';
  for (let i = 0; i < 8; i++) {
    const y = 228 - i * 26;
    ctx.beginPath();
    ctx.moveTo(128, y);
    ctx.quadraticCurveTo(78, y - 14, 24, y - 34);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(128, y);
    ctx.quadraticCurveTo(178, y - 14, 232, y - 34);
    ctx.stroke();
  }
  return finalizeTexture(c, 4, undefined, !bump);
}
