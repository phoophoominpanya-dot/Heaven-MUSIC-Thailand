import type { TrackItem } from '../types/music';

export interface CustomUserProfile {
  displayName: string;
  handle: string;
  bio: string;
  accentColor: string;
  avatarDataUrl: string;
  bannerDataUrl: string;
  updatedAt: number;
}

export interface PersonalMusicStats {
  totalPlays: number;
  favoritesCount: number;
  playlistsCount: number;
  topArtists: Array<{ name: string; count: number; artwork: string }>;
  topTracks: Array<{ track: TrackItem; count: number }>;
}

const PROFILE_STORAGE_KEY = 'heaven_custom_profile_v1';
const PLAY_COUNTS_STORAGE_KEY = 'heaven_track_play_counts_v1';

export const PROFILE_ACCENT_SWATCHES = [
  { label: 'Rose', value: '#f43f5e' },
  { label: 'Violet', value: '#8b5cf6' },
  { label: 'Ocean', value: '#0ea5e9' },
  { label: 'Emerald', value: '#10b981' },
  { label: 'Amber', value: '#f59e0b' },
  { label: 'Slate', value: '#64748b' },
];

export function sanitizeImageSrc(src?: string): string {
  if (!src) return '';
  const trimmed = src.trim();
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/.test(trimmed)) {
    return trimmed;
  }
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  return '';
}

export function sanitizeAccentHex(hex?: string): string {
  const clean = (hex || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean;
  return '#f43f5e';
}

export function loadCustomProfile(fallbackName = 'Heaven Listener', fallbackHandle = '@listener', fallbackBio = '', fallbackAccent = '#f43f5e'): CustomUserProfile {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CustomUserProfile>;
      return {
        displayName: (parsed.displayName || fallbackName).trim().slice(0, 60) || 'Heaven Listener',
        handle: (parsed.handle || fallbackHandle).trim().slice(0, 32) || '@listener',
        bio: (parsed.bio ?? fallbackBio).trim().slice(0, 180),
        accentColor: sanitizeAccentHex(parsed.accentColor || fallbackAccent),
        avatarDataUrl: sanitizeImageSrc(parsed.avatarDataUrl),
        bannerDataUrl: sanitizeImageSrc(parsed.bannerDataUrl),
        updatedAt: Number(parsed.updatedAt || Date.now()),
      };
    }
  } catch {
    // ignore corrupted storage
  }
  return {
    displayName: fallbackName,
    handle: fallbackHandle,
    bio: fallbackBio,
    accentColor: sanitizeAccentHex(fallbackAccent),
    avatarDataUrl: '',
    bannerDataUrl: '',
    updatedAt: Date.now(),
  };
}

export function saveCustomProfile(profile: CustomUserProfile): { ok: boolean; error?: string } {
  const clean: CustomUserProfile = {
    displayName: (profile.displayName || 'Heaven Listener').trim().slice(0, 60) || 'Heaven Listener',
    handle: (profile.handle || '@listener').trim().slice(0, 32) || '@listener',
    bio: (profile.bio || '').trim().slice(0, 180),
    accentColor: sanitizeAccentHex(profile.accentColor),
    avatarDataUrl: sanitizeImageSrc(profile.avatarDataUrl),
    bannerDataUrl: sanitizeImageSrc(profile.bannerDataUrl),
    updatedAt: Date.now(),
  };
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(clean));
    return { ok: true };
  } catch {
    // Try saving without banner if quota exceeded
    try {
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify({ ...clean, bannerDataUrl: '' }));
      return { ok: false, error: 'Image size exceeded storage limit. Saved without banner.' };
    } catch {
      return { ok: false, error: 'Storage is full. Please choose a smaller image.' };
    }
  }
}

export function loadPlayCountsMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(PLAY_COUNTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) out[k] = n;
    }
    return out;
  } catch {
    return {};
  }
}

export function computePersonalMusicStats(params: {
  totalPlays: number;
  recentlyPlayed: TrackItem[];
  favorites: TrackItem[];
  playlistsCount: number;
}): PersonalMusicStats {
  const counts = loadPlayCountsMap();
  const trackMap = new Map<string, { track: TrackItem; count: number }>();
  const artistMap = new Map<string, { name: string; count: number; artwork: string }>();

  // Combine recentlyPlayed + favorites so stats stay rich even on fresh devices
  const combined = [...params.recentlyPlayed, ...params.favorites];
  const seenRecent = new Set<string>();

  for (let i = 0; i < combined.length; i++) {
    const tr = combined[i];
    if (!tr || !tr.id || !tr.title) continue;
    const isFavOnly = i >= params.recentlyPlayed.length;
    const weight = counts[tr.id] ?? (isFavOnly ? 1 : Math.max(1, Math.min(4, Math.ceil((params.recentlyPlayed.length - i) / 5))));

    const existing = trackMap.get(tr.id);
    if (!existing) {
      trackMap.set(tr.id, { track: tr, count: weight });
    } else if (!isFavOnly && !seenRecent.has(tr.id)) {
      existing.count += 1;
    }
    if (!isFavOnly) seenRecent.add(tr.id);

    const primaryArtist = (tr.artist || 'Artist').split(/\s*(?:,|&|\bfeat\.?|\bft\.?)\s*/i)[0]?.trim() || 'Artist';
    const aKey = primaryArtist.toLowerCase();
    const aPrev = artistMap.get(aKey);
    if (!aPrev) {
      artistMap.set(aKey, { name: primaryArtist, count: weight, artwork: tr.artwork || '' });
    } else {
      aPrev.count += weight;
      if (!aPrev.artwork && tr.artwork) aPrev.artwork = tr.artwork;
    }
  }

  const topTracks = Array.from(trackMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  const topArtists = Array.from(artistMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  return {
    totalPlays: Math.max(params.totalPlays, params.recentlyPlayed.length),
    favoritesCount: params.favorites.length,
    playlistsCount: params.playlistsCount,
    topArtists,
    topTracks,
  };
}

/**
 * Resizes and compresses a user-selected image file client-side before persisting to localStorage.
 */
export async function resizeImageFileToDataUrl(
  file: File,
  maxWidth: number,
  maxHeight: number,
  quality = 0.82
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select a valid image file (PNG, JPG, or WebP).');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxWidth / Math.max(1, img.width), maxHeight / Math.max(1, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');
    ctx.drawImage(img, 0, 0, width, height);

    const webp = canvas.toDataURL('image/webp', quality);
    if (webp.startsWith('data:image/webp')) return webp;
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function loadCanvasImage(src?: string): Promise<HTMLImageElement | null> {
  const safe = sanitizeImageSrc(src);
  if (!safe) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 3000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = safe;
  });
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 0 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

/**
 * Generates a high-resolution (1080×1350) PNG share card via HTML5 Canvas with zero external dependency.
 */
export async function renderProfileShareCardPng(
  profile: CustomUserProfile,
  stats: PersonalMusicStats,
  lang: 'th' | 'en' = 'th'
): Promise<string> {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported');

  const accent = sanitizeAccentHex(profile.accentColor);
  const [bannerImg, avatarImg] = await Promise.all([
    loadCanvasImage(profile.bannerDataUrl),
    loadCanvasImage(profile.avatarDataUrl),
  ]);

  // Base dark glass gradient background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0a0a0f');
  bg.addColorStop(0.55, '#11111a');
  bg.addColorStop(1, '#09090d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Soft accent radial wash
  const glow = ctx.createRadialGradient(W * 0.8, 180, 40, W * 0.8, 180, 640);
  glow.addColorStop(0, `${accent}55`);
  glow.addColorStop(1, `${accent}00`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Outer card frame
  const pad = 64;
  drawRoundedRect(ctx, pad, pad, W - pad * 2, H - pad * 2, 48);
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Banner inside card
  ctx.save();
  drawRoundedRect(ctx, pad, pad, W - pad * 2, 290, 48);
  ctx.clip();
  if (bannerImg) {
    const scale = Math.max((W - pad * 2) / bannerImg.width, 290 / bannerImg.height);
    const dw = bannerImg.width * scale;
    const dh = bannerImg.height * scale;
    ctx.drawImage(bannerImg, pad + (W - pad * 2 - dw) / 2, pad + (290 - dh) / 2, dw, dh);
    const scrim = ctx.createLinearGradient(0, pad, 0, pad + 290);
    scrim.addColorStop(0, 'rgba(9,9,13,0.18)');
    scrim.addColorStop(1, 'rgba(9,9,13,0.82)');
    ctx.fillStyle = scrim;
    ctx.fillRect(pad, pad, W - pad * 2, 290);
  } else {
    const bgBanner = ctx.createLinearGradient(pad, pad, W - pad, pad + 290);
    bgBanner.addColorStop(0, `${accent}bb`);
    bgBanner.addColorStop(1, '#1e1b4b');
    ctx.fillStyle = bgBanner;
    ctx.fillRect(pad, pad, W - pad * 2, 290);
  }
  ctx.restore();

  // Avatar circle overlapping banner edge
  const avX = pad + 116;
  const avY = pad + 290;
  const avR = 82;
  ctx.save();
  ctx.beginPath();
  ctx.arc(avX, avY, avR + 6, 0, Math.PI * 2);
  ctx.fillStyle = '#0e0e14';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(avX, avY, avR, 0, Math.PI * 2);
  ctx.clip();
  if (avatarImg) {
    const scale = Math.max((avR * 2) / avatarImg.width, (avR * 2) / avatarImg.height);
    const dw = avatarImg.width * scale;
    const dh = avatarImg.height * scale;
    ctx.drawImage(avatarImg, avX - dw / 2, avY - dh / 2, dw, dh);
  } else {
    ctx.fillStyle = accent;
    ctx.fillRect(avX - avR, avY - avR, avR * 2, avR * 2);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 64px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const initial = (profile.displayName || 'H').trim().charAt(0).toUpperCase();
    ctx.fillText(initial, avX, avY + 4);
  }
  ctx.restore();

  // Name, Handle, Bio
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 48px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(truncateText(ctx, profile.displayName, W - pad * 2 - 120), pad + 56, avY + 108);

  ctx.fillStyle = 'rgba(255,255,255,0.58)';
  ctx.font = '500 26px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(truncateText(ctx, profile.handle, W - pad * 2 - 120), pad + 56, avY + 170);

  if (profile.bio) {
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.font = '400 26px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(truncateText(ctx, profile.bio, W - pad * 2 - 120), pad + 56, avY + 218);
  }

  // Divider
  const statsY = avY + 286;
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad + 56, statsY);
  ctx.lineTo(W - pad - 56, statsY);
  ctx.stroke();

  // 3 compact stat metrics (tabular layout)
  const metricLabels =
    lang === 'en'
      ? [
          { v: String(stats.totalPlays), l: 'Plays' },
          { v: String(stats.favoritesCount), l: 'Favorites' },
          { v: String(stats.playlistsCount), l: 'Playlists' },
        ]
      : [
          { v: String(stats.totalPlays), l: 'เล่นทั้งหมด' },
          { v: String(stats.favoritesCount), l: 'รายการโปรด' },
          { v: String(stats.playlistsCount), l: 'เพลย์ลิสต์' },
        ];
  const colW = (W - pad * 2 - 112) / 3;
  metricLabels.forEach((m, i) => {
    const x = pad + 56 + i * colW;
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 44px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(m.v, x, statsY + 34);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = '500 22px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(m.l, x, statsY + 90);
  });

  // Top Artists section
  let curY = statsY + 168;
  ctx.fillStyle = accent;
  ctx.font = '600 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(lang === 'en' ? 'Top Artists' : 'ศิลปินที่ฟังบ่อย', pad + 56, curY);
  curY += 44;

  const artistsToShow = stats.topArtists.slice(0, 4);
  if (artistsToShow.length === 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = '400 24px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(lang === 'en' ? 'Play songs to build your listening profile' : 'ฟังเพลงเพื่อสร้างสถิติศิลปินของคุณ', pad + 56, curY);
    curY += 48;
  } else {
    artistsToShow.forEach((a, idx) => {
      ctx.fillStyle = 'rgba(255,255,255,0.42)';
      ctx.font = '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(`0${idx + 1}`, pad + 56, curY);
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 28px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(truncateText(ctx, a.name, 620), pad + 114, curY - 2);
      ctx.fillStyle = 'rgba(255,255,255,0.48)';
      ctx.textAlign = 'right';
      ctx.font = '500 22px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(`${a.count}`, W - pad - 56, curY + 2);
      ctx.textAlign = 'left';
      curY += 50;
    });
  }

  // Top Tracks section
  curY += 28;
  ctx.fillStyle = accent;
  ctx.font = '600 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(lang === 'en' ? 'Top Tracks' : 'เพลงที่ฟังบ่อย', pad + 56, curY);
  curY += 44;

  const tracksToShow = stats.topTracks.slice(0, 4);
  if (tracksToShow.length === 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = '400 24px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(lang === 'en' ? 'Your favorite tracks will appear here' : 'เพลงที่เล่นบ่อยจะแสดงที่นี่', pad + 56, curY);
  } else {
    tracksToShow.forEach((item, idx) => {
      ctx.fillStyle = 'rgba(255,255,255,0.42)';
      ctx.font = '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(`0${idx + 1}`, pad + 56, curY);
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 26px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(truncateText(ctx, item.track.title, 580), pad + 114, curY - 2);
      ctx.fillStyle = 'rgba(255,255,255,0.52)';
      ctx.font = '400 20px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(truncateText(ctx, item.track.artist, 580), pad + 114, curY + 28);
      curY += 66;
    });
  }

  // Subtle footer wordmark
  ctx.fillStyle = 'rgba(255,255,255,0.42)';
  ctx.font = '600 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Heaven Music', pad + 56, H - pad - 62);

  return canvas.toDataURL('image/png');
}

export function buildProfileShareText(
  profile: CustomUserProfile,
  stats: PersonalMusicStats,
  lang: 'th' | 'en' = 'th'
): string {
  const lines: string[] = [
    `${profile.displayName} (${profile.handle}) · Heaven Music`,
  ];
  if (profile.bio) lines.push(profile.bio);
  lines.push(
    lang === 'en'
      ? `Total Plays: ${stats.totalPlays} · Favorites: ${stats.favoritesCount}`
      : `เล่นทั้งหมด: ${stats.totalPlays} เพลง · รายการโปรด: ${stats.favoritesCount} เพลง`
  );
  if (stats.topArtists.length > 0) {
    lines.push(
      `${lang === 'en' ? 'Top Artists' : 'ศิลปินยอดฮิต'}: ${stats.topArtists.slice(0, 3).map((a) => a.name).join(', ')}`
    );
  }
  if (stats.topTracks.length > 0) {
    lines.push(
      `${lang === 'en' ? 'Top Tracks' : 'เพลงยอดฮิต'}: ${stats.topTracks.slice(0, 3).map((t) => t.track.title).join(', ')}`
    );
  }
  return lines.join('\n');
}
