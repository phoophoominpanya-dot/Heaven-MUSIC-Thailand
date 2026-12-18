function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function parseRgbTriplet(rgb: string): [number, number, number] {
  const parts = String(rgb || '')
    .split(',')
    .map((n) => Number(n.trim()));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return [
      clamp(Math.round(parts[0]), 0, 255),
      clamp(Math.round(parts[1]), 0, 255),
      clamp(Math.round(parts[2]), 0, 255),
    ];
  }
  return [244, 63, 94];
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b]
    .map((x) => clamp(Math.round(x), 0, 255).toString(16).padStart(2, '0'))
    .join('')}`;
}

export function relativeLuminance(r: number, g: number, b: number): number {
  const linear = [r, g, b].map((v) => {
    const s = clamp(v, 0, 255) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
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

export function isDarkCoverTone(rgb: string, avgBrightness?: number): boolean {
  if (typeof avgBrightness === 'number' && Number.isFinite(avgBrightness)) {
    return avgBrightness < 0.44;
  }
  const [r, g, b] = parseRgbTriplet(rgb);
  return relativeLuminance(r, g, b) < 0.24;
}

export interface AlbumSurfacePalette {
  topBg: string;
  midBg: string;
  bottomBg: string;
  accentHex: string;
  accentTextHex: string;
  accentSoftRgba: string;
  cardBgRgba: string;
  cardBorderRgba: string;
  pageGradientCss: string;
  heroGradientCss: string;
}

export function buildAlbumSurfacePalette(rgb: string): AlbumSurfacePalette {
  const [r, g, b] = parseRgbTriplet(rgb);
  const [h, s] = rgbToHsl(r, g, b);
  const richSat = clamp(s, 36, 78);

  // Guaranteed deep, readable gradient stops matching the dominant cover hue
  let topL = 21;
  while (topL > 11) {
    const [trTest, tgTest, tbTest] = hslToRgb(h, richSat, topL);
    if (relativeLuminance(trTest, tgTest, tbTest) <= 0.1) break;
    topL -= 2;
  }
  const [tr, tg, tb] = hslToRgb(h, richSat, topL);
  const [mr, mg, mb] = hslToRgb(h, clamp(richSat * 0.9, 28, 72), Math.max(9, topL - 6));
  const [br, bg, bb] = hslToRgb(h, clamp(richSat * 0.72, 18, 56), 7);
  const [ar, ag, ab] = hslToRgb(h, clamp(s * 1.05, 58, 88), 54);

  const topBg = rgbToHex(tr, tg, tb);
  const midBg = rgbToHex(mr, mg, mb);
  const bottomBg = rgbToHex(br, bg, bb);
  const accentHex = rgbToHex(ar, ag, ab);
  const accentTextHex = relativeLuminance(ar, ag, ab) > 0.36 ? '#09090c' : '#ffffff';

  return {
    topBg,
    midBg,
    bottomBg,
    accentHex,
    accentTextHex,
    accentSoftRgba: `rgba(${ar}, ${ag}, ${ab}, 0.22)`,
    cardBgRgba: `rgba(${mr}, ${mg}, ${mb}, 0.56)`,
    cardBorderRgba: `rgba(255, 255, 255, 0.14)`,
    pageGradientCss: `radial-gradient(ellipse 90% 55% at 24% 8%, rgba(${ar}, ${ag}, ${ab}, 0.34) 0%, transparent 62%), linear-gradient(180deg, ${topBg} 0%, ${midBg} 42%, ${bottomBg} 100%)`,
    heroGradientCss: `linear-gradient(135deg, rgba(${ar}, ${ag}, ${ab}, 0.36) 0%, rgba(${mr}, ${mg}, ${mb}, 0.78) 100%)`,
  };
}

export interface ArtistAdaptiveTheme {
  useDarkAtmosphere: boolean;
  pageBackgroundCss: string;
  heroFadeBottomColor: string;
  heroSideGradientCss: string;
  surfaceCardBg: string;
  surfaceCardBorder: string;
  accentHex: string;
}

export function buildArtistAdaptiveTheme(
  rgb: string,
  appIsDark: boolean,
  coverBrightness?: number
): ArtistAdaptiveTheme {
  const [r, g, b] = parseRgbTriplet(rgb);
  const [h, s] = rgbToHsl(r, g, b);
  const coverIsDark = isDarkCoverTone(rgb, coverBrightness);
  const useDarkAtmosphere = appIsDark || coverIsDark;

  const [ar, ag, ab] = hslToRgb(h, clamp(s * 1.05, 56, 86), 58);
  const accentHex = rgbToHex(ar, ag, ab);

  if (useDarkAtmosphere) {
    const tintSat = clamp(s * 0.65, 16, 56);
    const [dr, dg, db] = hslToRgb(h, tintSat, coverIsDark ? 10 : 8);
    const [mr, mg, mb] = hslToRgb(h, tintSat * 0.85, coverIsDark ? 15 : 11);
    const [br, bg, bb] = hslToRgb(h, tintSat * 0.55, 6);

    const fadeHex = rgbToHex(dr, dg, db);
    const midHex = rgbToHex(mr, mg, mb);
    const baseHex = rgbToHex(br, bg, bb);

    return {
      useDarkAtmosphere: true,
      pageBackgroundCss: `radial-gradient(ellipse 85% 45% at 70% 8%, rgba(${ar}, ${ag}, ${ab}, ${
        coverIsDark ? '0.24' : '0.16'
      }) 0%, transparent 65%), linear-gradient(180deg, ${midHex} 0%, ${fadeHex} 38%, ${baseHex} 100%)`,
      heroFadeBottomColor: fadeHex,
      heroSideGradientCss: `linear-gradient(90deg, rgba(${dr}, ${dg}, ${db}, 0.82) 0%, rgba(${dr}, ${dg}, ${db}, 0.30) 45%, transparent 100%)`,
      surfaceCardBg: `rgba(${mr}, ${mg}, ${mb}, 0.72)`,
      surfaceCardBorder: 'rgba(255, 255, 255, 0.1)',
      accentHex,
    };
  }

  return {
    useDarkAtmosphere: false,
    pageBackgroundCss: `linear-gradient(180deg, rgba(${r}, ${g}, ${b}, 0.10) 0%, #f5f6f8 36%, #f5f6f8 100%)`,
    heroFadeBottomColor: '#f5f6f8',
    heroSideGradientCss: 'linear-gradient(90deg, rgba(0, 0, 0, 0.45) 0%, rgba(0, 0, 0, 0.16) 45%, transparent 100%)',
    surfaceCardBg: 'rgba(255, 255, 255, 0.92)',
    surfaceCardBorder: 'rgba(228, 228, 231, 0.9)',
    accentHex,
  };
}
