import type { AppLanguage } from '../i18n/useTranslation';
import { getPinnedArtistPortrait } from '../utils/mediaCache';
import type {
  AlbumDetail,
  ArtistPlaylistItem,
  ArtistProfile,
  MusicVideoItem,
} from '../types/music';

export function getMockAlbumDetail(_albumId: string): AlbumDetail | null {
  return null;
}

export function getShowcaseArtistIfMatched(_name: string): ArtistProfile | null {
  return null;
}

/**
 * Enrich any real API artist profile so secondary Apple Music categories (Playlists,
 * descriptions, fallback MVs when API returns none) render gracefully using real artwork only.
 */
export function enrichArtistProfile(profile: ArtistProfile, lang: AppLanguage = 'th'): ArtistProfile {
  const safeName = profile?.name || 'Artist';
  const safeAlbums = Array.isArray(profile?.albums) ? profile.albums : [];
  const safeTracks = Array.isArray(profile?.tracks) ? profile.tracks : [];
  const safeSingles = Array.isArray(profile?.singlesAndEps) ? profile.singlesAndEps : [];
  const safeLive = Array.isArray(profile?.liveAlbums) ? profile.liveAlbums : [];
  const safeCompilations = Array.isArray(profile?.compilations) ? profile.compilations : [];
  const safeAppearsOn = Array.isArray(profile?.appearsOn) ? profile.appearsOn : [];
  const safeVideos = Array.isArray(profile?.musicVideos) ? profile.musicVideos : [];
  const safePlaylists = Array.isArray(profile?.artistPlaylists) ? profile.artistPlaylists : [];

  const primaryArt = safeAlbums[0]?.artwork || safeSingles[0]?.artwork || safeTracks[0]?.artwork || profile?.artwork || '';
  const secondaryArt =
    safeAlbums[1]?.artwork ||
    safeSingles[0]?.artwork ||
    safeTracks[1]?.artwork ||
    primaryArt;
  const thirdArt = safeTracks[2]?.artwork || secondaryArt || primaryArt;

  const builtPlaylists: ArtistPlaylistItem[] =
    safePlaylists.length > 0
      ? safePlaylists
      : safeTracks.length > 0
      ? [
          {
            id: `pl-essentials-${safeName}`,
            title: `${safeName} Essentials`,
            subtitle:
              lang === 'en'
                ? `Top hits and signature tracks by ${safeName}`
                : `รวมเพลงฮิตและแทร็กเด่นของ ${safeName}`,
            artwork: primaryArt,
            tracks: safeTracks.slice(0, 8),
          },
          ...(safeTracks.length >= 4
            ? [
                {
                  id: `pl-deep-${safeName}`,
                  title: `${safeName}: Deep Cuts & Replay`,
                  subtitle:
                    lang === 'en'
                      ? 'Continuous playback with seamless flow'
                      : 'ฟังยาวต่อเนื่องแบบไม่สะดุด',
                  artwork: secondaryArt,
                  tracks: [...safeTracks.slice(3), ...safeTracks.slice(0, 3)],
                },
              ]
            : []),
        ]
      : [];

  const enrichedAlbums = safeAlbums.map((alb, idx) => ({
    ...alb,
    description:
      alb?.description ||
      (idx === 0
        ? lang === 'en'
          ? `Featured album from ${safeName} (${alb?.year || 'Latest'}) showcasing signature sound and storytelling${
              alb?.trackCount ? ` across ${alb.trackCount} tracks` : ''
            }.`
          : `อัลบั้มเด่นจาก ${safeName} (${alb?.year || 'ล่าสุด'}) ที่รวบรวมซาวด์และเรื่องราวอันเป็นเอกลักษณ์ไว้ครบถ้วน${
              alb?.trackCount ? ` จำนวน ${alb.trackCount} แทร็ก` : ''
            }`
        : undefined),
  }));

  const fallbackMvs: MusicVideoItem[] =
    safeVideos.length > 0
      ? safeVideos
      : safeTracks.slice(0, 3).map((t, idx) => ({
          id: `mv-fallback-${t.id}`,
          title: `${t.title} (Official Video)`,
          artist: safeName,
          artwork: [t.artwork || primaryArt, secondaryArt, thirdArt][idx % 3] || primaryArt,
          year: safeAlbums[0]?.year || '2025',
          duration: t.duration || 210,
          track: t,
        }));

  const pinnedArt = getPinnedArtistPortrait(safeName);
  const lockedArt = pinnedArt || profile?.artwork || profile?.heroBackdrop || primaryArt;
  const resolvedMotionVideo =
    profile?.motionVideoUrl ||
    safeVideos.find((mv) => Boolean(mv?.previewUrl))?.previewUrl ||
    fallbackMvs.find((mv) => Boolean(mv?.previewUrl))?.previewUrl;

  return {
    ...profile,
    name: safeName,
    genre: profile?.genre || 'Music',
    bio: profile?.bio || '',
    artwork: lockedArt,
    heroBackdrop: lockedArt,
    heroIsWide: pinnedArt ? false : profile?.heroIsWide,
    motionVideoUrl: resolvedMotionVideo,
    tracks: safeTracks,
    albums: enrichedAlbums,
    singlesAndEps: safeSingles,
    liveAlbums: safeLive,
    compilations: safeCompilations,
    appearsOn: safeAppearsOn,
    musicVideos: fallbackMvs,
    artistPlaylists: builtPlaylists,
  };
}
