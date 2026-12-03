// utils/uiEmojis.js — Animated GIF89a UI icon generator, Discord Application Emoji cache & shared UI formatters
'use strict';

const DEFAULT_UI_EMOJIS = Object.freeze({
  live:   '🟢',
  fire:   '🔥',
  trophy: '🏆',
  radar:  '📡',
  bolt:   '⚡',
  check:  '✅',
  sword:  '⚔️',
  star:   '✨'
});

const UI_EMOJI_SPECS = Object.freeze([
  { key: 'live',   name: 'ui_live_v1',   draw: drawLivePulse,    frames: 12, delayCs: 8 },
  { key: 'fire',   name: 'ui_fire_v1',   draw: drawFlame,        frames: 10, delayCs: 9 },
  { key: 'trophy', name: 'ui_trophy_v1', draw: drawTrophy,       frames: 12, delayCs: 9 },
  { key: 'radar',  name: 'ui_radar_v1',  draw: drawRadar,        frames: 12, delayCs: 7 },
  { key: 'bolt',   name: 'ui_bolt_v1',   draw: drawBolt,         frames: 10, delayCs: 8 },
  { key: 'check',  name: 'ui_check_v1',  draw: drawCheckBadge,   frames: 10, delayCs: 9 },
  { key: 'sword',  name: 'ui_sword_v1',  draw: drawDuelBlades,   frames: 10, delayCs: 8 },
  { key: 'star',   name: 'ui_star_v1',   draw: drawCosmicStar,   frames: 12, delayCs: 8 }
]);

const VALID_UI_NAMES = new Set(UI_EMOJI_SPECS.map(s => s.name));
const DISCORD_DARK_RGB = [43, 45, 49];

// Cache app emoji strings per application ID so sync helpers can also read warmed icons
const resolvedCache = new Map();
const inFlightCache = new Map();

// ── Vector/SDF Rasterizer (96x96 -> 48x48 supersampled RGBA) ───────

function createCanvas(size = 48) {
  return { size, data: new Float32Array(size * size * 4) };
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function blendPixel(canvas, x, y, r, g, b, a) {
  if (a <= 0 || x < 0 || y < 0 || x >= canvas.size || y >= canvas.size) return;
  const idx = (y * canvas.size + x) * 4;
  const srcA = clamp(a, 0, 1);
  const dstA = canvas.data[idx + 3];
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 1e-5) return;
  canvas.data[idx]     = (r * srcA + canvas.data[idx]     * dstA * (1 - srcA)) / outA;
  canvas.data[idx + 1] = (g * srcA + canvas.data[idx + 1] * dstA * (1 - srcA)) / outA;
  canvas.data[idx + 2] = (b * srcA + canvas.data[idx + 2] * dstA * (1 - srcA)) / outA;
  canvas.data[idx + 3] = outA;
}

function fillCircle(canvas, cx, cy, radius, r, g, b, alpha = 1) {
  const x0 = Math.max(0, Math.floor(cx - radius - 1.5));
  const x1 = Math.min(canvas.size - 1, Math.ceil(cx + radius + 1.5));
  const y0 = Math.max(0, Math.floor(cy - radius - 1.5));
  const y1 = Math.min(canvas.size - 1, Math.ceil(cy + radius + 1.5));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      const cov = clamp(radius + 0.7 - dist, 0, 1);
      if (cov > 0) blendPixel(canvas, x, y, r, g, b, cov * alpha);
    }
  }
}

function fillGlow(canvas, cx, cy, radius, r, g, b, maxAlpha = 0.6) {
  const x0 = Math.max(0, Math.floor(cx - radius));
  const x1 = Math.min(canvas.size - 1, Math.ceil(cx + radius));
  const y0 = Math.max(0, Math.floor(cy - radius));
  const y1 = Math.min(canvas.size - 1, Math.ceil(cy + radius));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / radius;
      if (d < 1) {
        const falloff = (1 - d) * (1 - d);
        blendPixel(canvas, x, y, r, g, b, falloff * maxAlpha);
      }
    }
  }
}

function strokeRing(canvas, cx, cy, radius, thickness, r, g, b, alpha = 1) {
  const halfT = thickness / 2;
  const x0 = Math.max(0, Math.floor(cx - radius - halfT - 1.5));
  const x1 = Math.min(canvas.size - 1, Math.ceil(cx + radius + halfT + 1.5));
  const y0 = Math.max(0, Math.floor(cy - radius - halfT - 1.5));
  const y1 = Math.min(canvas.size - 1, Math.ceil(cy + radius + halfT + 1.5));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dist = Math.abs(Math.hypot(x + 0.5 - cx, y + 0.5 - cy) - radius);
      const cov = clamp(halfT + 0.7 - dist, 0, 1);
      if (cov > 0) blendPixel(canvas, x, y, r, g, b, cov * alpha);
    }
  }
}

function strokeCapsule(canvas, x1, y1, x2, y2, radius, r, g, b, alpha = 1) {
  const minX = Math.max(0, Math.floor(Math.min(x1, x2) - radius - 1.5));
  const maxX = Math.min(canvas.size - 1, Math.ceil(Math.max(x1, x2) + radius + 1.5));
  const minY = Math.max(0, Math.floor(Math.min(y1, y2) - radius - 1.5));
  const maxY = Math.min(canvas.size - 1, Math.ceil(Math.max(y1, y2) + radius + 1.5));
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy || 1;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5 - x1;
      const py = y + 0.5 - y1;
      const t = clamp((px * dx + py * dy) / lenSq, 0, 1);
      const dist = Math.hypot(px - dx * t, py - dy * t);
      const cov = clamp(radius + 0.65 - dist, 0, 1);
      if (cov > 0) blendPixel(canvas, x, y, r, g, b, cov * alpha);
    }
  }
}

function pointInPoly(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1];
    const xj = pts[j][0], yj = pts[j][1];
    const intersect = ((yi > py) !== (yj > py)) &&
      (px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-9) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function fillPolygon(canvas, pts, colorAt) {
  let minX = canvas.size, maxX = 0, minY = canvas.size, maxY = 0;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const x0 = Math.max(0, Math.floor(minX - 1));
  const x1 = Math.min(canvas.size - 1, Math.ceil(maxX + 1));
  const y0 = Math.max(0, Math.floor(minY - 1));
  const y1 = Math.min(canvas.size - 1, Math.ceil(maxY + 1));
  const sub = [0.25, 0.75];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      let hits = 0;
      for (const oy of sub) {
        for (const ox of sub) {
          if (pointInPoly(x + ox, y + oy, pts)) hits++;
        }
      }
      if (hits > 0) {
        const [r, g, b, a = 1] = colorAt(x + 0.5, y + 0.5);
        blendPixel(canvas, x, y, r, g, b, (hits / 4) * a);
      }
    }
  }
}

function drawSparkle(canvas, cx, cy, arm, r, g, b, alpha = 1) {
  if (arm <= 0.4 || alpha <= 0.02) return;
  const inner = arm * 0.24;
  const pts = [
    [cx, cy - arm],
    [cx + inner, cy - inner],
    [cx + arm, cy],
    [cx + inner, cy + inner],
    [cx, cy + arm],
    [cx - inner, cy + inner],
    [cx - arm, cy],
    [cx - inner, cy - inner]
  ];
  fillPolygon(canvas, pts, () => [r, g, b, alpha]);
}

// ── Icon Frame Renderers (48x48) ─────────────────────────────────

function drawLivePulse(f, total) {
  const c = createCanvas(48);
  const p = f / total;
  const p2 = (p + 0.5) % 1;

  // Dual expanding radar sonar waves
  strokeRing(c, 24, 24, 9 + p * 14, 2.2 - p * 0.8, 0, 230, 118, (1 - p) * 0.85);
  strokeRing(c, 24, 24, 9 + p2 * 14, 2.2 - p2 * 0.8, 105, 240, 174, (1 - p2) * 0.65);

  const pulse = 0.5 + 0.5 * Math.sin(p * Math.PI * 2);
  fillGlow(c, 24, 24, 15, 0, 230, 118, 0.35 + pulse * 0.2);
  fillCircle(c, 24, 24, 8.8 + pulse * 0.7, 0, 200, 95, 1);
  fillCircle(c, 24, 24, 6.4 + pulse * 0.4, 52, 245, 152, 1);
  fillCircle(c, 21.8, 21.6, 2.4, 220, 255, 235, 0.85);
  return c;
}

function drawFlame(f, total) {
  const c = createCanvas(48);
  const t = (f / total) * Math.PI * 2;
  const sway = Math.sin(t) * 2.2;
  const lift = Math.cos(t * 2) * 1.4;

  fillGlow(c, 24, 28, 21, 255, 110, 0, 0.35);

  // Outer teardrop silhouette sculpted from smooth overlapping curves via polygon
  const outer = [];
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const x = 24 + Math.sin(a) * (13.5 - Math.max(0, -Math.cos(a)) * 6.5) + Math.max(0, -Math.cos(a)) * sway;
    const tipStretch = Math.cos(a) < 0 ? Math.pow(-Math.cos(a), 1.4) * (10 + lift) : 0;
    const y = 29 + Math.cos(a) * 12.5 - tipStretch;
    outer.push([x, y]);
  }
  fillPolygon(c, outer, (x, y) => {
    const u = clamp((42 - y) / 34, 0, 1);
    return [255, Math.round(lerp(72, 178, u)), Math.round(lerp(18, 25, u)), 1];
  });

  // Inner bright golden core
  const inner = [];
  for (let i = 0; i <= 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const x = 24 + Math.sin(a) * (7.5 - Math.max(0, -Math.cos(a)) * 3.5) + Math.max(0, -Math.cos(a)) * (-sway * 0.6);
    const tip = Math.cos(a) < 0 ? Math.pow(-Math.cos(a), 1.3) * (6 - lift * 0.5) : 0;
    const y = 32 + Math.cos(a) * 7.8 - tip;
    inner.push([x, y]);
  }
  fillPolygon(c, inner, (x, y) => {
    const u = clamp((40 - y) / 22, 0, 1);
    return [255, Math.round(lerp(205, 248, u)), Math.round(lerp(35, 170, u)), 1];
  });

  // Rising ember spark
  const p = f / total;
  const sparkY = 18 - p * 12;
  const sparkX = 24 + Math.sin(p * Math.PI * 2 + 1) * 5;
  fillCircle(c, sparkX, sparkY, 1.8 * (1 - p * 0.4), 255, 224, 130, (1 - p) * 0.95);
  return c;
}

function drawTrophy(f, total) {
  const c = createCanvas(48);
  const p = f / total;
  const sweep = -18 + p * 84;

  fillGlow(c, 24, 21, 20, 255, 213, 45, 0.3);

  // Handles
  strokeRing(c, 12.5, 17, 5.2, 2.6, 235, 175, 20, 1);
  strokeRing(c, 35.5, 17, 5.2, 2.6, 235, 175, 20, 1);

  // Pedestal & stem
  fillPolygon(c, [[21.5, 28], [26.5, 28], [27.5, 36], [20.5, 36]], () => [225, 165, 15, 1]);
  fillPolygon(c, [[15, 36], [33, 36], [35, 42], [13, 42]], () => [205, 145, 10, 1]);
  fillPolygon(c, [[17, 36], [31, 36], [32, 38.5], [16, 38.5]], () => [255, 215, 70, 1]);

  // Chalice cup with animated diagonal metallic shine
  fillPolygon(c, [[13, 8], [35, 8], [32.5, 24], [24, 30], [15.5, 24]], (x, y) => {
    const shade = 1 - Math.abs(x - 22) / 28;
    const band = Math.exp(-Math.pow((x + y * 0.85 - sweep) / 5.5, 2));
    return [
      clamp(Math.round(235 * shade + 25 + band * 55), 0, 255),
      clamp(Math.round(182 * shade + 20 + band * 70), 0, 255),
      clamp(Math.round(25 * shade + band * 195), 0, 255),
      1
    ];
  });

  // Rim highlight
  strokeCapsule(c, 13.2, 8.5, 34.8, 8.5, 1.5, 255, 243, 160, 1);

  // Two alternating sparkles
  const s1 = Math.max(0, Math.sin(p * Math.PI * 2));
  const s2 = Math.max(0, Math.sin((p + 0.5) * Math.PI * 2));
  drawSparkle(c, 37, 10, 6.2 * s1, 255, 250, 205, s1);
  drawSparkle(c, 11, 13, 5.0 * s2, 255, 250, 205, s2);
  return c;
}

function drawRadar(f, total) {
  const c = createCanvas(48);
  const baseAngle = (f / total) * Math.PI * 2;

  fillGlow(c, 24, 24, 21, 0, 229, 255, 0.25);
  fillCircle(c, 24, 24, 18.5, 13, 35, 50, 0.96);

  // Rotating radar sweep sector
  for (let y = 5; y <= 43; y++) {
    for (let x = 5; x <= 43; x++) {
      const dx = x + 0.5 - 24;
      const dy = y + 0.5 - 24;
      const dist = Math.hypot(dx, dy);
      if (dist <= 17.5) {
        let diff = (baseAngle - Math.atan2(dy, dx)) % (Math.PI * 2);
        if (diff < 0) diff += Math.PI * 2;
        if (diff < 1.35) {
          const k = Math.pow(1 - diff / 1.35, 1.6);
          blendPixel(c, x, y, 0, 229, 255, k * 0.72);
        }
      }
    }
  }

  strokeRing(c, 24, 24, 18.5, 2.2, 0, 212, 255, 0.95);
  strokeRing(c, 24, 24, 11.8, 1.3, 0, 180, 225, 0.55);
  strokeRing(c, 24, 24, 5.5, 1.1, 0, 180, 225, 0.45);
  strokeCapsule(
    c,
    24, 24,
    24 + Math.cos(baseAngle) * 17.5,
    24 + Math.sin(baseAngle) * 17.5,
    1.2, 165, 248, 255, 0.95
  );
  fillCircle(c, 24, 24, 2.6, 225, 253, 255, 1);

  // Blip ping when sweep passes 45 deg
  let blipDiff = (baseAngle - 0.7) % (Math.PI * 2);
  if (blipDiff < 0) blipDiff += Math.PI * 2;
  const blipAlpha = clamp(1 - blipDiff / 2.2, 0.2, 1);
  fillCircle(c, 32, 31, 2.2, 0, 255, 179, blipAlpha);
  return c;
}

function drawBolt(f, total) {
  const c = createCanvas(48);
  const p = f / total;
  const pulse = 0.5 + 0.5 * Math.sin(p * Math.PI * 2);
  const sweepY = 6 + p * 36;

  fillGlow(c, 24, 24, 19 + pulse * 3, 255, 196, 0, 0.35 + pulse * 0.25);

  const boltPts = [
    [27, 5],
    [13, 25],
    [23, 25],
    [19, 43],
    [36, 20],
    [26, 20]
  ];
  fillPolygon(c, boltPts, (x, y) => {
    const wave = Math.exp(-Math.pow((y - sweepY) / 7, 2));
    return [
      255,
      clamp(Math.round(lerp(185, 252, wave)), 0, 255),
      clamp(Math.round(lerp(20, 210, wave)), 0, 255),
      1
    ];
  });
  strokeRing(c, 24, 24, 19.5, 1.3 + pulse * 0.5, 0, 229, 255, 0.35 + pulse * 0.35);
  return c;
}

function drawCheckBadge(f, total) {
  const c = createCanvas(48);
  const p = f / total;
  const pulse = 0.5 + 0.5 * Math.sin(p * Math.PI * 2);
  const sweep = 10 + p * 28;

  fillGlow(c, 24, 24, 21, 0, 230, 118, 0.28 + pulse * 0.16);
  fillCircle(c, 24, 24, 16.5 + pulse * 0.6, 0, 175, 92, 1);
  fillCircle(c, 24, 24, 14.5 + pulse * 0.4, 0, 218, 115, 1);

  // Subtle top rim sheen
  strokeRing(c, 24, 24, 16.5, 1.4, 165, 255, 208, 0.55);

  // Crisp checkmark
  strokeCapsule(c, 15.5, 24.5, 21.5, 30.8, 2.7, 255, 255, 255, 1);
  strokeCapsule(c, 21.5, 30.8, 33.0, 17.5, 2.7, 255, 255, 255, 1);

  // Travelling mint highlight along check
  fillCircle(c, sweep, 24, 2.4, 235, 255, 245, 0.35 * (1 - Math.abs(p - 0.5) * 1.4));
  return c;
}

function drawDuelBlades(f, total) {
  const c = createCanvas(48);
  const p = f / total;
  const flash = Math.max(0, Math.sin(p * Math.PI * 2));

  fillGlow(c, 24, 24, 20, 124, 77, 255, 0.35);

  // Blade 1 (bottom-left hilt -> top-right tip)
  strokeCapsule(c, 11, 37, 37, 11, 2.7, 195, 235, 255, 1);
  strokeCapsule(c, 12, 36, 36, 12, 1.2, 255, 255, 255, 0.9);
  strokeCapsule(c, 11, 31, 17, 37, 1.8, 255, 213, 79, 1);

  // Blade 2 (bottom-right hilt -> top-left tip)
  strokeCapsule(c, 37, 37, 11, 11, 2.7, 205, 185, 255, 1);
  strokeCapsule(c, 36, 36, 12, 12, 1.2, 255, 255, 255, 0.9);
  strokeCapsule(c, 37, 31, 31, 37, 1.8, 255, 213, 79, 1);

  // Clash flash at center intersection
  fillGlow(c, 24, 24, 8 + flash * 5, 255, 245, 170, 0.45 + flash * 0.45);
  drawSparkle(c, 24, 24, 5.5 + flash * 5.0, 255, 255, 230, 0.75 + flash * 0.25);
  return c;
}

function drawCosmicStar(f, total) {
  const c = createCanvas(48);
  const p = f / total;
  const pulse = 0.5 + 0.5 * Math.sin(p * Math.PI * 2);

  fillGlow(c, 24, 24, 19, 124, 77, 255, 0.35 + pulse * 0.2);

  // Main aurora 4-point star
  const arm = 15.5 + pulse * 2.5;
  const inner = arm * 0.28;
  const pts = [
    [24, 24 - arm],
    [24 + inner, 24 - inner],
    [24 + arm, 24],
    [24 + inner, 24 + inner],
    [24, 24 + arm],
    [24 - inner, 24 + inner],
    [24 - arm, 24],
    [24 - inner, 24 - inner]
  ];
  fillPolygon(c, pts, (x, y) => {
    const dist = Math.hypot(x - 24, y - 24) / arm;
    return [
      clamp(Math.round(lerp(245, 70, dist)), 0, 255),
      clamp(Math.round(lerp(250, 210, dist)), 0, 255),
      255,
      1
    ];
  });

  // Orbiting twin micro-sparkles
  const ang = p * Math.PI * 2;
  drawSparkle(c, 24 + Math.cos(ang) * 14, 24 + Math.sin(ang) * 14, 4.2, 24, 255, 255, 0.9);
  drawSparkle(c, 24 + Math.cos(ang + Math.PI) * 14, 24 + Math.sin(ang + Math.PI) * 14, 3.6, 179, 136, 255, 0.85);
  return c;
}

// ── Pure-Node GIF89a Animated Encoder ────────────────────────────

function buildPaletteAndQuantizeFrames(canvases) {
  const palette = [[0, 0, 0]]; // Index 0 reserved for transparent
  const colorToIdx = new Map();

  // Flatten semi-transparent edge pixels over Discord dark slate so edges never look jagged
  function quantizeColor(r, g, b, a) {
    if (a < 0.34) return 0;
    const effA = a >= 0.96 ? 1 : a;
    const rr = Math.round(lerp(DISCORD_DARK_RGB[0], r, effA));
    const gg = Math.round(lerp(DISCORD_DARK_RGB[1], g, effA));
    const bb = Math.round(lerp(DISCORD_DARK_RGB[2], b, effA));

    // Quantize to 5-bit per channel (32 levels) to fit cleanly within 127 opaque slots
    const qR = Math.min(255, (rr >> 3) * 8 + 4);
    const qG = Math.min(255, (gg >> 3) * 8 + 4);
    const qB = Math.min(255, (bb >> 3) * 8 + 4);
    const key = (qR << 16) | (qG << 8) | qB;

    if (colorToIdx.has(key)) return colorToIdx.get(key);
    if (palette.length < 128) {
      const idx = palette.length;
      palette.push([rr, gg, bb]);
      colorToIdx.set(key, idx);
      return idx;
    }

    // Nearest-color fallback if palette exceeds 127 entries
    let bestIdx = 1;
    let bestDist = Infinity;
    for (let i = 1; i < palette.length; i++) {
      const p = palette[i];
      const d = (p[0] - rr) ** 2 + (p[1] - gg) ** 2 + (p[2] - bb) ** 2;
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  const indexedFrames = canvases.map((canvas) => {
    const out = new Uint8Array(canvas.size * canvas.size);
    for (let i = 0; i < out.length; i++) {
      const p = i * 4;
      out[i] = quantizeColor(canvas.data[p], canvas.data[p + 1], canvas.data[p + 2], canvas.data[p + 3]);
    }
    return out;
  });

  while (palette.length < 128) palette.push([0, 0, 0]);
  return { palette, indexedFrames };
}

function lzwEncodeGif(indices, minCodeSize = 7) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;

  const bytes = [];
  let bitBuf = 0;
  let bitCount = 0;

  function writeCode(code, width) {
    bitBuf |= (code << bitCount);
    bitCount += width;
    while (bitCount >= 8) {
      bytes.push(bitBuf & 0xff);
      bitBuf >>>= 8;
      bitCount -= 8;
    }
  }

  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  let dict = new Map();

  writeCode(clearCode, codeSize);

  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const match = dict.get(key);
    if (match !== undefined) {
      prefix = match;
    } else {
      writeCode(prefix, codeSize);
      if (nextCode < 4096) {
        dict.set(key, nextCode++);
        if (nextCode > (1 << codeSize) && codeSize < 12) {
          codeSize++;
        }
      } else {
        writeCode(clearCode, codeSize);
        dict = new Map();
        codeSize = minCodeSize + 1;
        nextCode = eoiCode + 1;
      }
      prefix = k;
    }
  }

  writeCode(prefix, codeSize);
  writeCode(eoiCode, codeSize);
  if (bitCount > 0) bytes.push(bitBuf & 0xff);

  // Split into GIF sub-blocks (max 255 bytes each) + zero terminator
  const out = [minCodeSize];
  for (let i = 0; i < bytes.length; i += 255) {
    const chunkLen = Math.min(255, bytes.length - i);
    out.push(chunkLen);
    for (let j = 0; j < chunkLen; j++) out.push(bytes[i + j]);
  }
  out.push(0x00);
  return Buffer.from(out);
}

function renderAnimatedGifSpec(spec) {
  const size = 48;
  const canvases = [];
  for (let f = 0; f < spec.frames; f++) {
    canvases.push(spec.draw(f, spec.frames));
  }
  const { palette, indexedFrames } = buildPaletteAndQuantizeFrames(canvases);

  const chunks = [];
  // Header + Logical Screen Descriptor (128-color GCT => 0xF6)
  const header = Buffer.alloc(13);
  header.write('GIF89a', 0, 'ascii');
  header.writeUInt16LE(size, 6);
  header.writeUInt16LE(size, 8);
  header[10] = 0xf6;
  header[11] = 0x00;
  header[12] = 0x00;
  chunks.push(header);

  // Global Color Table (128 * 3 bytes)
  const gct = Buffer.alloc(128 * 3);
  for (let i = 0; i < 128; i++) {
    gct[i * 3]     = palette[i][0];
    gct[i * 3 + 1] = palette[i][1];
    gct[i * 3 + 2] = palette[i][2];
  }
  chunks.push(gct);

  // NETSCAPE2.0 Infinite Loop Extension
  chunks.push(Buffer.from([
    0x21, 0xff, 0x0b,
    0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30,
    0x03, 0x01, 0x00, 0x00, 0x00
  ]));

  const delay = spec.delayCs || 8;
  for (const frameIndices of indexedFrames) {
    // Graphic Control Extension (dispose=2 restore transparent background, transparentIdx=0)
    const gce = Buffer.from([
      0x21, 0xf9, 0x04,
      0x09,
      delay & 0xff, (delay >> 8) & 0xff,
      0x00,
      0x00
    ]);
    // Image Descriptor
    const imgDesc = Buffer.alloc(10);
    imgDesc[0] = 0x2c;
    imgDesc.writeUInt16LE(size, 5);
    imgDesc.writeUInt16LE(size, 7);

    chunks.push(gce, imgDesc, lzwEncodeGif(frameIndices, 7));
  }

  chunks.push(Buffer.from([0x3b]));
  return Buffer.concat(chunks);
}

// ── Discord Application Emoji Sync & Cache ────────────────────────

async function getUiEmojis(client) {
  const appId = client?.application?.id || client?.user?.id;
  if (!client?.application?.emojis) return { ...DEFAULT_UI_EMOJIS };

  if (appId && resolvedCache.has(appId)) {
    return resolvedCache.get(appId);
  }
  if (appId && inFlightCache.has(appId)) {
    return inFlightCache.get(appId);
  }

  const job = (async () => {
    const result = { ...DEFAULT_UI_EMOJIS };
    try {
      const existing = await client.application.emojis.fetch().catch(() => null);
      if (!existing) return result;

      const byName = new Map();
      const stale = [];
      for (const emoji of existing.values()) {
        if (VALID_UI_NAMES.has(emoji.name)) {
          byName.set(emoji.name, emoji);
        } else if (emoji.name && emoji.name.startsWith('ui_')) {
          stale.push(emoji);
        }
      }

      for (const emoji of stale) {
        await emoji.delete('Pruning superseded BigOof UI animated emoji').catch(() => {});
      }

      for (const spec of UI_EMOJI_SPECS) {
        let emoji = byName.get(spec.name);
        if (!emoji) {
          const gifBuf = renderAnimatedGifSpec(spec);
          emoji = await client.application.emojis.create({
            attachment: gifBuf,
            name: spec.name
          }).catch(() => null);
        }
        if (emoji) {
          result[spec.key] = emoji.toString();
        }
      }

      if (appId && UI_EMOJI_SPECS.every(s => result[s.key] !== DEFAULT_UI_EMOJIS[s.key])) {
        resolvedCache.set(appId, result);
      }
    } catch {
      // Fall back to standard Unicode icons cleanly when headless or rate-limited
    } finally {
      if (appId) inFlightCache.delete(appId);
    }
    return result;
  })();

  if (appId) inFlightCache.set(appId, job);
  return job;
}

function getCachedUiEmojis(client = null) {
  const appId = client?.application?.id || client?.user?.id;
  if (appId && resolvedCache.has(appId)) {
    return resolvedCache.get(appId);
  }
  if (resolvedCache.size > 0) {
    return resolvedCache.values().next().value;
  }
  return { ...DEFAULT_UI_EMOJIS };
}

function resolveUiEmojis(ui, client = null) {
  return { ...getCachedUiEmojis(client), ...(ui || {}) };
}

// ── Shared Display Formatters (Zero Duplication Across Modules) ───

function getBotAvatarUrl(client = null) {
  return typeof client?.user?.displayAvatarURL === 'function'
    ? client.user.displayAvatarURL({ size: 256 })
    : undefined;
}

function formatExecMetrics({ timeMs = null, timeSec = null, memBytes = null, memMb = null } = {}) {
  const parts = [];

  if (timeMs !== null && timeMs !== undefined && Number.isFinite(Number(timeMs))) {
    const ms = Number(timeMs);
    parts.push(ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${Math.round(ms)} ms`);
  } else if (timeSec !== null && timeSec !== undefined && Number.isFinite(Number(timeSec))) {
    const sec = Number(timeSec);
    parts.push(sec >= 1 ? `${sec.toFixed(2)}s` : `${Math.round(sec * 1000)} ms`);
  }

  let bytes = null;
  if (memBytes !== null && memBytes !== undefined && Number.isFinite(Number(memBytes))) {
    bytes = Number(memBytes);
  } else if (memMb !== null && memMb !== undefined && Number.isFinite(Number(memMb))) {
    bytes = Math.round(Number(memMb) * 1048576);
  }

  if (bytes !== null && bytes > 0) {
    if (bytes < 1048576) {
      parts.push(`${Math.max(1, Math.round(bytes / 1024))} KB`);
    } else {
      parts.push(`${(bytes / 1048576).toFixed(1)} MB`);
    }
  }

  return parts;
}

module.exports = {
  DEFAULT_UI_EMOJIS,
  UI_EMOJI_SPECS,
  getUiEmojis,
  getCachedUiEmojis,
  resolveUiEmojis,
  getBotAvatarUrl,
  formatExecMetrics,
  renderAnimatedGifSpec
};
