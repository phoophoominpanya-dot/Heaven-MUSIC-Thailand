import { useEffect, useState } from 'react';
import { resolveArtworkSrc } from '../utils/apiBase';

export interface DynamicAccentTheme {
  hex: string;
  rgb: string;
  shade300: string;
  shade400: string;
  shade500: string;
  shade600: string;
  softBg: string;
  glowBg: string;
  avgBrightness: number;
  vibrantPalette: string[];
  vibrantRgbPalette: Array<[number, number, number]>;
}

const themeCache = new Map<string, DynamicAccentTheme>();

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function clampVibrantHsl(h: number, s: number, l: number): [number, number, number] {
  const safeH = ((h % 360) + 360) % 360;
  // Vibrant Color Extraction rules: S in 75-95%, L in 45-60% (never muddy/dark < 40%)
  const safeS = clamp(s, 75, 95);
  const safeL = clamp(l, 45, 60);
  return [safeH, safeS, safeL];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }

  return [h * 360, s * 100, l * 100];
}

function hslToRgb(hDeg: number, sPct: number, lPct: number): [number, number, number] {
  const h = (((hDeg % 360) + 360) % 360) / 360;
  const s = clamp(sPct, 0, 100) / 100;
  const l = clamp(lPct, 0, 100) / 100;

  if (s === 0) {
    const val = Math.round(l * 255);
    return [val, val, val];
  }

  const hue2rgb = (p: number, q: number, tInput: number) => {
    let t = tInput;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((x) => clamp(Math.round(x), 0, 255).toString(16).padStart(2, '0')).join('')}`;
}

function parseHexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r + g + b)) return [r, g, b];
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r + g + b)) return [r, g, b];
  }
  return [244, 63, 94];
}

function hueDistance(a: number, b: number): number {
  const d = Math.abs((((a - b) % 360) + 360) % 360);
  return Math.min(d, 360 - d);
}

function buildVibrantPaletteFromHue(h: number, s: number, l: number): Array<[number, number, number]> {
  const [bh, bs, bl] = clampVibrantHsl(h, s, l);
  return [
    hslToRgb(bh, bs, bl),
    hslToRgb(bh + 32, clamp(bs + 4, 75, 95), clamp(bl + 4, 46, 60)),
    hslToRgb(bh - 34, clamp(bs - 2, 75, 95), clamp(bl - 3, 45, 58)),
    hslToRgb(bh + 64, clamp(bs, 75, 95), clamp(bl + 2, 45, 60)),
  ];
}

function buildThemeFromHsl(
  h: number,
  s: number,
  l: number,
  avgBrightness = 0.5,
  customVibrantRgb?: Array<[number, number, number]>
): DynamicAccentTheme {
  const [baseH, baseS, baseL] = clampVibrantHsl(h, s, l);

  const [r500, g500, b500] = hslToRgb(baseH, baseS, baseL);
  const [r400, g400, b400] = hslToRgb(baseH, baseS, clamp(baseL + 8, 52, 68));
  const [r300, g300, b300] = hslToRgb(baseH, clamp(baseS - 4, 70, 92), clamp(baseL + 16, 64, 78));
  const [r600, g600, b600] = hslToRgb(baseH, clamp(baseS + 3, 75, 95), clamp(baseL - 6, 40, 52));

  const vibrantRgbPalette =
    customVibrantRgb && customVibrantRgb.length >= 4
      ? customVibrantRgb.slice(0, 4)
      : buildVibrantPaletteFromHue(baseH, baseS, baseL);

  return {
    hex: rgbToHex(r500, g500, b500),
    rgb: `${r500}, ${g500}, ${b500}`,
    shade300: rgbToHex(r300, g300, b300),
    shade400: rgbToHex(r400, g400, b400),
    shade500: rgbToHex(r500, g500, b500),
    shade600: rgbToHex(r600, g600, b600),
    softBg: `rgba(${r500}, ${g500}, ${b500}, 0.16)`,
    glowBg: `rgba(${r500}, ${g500}, ${b500}, 0.34)`,
    avgBrightness,
    vibrantPalette: vibrantRgbPalette.map(([r, g, b]) => rgbToHex(r, g, b)),
    vibrantRgbPalette,
  };
}

function buildThemeFromHex(hex: string): DynamicAccentTheme {
  const [r, g, b] = parseHexToRgb(hex);
  const [h, s, l] = rgbToHsl(r, g, b);
  return buildThemeFromHsl(h, s || 86, l || 54, 0.5);
}

/**
 * Extracts 4 distinct highest-saturation vibrant colors from pixel data (never muddy average gray).
 * Forces HSL Saturation 75-95% and Lightness 45-60%.
 */
export function extractVibrantPaletteFromImageData(data: Uint8ClampedArray): {
  palette: Array<[number, number, number]>;
  primaryHsl: [number, number, number];
  avgBrightness: number;
  maxSatSeen: number;
} {
  interface ColorCandidate {
    h: number;
    s: number;
    l: number;
    score: number;
  }

  // Group into 36 hue buckets (10° each) keeping the highest-saturation vivid peak in each bucket
  const buckets = new Array<{
    score: number;
    bestH: number;
    bestS: number;
    bestL: number;
  }>(36);
  for (let i = 0; i < 36; i++) {
    buckets[i] = { score: 0, bestH: i * 10, bestS: 0, bestL: 52 };
  }

  let lumSum = 0;
  let opaqueCount = 0;
  let maxSatSeen = 0;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 180) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    lumSum += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    opaqueCount += 1;

    const [h, s, l] = rgbToHsl(r, g, b);
    if (s > maxSatSeen) maxSatSeen = s;

    // Exclude near-black, pure white, and desaturated gray pixels
    if (l < 12 || l > 90 || s < 22) continue;

    // Pure vibrance weighting: strongly reward highest saturation & lively mid-tones
    const midScore = 1 - Math.abs(l - 50) / 50;
    const pixelScore = Math.pow(s / 100, 1.8) * (0.4 + 0.6 * Math.max(0.12, midScore));
    const binIdx = Math.floor((((h % 360) + 360) % 360) / 10) % 36;
    const bucket = buckets[binIdx];
    bucket.score += pixelScore;
    if (s > bucket.bestS || (s === bucket.bestS && midScore > 0.5)) {
      bucket.bestH = h;
      bucket.bestS = s;
      bucket.bestL = l;
    }
  }

  const avgBrightness = opaqueCount > 0 ? clamp(lumSum / opaqueCount, 0, 1) : 0.5;

  const ranked: ColorCandidate[] = buckets
    .filter((b) => b.score > 0.05 && b.bestS >= 22)
    .map((b) => ({ h: b.bestH, s: b.bestS, l: b.bestL, score: b.score * (0.5 + b.bestS / 100) }))
    .sort((a, b) => b.score - a.score);

  if (!ranked.length || maxSatSeen < 20) {
    // Monochrome / B&W cover -> vivid luminous electric indigo-blue quartet
    const fallbackPalette = buildVibrantPaletteFromHue(224, 86, 55);
    return {
      palette: fallbackPalette,
      primaryHsl: [224, 86, 55],
      avgBrightness,
      maxSatSeen,
    };
  }

  // Pick up to 4 well-separated vibrant peaks (min 24° apart when possible)
  const chosen: ColorCandidate[] = [];
  for (const cand of ranked) {
    if (chosen.length >= 4) break;
    if (chosen.every((c) => hueDistance(c.h, cand.h) >= 24)) {
      chosen.push(cand);
    }
  }
  // Fill remaining slots with analogous harmonic shifts around the strongest vibrant peak
  const primary = chosen[0];
  const shifts = [38, -42, 86, 145];
  let shiftIdx = 0;
  while (chosen.length < 4) {
    const h = (primary.h + shifts[shiftIdx % shifts.length] + 360) % 360;
    chosen.push({
      h,
      s: clamp(primary.s * 1.05, 78, 94),
      l: clamp(50 + (shiftIdx % 2 === 0 ? 5 : -3), 45, 60),
      score: 0,
    });
    shiftIdx++;
  }

  const clampedPalette = chosen.slice(0, 4).map((c) => {
    const [ch, cs, cl] = clampVibrantHsl(c.h, c.s * 1.15, c.l);
    return hslToRgb(ch, cs, cl);
  });

  const primaryHsl = clampVibrantHsl(primary.h, primary.s * 1.15, primary.l);
  return { palette: clampedPalette, primaryHsl, avgBrightness, maxSatSeen };
}

function applyThemeToDocument(theme: DynamicAccentTheme) {
  const root = document.documentElement;
  root.style.setProperty('--color-rose-300', theme.shade300);
  root.style.setProperty('--color-rose-400', theme.shade400);
  root.style.setProperty('--color-rose-500', theme.shade500);
  root.style.setProperty('--color-rose-600', theme.shade600);
  root.style.setProperty('--heaven-accent', theme.shade500);
  root.style.setProperty('--heaven-accent-light', theme.shade400);
  root.style.setProperty('--heaven-accent-soft', theme.softBg);
  root.style.setProperty('--heaven-accent-glow', theme.glowBg);
  root.style.setProperty('--heaven-accent-rgb', theme.rgb);
}

/**
 * Extracts a vivid, high-saturation vibrant palette and accent theme from an artwork URL.
 * Pass `syncGlobalDocument = false` when inspecting albums/artists so the playing track's
 * global CSS theme stays intact.
 */
export function useTrackAccentColor(
  artworkUrl: string | undefined,
  fallbackHex: string,
  batterySaver: boolean,
  syncGlobalDocument = true
): DynamicAccentTheme {
  const fallbackTheme = buildThemeFromHex(fallbackHex || '#f43f5e');
  const [theme, setTheme] = useState<DynamicAccentTheme>(fallbackTheme);

  // Sync fallback immediately when idle or batterySaver is active
  useEffect(() => {
    if (batterySaver || !artworkUrl) {
      const next = buildThemeFromHex(fallbackHex || '#f43f5e');
      setTheme(next);
      if (syncGlobalDocument) applyThemeToDocument(next);
    }
  }, [artworkUrl, fallbackHex, batterySaver, syncGlobalDocument]);

  useEffect(() => {
    if (batterySaver || !artworkUrl) return;

    const cached = themeCache.get(artworkUrl);
    if (cached) {
      setTheme(cached);
      if (syncGlobalDocument) applyThemeToDocument(cached);
      return;
    }

    let cancelled = false;
    const proxied = resolveArtworkSrc(artworkUrl);

    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      if (cancelled) return;
      try {
        const canvas = document.createElement('canvas');
        const size = 24;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        const extracted = extractVibrantPaletteFromImageData(data);
        const resolved = buildThemeFromHsl(
          extracted.primaryHsl[0],
          extracted.primaryHsl[1],
          extracted.primaryHsl[2],
          extracted.avgBrightness,
          extracted.palette
        );

        themeCache.set(artworkUrl, resolved);
        if (themeCache.size > 160) {
          const first = themeCache.keys().next().value;
          if (first) themeCache.delete(first);
        }

        if (!cancelled) {
          setTheme(resolved);
          if (syncGlobalDocument) applyThemeToDocument(resolved);
        }
      } catch {
        // ignore canvas errors
      } finally {
        img.onload = null;
        img.onerror = null;
        img.src = '';
      }
    };

    img.onerror = () => {
      img.onload = null;
      img.onerror = null;
      img.src = '';
    };

    img.src = proxied;

    return () => {
      cancelled = true;
      img.onload = null;
      img.onerror = null;
      img.src = '';
    };
  }, [artworkUrl, batterySaver, syncGlobalDocument]);

  return theme;
}
