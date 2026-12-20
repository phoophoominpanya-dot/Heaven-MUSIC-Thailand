export function cleanSlugSegment(input: string): string {
  return input
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\s+(feat\.|ft\.|with|prod\.?)\s+.*$/i, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Generates a direct Genius lyrics URL from track title & artist,
 * or falls back cleanly to Genius search when non-Latin characters cannot form an ASCII slug.
 */
export function buildGeniusLyricsUrl(title: string, artist: string): string {
  const cleanTitle = title.trim();
  const cleanArtist = artist.split(',')[0]?.trim() || artist.trim();
  const artistSlug = cleanSlugSegment(cleanArtist);
  const titleSlug = cleanSlugSegment(cleanTitle);

  if (artistSlug && titleSlug) {
    const formattedArtist =
      artistSlug.charAt(0).toUpperCase() + artistSlug.slice(1).toLowerCase();
    return `https://genius.com/${formattedArtist}-${titleSlug.toLowerCase()}-lyrics`;
  }

  const query = encodeURIComponent([cleanArtist, cleanTitle].filter(Boolean).join(' ').trim());
  return `https://genius.com/search?q=${query}`;
}

/**
 * Steps sync offset in crisp 0.1s increments without IEEE-754 float drift.
 */
export function stepSyncOffset(
  currentSec: number,
  deltaSec: number,
  minSec = -10,
  maxSec = 10
): number {
  const next = Math.round((currentSec + deltaSec) * 10) / 10;
  const clamped = Math.max(minSec, Math.min(maxSec, next));
  return Math.abs(clamped) < 0.001 ? 0 : clamped;
}

export function formatSyncOffsetLabel(offsetSec: number): string {
  const rounded = Math.round(offsetSec * 10) / 10;
  if (Math.abs(rounded) < 0.05) return '0.0s';
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)}s`;
}

function rgbToHslQuick(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: h * 60, s, l };
}

/**
 * Extracts 3 natural dominant colors from album artwork pixel data (RGBA Uint8ClampedArray).
 * Preserves authentic artwork mood without boosting colors into garish neon saturation.
 */
export function extractNaturalCoverColors(pixelData: ArrayLike<number>): [string, string, string] {
  interface Bucket {
    rSum: number;
    gSum: number;
    bSum: number;
    weight: number;
    hue: number;
  }

  const buckets = new Map<string, Bucket>();

  for (let i = 0; i + 3 < pixelData.length; i += 4) {
    const a = pixelData[i + 3];
    if (a < 110) continue;
    const r = pixelData[i];
    const g = pixelData[i + 1];
    const b = pixelData[i + 2];
    const { h, s, l } = rgbToHslQuick(r, g, b);
    if (l < 0.08 || l > 0.9) continue;

    // Coarse color bucket so dominant natural tones group organically
    const rq = Math.round(r / 32);
    const gq = Math.round(g / 32);
    const bq = Math.round(b / 32);
    const key = `${rq}-${gq}-${bq}`;

    // Moderate weight preference for colorful areas without over-amplifying tiny neon specs
    const weight = 1 + s * 1.4 + (1 - Math.abs(l - 0.45)) * 0.6;
    const existing = buckets.get(key);
    if (existing) {
      existing.rSum += r * weight;
      existing.gSum += g * weight;
      existing.bSum += b * weight;
      existing.weight += weight;
    } else {
      buckets.set(key, {
        rSum: r * weight,
        gSum: g * weight,
        bSum: b * weight,
        weight,
        hue: h,
      });
    }
  }

  const sorted = Array.from(buckets.values()).sort((a, b) => b.weight - a.weight);
  const picked: Array<{ r: number; g: number; b: number; hue: number }> = [];

  for (const cand of sorted) {
    const r = Math.round(cand.rSum / cand.weight);
    const g = Math.round(cand.gSum / cand.weight);
    const b = Math.round(cand.bSum / cand.weight);
    const farEnough = picked.every((p) => {
      const dr = p.r - r;
      const dg = p.g - g;
      const db = p.b - b;
      return Math.sqrt(dr * dr + dg * dg + db * db) >= 42;
    });
    if (farEnough || picked.length === 0) {
      picked.push({ r, g, b, hue: cand.hue });
      if (picked.length === 3) break;
    }
  }

  // Fill to 3 distinct muted natural hues if artwork is nearly monochrome
  const fallbacks: Array<{ r: number; g: number; b: number }> = [
    { r: 58, g: 58, b: 74 },
    { r: 44, g: 52, b: 68 },
    { r: 68, g: 52, b: 64 },
  ];

  while (picked.length < 3) {
    if (picked.length === 1) {
      const base = picked[0];
      picked.push({
        r: Math.max(24, Math.min(210, Math.round(base.r * 0.78 + 18))),
        g: Math.max(24, Math.min(210, Math.round(base.g * 0.82 + 14))),
        b: Math.max(24, Math.min(210, Math.round(base.b * 0.9 + 20))),
        hue: base.hue,
      });
    } else if (picked.length === 2) {
      const base = picked[0];
      picked.push({
        r: Math.max(20, Math.min(200, Math.round(base.r * 0.65 + 24))),
        g: Math.max(20, Math.min(200, Math.round(base.g * 0.68 + 20))),
        b: Math.max(20, Math.min(200, Math.round(base.b * 0.75 + 28))),
        hue: base.hue,
      });
    } else {
      const fb = fallbacks[picked.length];
      picked.push({ ...fb, hue: 0 });
    }
  }

  return [
    `rgb(${picked[0].r}, ${picked[0].g}, ${picked[0].b})`,
    `rgb(${picked[1].r}, ${picked[1].g}, ${picked[1].b})`,
    `rgb(${picked[2].r}, ${picked[2].g}, ${picked[2].b})`,
  ];
}
