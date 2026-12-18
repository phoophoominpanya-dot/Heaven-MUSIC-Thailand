import { useEffect, useState } from 'react';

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
}

const themeCache = new Map<string, DynamicAccentTheme>();

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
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
  const h = ((hDeg % 360) + 360) % 360 / 360;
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

function buildThemeFromHsl(h: number, s: number, l: number, avgBrightness = 0.5): DynamicAccentTheme {
  const baseL = clamp(l, 55, 65);
  const baseS = clamp(s, 58, 90);

  const [r500, g500, b500] = hslToRgb(h, baseS, baseL);
  const [r400, g400, b400] = hslToRgb(h, baseS, clamp(baseL + 8, 62, 74));
  const [r300, g300, b300] = hslToRgb(h, clamp(baseS - 6, 45, 88), clamp(baseL + 16, 70, 84));
  const [r600, g600, b600] = hslToRgb(h, clamp(baseS + 4, 58, 92), clamp(baseL - 10, 42, 54));

  return {
    hex: rgbToHex(r500, g500, b500),
    rgb: `${r500}, ${g500}, ${b500}`,
    shade300: rgbToHex(r300, g300, b300),
    shade400: rgbToHex(r400, g400, b400),
    shade500: rgbToHex(r500, g500, b500),
    shade600: rgbToHex(r600, g600, b600),
    softBg: `rgba(${r500}, ${g500}, ${b500}, 0.14)`,
    glowBg: `rgba(${r500}, ${g500}, ${b500}, 0.28)`,
    avgBrightness,
  };
}

function buildThemeFromHex(hex: string): DynamicAccentTheme {
  const [r, g, b] = parseHexToRgb(hex);
  const [h, s, l] = rgbToHsl(r, g, b);
  return buildThemeFromHsl(h, s || 78, l || 58, 0.5);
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
 * Extracts a vivid, legible accent palette and average brightness from an artwork URL.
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
    const proxied = artworkUrl.startsWith('/')
      ? artworkUrl
      : `/api/artwork?url=${encodeURIComponent(artworkUrl)}`;

    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      if (cancelled) return;
      try {
        const canvas = document.createElement('canvas');
        const size = 14;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        // Bucket hues into 24 bins (15 deg each) weighted by vibrance & contrast
        const bins = new Array<{ weight: number; hSin: number; hCos: number; sSum: number; lSum: number }>(24);
        for (let i = 0; i < 24; i++) {
          bins[i] = { weight: 0, hSin: 0, hCos: 0, sSum: 0, lSum: 0 };
        }

        let maxSatSeen = 0;
        let lumSum = 0;
        let opaqueCount = 0;

        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 180) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          lumSum += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
          opaqueCount += 1;

          const [h, s, l] = rgbToHsl(r, g, b);

          if (s > maxSatSeen) maxSatSeen = s;

          // Ignore deep dark shadows, blown-out highlights, and muddy grays for vivid accent extraction
          if (l < 14 || l > 88 || s < 16) continue;

          // Favor vibrant midtones over muddy dark/light tones
          const midtoneScore = 1 - Math.abs(l - 52) / 52;
          const weight = (s / 100) * (0.45 + 0.55 * Math.max(0.1, midtoneScore));
          const binIdx = Math.floor(((h % 360) + 360) % 360 / 15) % 24;
          const rad = (h * Math.PI) / 180;

          bins[binIdx].weight += weight;
          bins[binIdx].hSin += Math.sin(rad) * weight;
          bins[binIdx].hCos += Math.cos(rad) * weight;
          bins[binIdx].sSum += s * weight;
          bins[binIdx].lSum += l * weight;
        }

        const avgBrightness = opaqueCount > 0 ? clamp(lumSum / opaqueCount, 0, 1) : 0.5;

        let bestBin = bins[0];
        for (const bin of bins) {
          if (bin.weight > bestBin.weight) bestBin = bin;
        }

        let resolved: DynamicAccentTheme;
        if (bestBin.weight > 0.2 && maxSatSeen >= 18) {
          const avgHue = ((Math.atan2(bestBin.hSin, bestBin.hCos) * 180) / Math.PI + 360) % 360;
          const avgSat = bestBin.sSum / bestBin.weight;
          const avgLight = bestBin.lSum / bestBin.weight;
          resolved = buildThemeFromHsl(
            avgHue,
            clamp(avgSat * 1.08, 62, 88),
            clamp(avgLight, 56, 65),
            avgBrightness
          );
        } else {
          // Monochrome / B&W cover -> cool ice-blue accent with true cover brightness
          resolved = buildThemeFromHsl(212, 68, 62, avgBrightness);
        }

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
