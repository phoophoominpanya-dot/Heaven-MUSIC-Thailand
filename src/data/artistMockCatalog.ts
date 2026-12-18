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
  const primaryArt = profile.albums[0]?.artwork || profile.tracks[0]?.artwork || profile.artwork;
  const secondaryArt =
    profile.albums[1]?.artwork ||
    profile.singlesAndEps?.[0]?.artwork ||
    profile.tracks[1]?.artwork ||
    primaryArt;
  const thirdArt = profile.tracks[2]?.artwork || secondaryArt || primaryArt;

  const builtPlaylists: ArtistPlaylistItem[] =
    profile.artistPlaylists && profile.artistPlaylists.length > 0
      ? profile.artistPlaylists
      : profile.tracks.length > 0
      ? [
          {
            id: `pl-essentials-${profile.name}`,
            title: `${profile.name} Essentials`,
            subtitle:
              lang === 'en'
                ? `Top hits and signature tracks by ${profile.name}`
                : `รวมเพลงฮิตและแทร็กเด่นของ ${profile.name}`,
            artwork: primaryArt,
            tracks: profile.tracks.slice(0, 8),
          },
          ...(profile.tracks.length >= 4
            ? [
                {
                  id: `pl-deep-${profile.name}`,
                  title: `${profile.name}: Deep Cuts & Replay`,
                  subtitle:
                    lang === 'en'
                      ? 'Continuous playback with seamless flow'
                      : 'ฟังยาวต่อเนื่องแบบไม่สะดุด',
                  artwork: secondaryArt,
                  tracks: [...profile.tracks.slice(3), ...profile.tracks.slice(0, 3)],
                },
              ]
            : []),
        ]
      : [];

  const enrichedAlbums = (profile.albums || []).map((alb, idx) => ({
    ...alb,
    description:
      alb.description ||
      (idx === 0
        ? lang === 'en'
          ? `Featured album from ${profile.name} (${alb.year || 'Latest'}) showcasing signature sound and storytelling${
              alb.trackCount ? ` across ${alb.trackCount} tracks` : ''
            }.`
          : `อัลบั้มเด่นจาก ${profile.name} (${alb.year || 'ล่าสุด'}) ที่รวบรวมซาวด์และเรื่องราวอันเป็นเอกลักษณ์ไว้ครบถ้วน${
              alb.trackCount ? ` จำนวน ${alb.trackCount} แทร็ก` : ''
            }`
        : undefined),
  }));

  const fallbackMvs: MusicVideoItem[] =
    profile.musicVideos && profile.musicVideos.length > 0
      ? profile.musicVideos
      : profile.tracks.slice(0, 3).map((t, idx) => ({
          id: `mv-fallback-${t.id}`,
          title: `${t.title} (Official Video)`,
          artist: profile.name,
          artwork: [t.artwork || primaryArt, secondaryArt, thirdArt][idx % 3] || primaryArt,
          year: profile.albums[0]?.year || '2025',
          duration: t.duration || 210,
          track: t,
        }));

  const pinnedArt = getPinnedArtistPortrait(profile.name);
  const lockedArt = pinnedArt || profile.artwork || profile.heroBackdrop || primaryArt;
  const resolvedMotionVideo =
    profile.motionVideoUrl ||
    profile.musicVideos?.find((mv) => Boolean(mv.previewUrl))?.previewUrl ||
    fallbackMvs.find((mv) => Boolean(mv.previewUrl))?.previewUrl;

  return {
    ...profile,
    artwork: lockedArt,
    heroBackdrop: lockedArt,
    heroIsWide: pinnedArt ? false : profile.heroIsWide,
    motionVideoUrl: resolvedMotionVideo,
    albums: enrichedAlbums,
    singlesAndEps: profile.singlesAndEps || [],
    liveAlbums: profile.liveAlbums || [],
    compilations: profile.compilations || [],
    appearsOn: profile.appearsOn || [],
    musicVideos: fallbackMvs,
    artistPlaylists: builtPlaylists,
  };
}
