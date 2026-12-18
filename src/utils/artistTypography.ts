export interface ArtistTypographySpec {
  id: string;
  fontFamily: string;
  fontWeight: number;
  letterSpacing: string;
  textTransform: 'none' | 'uppercase' | 'lowercase';
  fontStyle: 'normal' | 'italic';
  lineHeight: number;
}

const THAI_SCRIPT_RE = /[\u0E00-\u0E7F]/;
const CJK_HANGUL_RE = /[\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/;

function normalizeArtistKey(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\u0E00-\u0E7F]+/g, ' ')
    .trim();
}

const ARTIST_TYPOGRAPHY_PRESETS: Record<string, ArtistTypographySpec> = {
  // Tall condensed iconic uppercase matching Taylor Swift Apple Music signature aesthetic
  'taylor swift': {
    id: 'taylor-swift-condensed',
    fontFamily: "'Antonio', 'Oswald', 'Noto Sans Thai', sans-serif",
    fontWeight: 700,
    letterSpacing: '0.015em',
    textTransform: 'uppercase',
    fontStyle: 'normal',
    lineHeight: 0.96,
  },
  // High-contrast cinematic serif for dark R&B / After Hours aesthetic
  'the weeknd': {
    id: 'weeknd-cinematic',
    fontFamily: "'Cinzel', 'Bodoni Moda', 'Noto Sans Thai', serif",
    fontWeight: 700,
    letterSpacing: '0.07em',
    textTransform: 'uppercase',
    fontStyle: 'normal',
    lineHeight: 1.0,
  },
  // Avant-garde bold display for Billie Eilish
  'billie eilish': {
    id: 'billie-avantgarde',
    fontFamily: "'Syne', 'Outfit', 'Noto Sans Thai', sans-serif",
    fontWeight: 800,
    letterSpacing: '-0.03em',
    textTransform: 'uppercase',
    fontStyle: 'normal',
    lineHeight: 0.98,
  },
  // Lowercase tight geometric sans matching Brat / hyperpop signature
  'charli xcx': {
    id: 'charli-lowercase',
    fontFamily: "'Bricolage Grotesque', 'Outfit', 'Noto Sans Thai', sans-serif",
    fontWeight: 700,
    letterSpacing: '-0.04em',
    textTransform: 'lowercase',
    fontStyle: 'normal',
    lineHeight: 1.02,
  },
  // Editorial italic serif for Lana Del Rey / SZA / Sabrina / Ariana
  'lana del rey': {
    id: 'lana-editorial',
    fontFamily: "'Playfair Display', 'Cormorant Garamond', 'Noto Sans Thai', serif",
    fontWeight: 700,
    letterSpacing: '0.02em',
    textTransform: 'none',
    fontStyle: 'italic',
    lineHeight: 1.02,
  },
  sza: {
    id: 'sza-editorial',
    fontFamily: "'Cormorant Garamond', 'Playfair Display', 'Noto Sans Thai', serif",
    fontWeight: 700,
    letterSpacing: '0.06em',
    textTransform: 'uppercase',
    fontStyle: 'italic',
    lineHeight: 0.98,
  },
  'ariana grande': {
    id: 'ariana-refined',
    fontFamily: "'Bodoni Moda', 'Playfair Display', 'Noto Sans Thai', serif",
    fontWeight: 600,
    letterSpacing: '-0.015em',
    textTransform: 'lowercase',
    fontStyle: 'normal',
    lineHeight: 1.02,
  },
  'sabrina carpenter': {
    id: 'sabrina-retro',
    fontFamily: "'Playfair Display', 'Bodoni Moda', 'Noto Sans Thai', serif",
    fontWeight: 700,
    letterSpacing: '-0.01em',
    textTransform: 'none',
    fontStyle: 'italic',
    lineHeight: 1.02,
  },
  'olivia rodrigo': {
    id: 'olivia-punk-condensed',
    fontFamily: "'Barlow Condensed', 'Antonio', 'Noto Sans Thai', sans-serif",
    fontWeight: 700,
    letterSpacing: '0.03em',
    textTransform: 'uppercase',
    fontStyle: 'italic',
    lineHeight: 0.98,
  },
  // Heavy impact Hip-Hop / Stadium display
  'kendrick lamar': {
    id: 'kendrick-impact',
    fontFamily: "'Anton', 'Oswald', 'Noto Sans Thai', sans-serif",
    fontWeight: 700,
    letterSpacing: '0.02em',
    textTransform: 'uppercase',
    fontStyle: 'normal',
    lineHeight: 0.98,
  },
  'travis scott': {
    id: 'travis-heavy',
    fontFamily: "'Anton', 'Oswald', 'Noto Sans Thai', sans-serif",
    fontWeight: 700,
    letterSpacing: '0.03em',
    textTransform: 'uppercase',
    fontStyle: 'normal',
    lineHeight: 0.98,
  },
  drake: {
    id: 'drake-bold-serif',
    fontFamily: "'Bodoni Moda', 'Cinzel', 'Noto Sans Thai', serif",
    fontWeight: 700,
    letterSpacing: '0.04em',
    textTransform: 'uppercase',
    fontStyle: 'normal',
    lineHeight: 1.0,
  },
  'frank ocean': {
    id: 'frank-editorial',
    fontFamily: "'Cormorant Garamond', 'Playfair Display', 'Noto Sans Thai', serif",
    fontWeight: 600,
    letterSpacing: '-0.02em',
    textTransform: 'lowercase',
    fontStyle: 'italic',
    lineHeight: 1.04,
  },
  'bruno mars': {
    id: 'bruno-showtime',
    fontFamily: "'Playfair Display', 'Cinzel', 'Noto Sans Thai', serif",
    fontWeight: 700,
    letterSpacing: '0.02em',
    textTransform: 'uppercase',
    fontStyle: 'normal',
    lineHeight: 1.0,
  },
  // K-Pop & Modern Pop clean geometric signatures
  newjeans: {
    id: 'newjeans-y2k',
    fontFamily: "'Syne', 'Bricolage Grotesque', 'Noto Sans Thai', sans-serif",
    fontWeight: 800,
    letterSpacing: '-0.03em',
    textTransform: 'none',
    fontStyle: 'normal',
    lineHeight: 1.0,
  },
  blackpink: {
    id: 'blackpink-sharp',
    fontFamily: "'Oswald', 'Antonio', 'Noto Sans Thai', sans-serif",
    fontWeight: 700,
    letterSpacing: '0.06em',
    textTransform: 'uppercase',
    fontStyle: 'normal',
    lineHeight: 0.98,
  },
  aespa: {
    id: 'aespa-futuristic',
    fontFamily: "'Syne', 'Outfit', 'Noto Sans Thai', sans-serif",
    fontWeight: 800,
    letterSpacing: '0.04em',
    textTransform: 'lowercase',
    fontStyle: 'normal',
    lineHeight: 1.0,
  },
  coldplay: {
    id: 'coldplay-clean',
    fontFamily: "'Outfit', 'Google Sans', 'Noto Sans Thai', sans-serif",
    fontWeight: 700,
    letterSpacing: '0.08em',
    textTransform: 'uppercase',
    fontStyle: 'normal',
    lineHeight: 1.02,
  },
  'arctic monkeys': {
    id: 'arctic-indie',
    fontFamily: "'Barlow Condensed', 'Oswald', 'Noto Sans Thai', sans-serif",
    fontWeight: 700,
    letterSpacing: '0.03em',
    textTransform: 'uppercase',
    fontStyle: 'normal',
    lineHeight: 0.98,
  },
  radiohead: {
    id: 'radiohead-alt',
    fontFamily: "'Bricolage Grotesque', 'Outfit', 'Noto Sans Thai', sans-serif",
    fontWeight: 800,
    letterSpacing: '-0.04em',
    textTransform: 'lowercase',
    fontStyle: 'normal',
    lineHeight: 1.0,
  },
};

function hashArtistSeed(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Returns signature display typography for an artist's Hero Title ONLY.
 * All UI chrome, navigation, track rows, and section headings continue using Google Sans + Noto Sans Thai.
 */
export function getArtistTypographySpec(
  artistName: string,
  genre?: string
): ArtistTypographySpec {
  const rawName = String(artistName || '').trim();
  const normalized = normalizeArtistKey(rawName);

  // Thai-script or CJK/Hangul artist names always prioritize native crisp display typography
  if (THAI_SCRIPT_RE.test(rawName)) {
    return {
      id: 'thai-editorial',
      fontFamily: "'Prompt', 'Noto Sans Thai', 'Google Sans', sans-serif",
      fontWeight: 700,
      letterSpacing: '-0.01em',
      textTransform: 'none',
      fontStyle: 'normal',
      lineHeight: 1.06,
    };
  }

  if (CJK_HANGUL_RE.test(rawName)) {
    return {
      id: 'cjk-editorial',
      fontFamily: "'Google Sans', 'Noto Sans Thai', sans-serif",
      fontWeight: 700,
      letterSpacing: '-0.015em',
      textTransform: 'none',
      fontStyle: 'normal',
      lineHeight: 1.05,
    };
  }

  if (normalized && ARTIST_TYPOGRAPHY_PRESETS[normalized]) {
    return ARTIST_TYPOGRAPHY_PRESETS[normalized];
  }

  const g = (genre || '').toLowerCase();

  if (/(r&b|soul|neo|jazz|classical|folk|singer|acoustic|indie)/.test(g)) {
    return {
      id: 'genre-editorial-serif',
      fontFamily: "'Playfair Display', 'Cormorant Garamond', 'Noto Sans Thai', serif",
      fontWeight: 700,
      letterSpacing: '-0.01em',
      textTransform: 'none',
      fontStyle: /jazz|soul|r&b/.test(g) ? 'italic' : 'normal',
      lineHeight: 1.02,
    };
  }

  if (/(hip-hop|hip hop|rap|trap|drill|grime)/.test(g)) {
    return {
      id: 'genre-hiphop-bold',
      fontFamily: "'Anton', 'Oswald', 'Noto Sans Thai', sans-serif",
      fontWeight: 700,
      letterSpacing: '0.02em',
      textTransform: 'uppercase',
      fontStyle: 'normal',
      lineHeight: 0.98,
    };
  }

  if (/(rock|metal|punk|grunge|alternative)/.test(g)) {
    return {
      id: 'genre-rock-condensed',
      fontFamily: "'Barlow Condensed', 'Antonio', 'Noto Sans Thai', sans-serif",
      fontWeight: 700,
      letterSpacing: '0.03em',
      textTransform: 'uppercase',
      fontStyle: 'normal',
      lineHeight: 0.98,
    };
  }

  if (/(electronic|dance|house|techno|edm|synth|k-pop|kpop)/.test(g)) {
    return {
      id: 'genre-electronic-syne',
      fontFamily: "'Syne', 'Bricolage Grotesque', 'Noto Sans Thai', sans-serif",
      fontWeight: 800,
      letterSpacing: '-0.025em',
      textTransform: 'none',
      fontStyle: 'normal',
      lineHeight: 1.0,
    };
  }

  if (/(pop|country)/.test(g)) {
    return {
      id: 'genre-pop-condensed',
      fontFamily: "'Antonio', 'Oswald', 'Noto Sans Thai', sans-serif",
      fontWeight: 700,
      letterSpacing: '0.015em',
      textTransform: 'uppercase',
      fontStyle: 'normal',
      lineHeight: 0.98,
    };
  }

  const fallbackPool: ArtistTypographySpec[] = [
    {
      id: 'fallback-condensed',
      fontFamily: "'Oswald', 'Antonio', 'Noto Sans Thai', sans-serif",
      fontWeight: 700,
      letterSpacing: '0.02em',
      textTransform: 'uppercase',
      fontStyle: 'normal',
      lineHeight: 0.98,
    },
    {
      id: 'fallback-serif',
      fontFamily: "'Bodoni Moda', 'Playfair Display', 'Noto Sans Thai', serif",
      fontWeight: 700,
      letterSpacing: '-0.015em',
      textTransform: 'none',
      fontStyle: 'normal',
      lineHeight: 1.02,
    },
    {
      id: 'fallback-grotesque',
      fontFamily: "'Bricolage Grotesque', 'Outfit', 'Noto Sans Thai', sans-serif",
      fontWeight: 800,
      letterSpacing: '-0.025em',
      textTransform: 'none',
      fontStyle: 'normal',
      lineHeight: 1.0,
    },
  ];

  return fallbackPool[hashArtistSeed(normalized || 'artist') % fallbackPool.length];
}
