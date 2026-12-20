export type TrackSource = 'piped' | 'invidious' | 'soundcloud' | 'saavn' | 'audius' | 'resolve';

export interface TrackItem {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  artwork: string;
  source: TrackSource;
  streamUrl?: string;
  videoId?: string;
  fallbackQuery: string;
  trackNumber?: number;
  explicit?: boolean;
  genre?: string;
}

export interface LyricWord {
  text: string;
  start: number;
  end: number;
  spaceAfter?: boolean;
}

export interface LyricLine {
  start: number;
  end: number;
  text: string;
  words: LyricWord[];
  backingText?: string;
  backingWords?: LyricWord[];
  isBackingOnly?: boolean;
  isInstrumental?: boolean;
  translationTh?: string;
  translationEn?: string;
}

export interface LyricsResponse {
  mode: 'word' | 'line' | 'plain' | 'none';
  source: string;
  lines: LyricLine[];
  plainText?: string;
  detectedLang?: 'en' | 'ko' | 'ja' | 'th' | 'other';
  explicit?: boolean;
  altCount?: number;
  altIndex?: number;
  sourceQuery?: string;
}

export interface SearchHistoryEntry {
  id: string;
  query: string;
  updatedAt: number;
}

export interface MoodPlaylist {
  id: string;
  title: string;
  subtitle: string;
  accentFrom: string;
  accentTo: string;
  query: string;
  tracks: TrackItem[];
}

export interface ArtistSummary {
  id?: string;
  name: string;
  genre: string;
  artwork: string;
}

export type ReleaseCategory = 'album' | 'single' | 'ep' | 'live' | 'compilation' | 'appears_on';

export interface AlbumSummary {
  id: string;
  title: string;
  artist: string;
  artwork: string;
  year?: string;
  trackCount?: number;
  category?: ReleaseCategory;
  description?: string;
  tracks?: TrackItem[];
}

export interface AlbumDetail {
  id: string;
  title: string;
  artist: string;
  artwork: string;
  year?: string;
  genre?: string;
  category?: ReleaseCategory;
  description?: string;
  tracks: TrackItem[];
}

export interface MusicVideoItem {
  id: string;
  title: string;
  artist: string;
  artwork: string;
  year?: string;
  duration?: number;
  previewUrl?: string;
  videoId?: string;
  track?: TrackItem;
}

export interface MvStreamCandidate {
  id: string;
  qualityLabel: string;
  height: number;
  fps: number;
  codec: string;
  mimeType: string;
  videoUrl: string;
  audioUrl?: string;
  videoOnly: boolean;
  bitrate?: number;
}

export interface MvStreamsResponse {
  ok: boolean;
  videoId?: string;
  title?: string;
  duration?: number;
  streams: MvStreamCandidate[];
  fallbackPreviewUrl?: string;
  reason?: string;
}

export interface ArtistPlaylistItem {
  id: string;
  title: string;
  subtitle: string;
  artwork: string;
  tracks: TrackItem[];
}

export interface ArtistProfile {
  name: string;
  genre: string;
  artwork: string;
  heroBackdrop?: string;
  heroIsWide?: boolean;
  motionVideoUrl?: string;
  bio: string;
  albums: AlbumSummary[];
  singlesAndEps?: AlbumSummary[];
  liveAlbums?: AlbumSummary[];
  compilations?: AlbumSummary[];
  appearsOn?: AlbumSummary[];
  musicVideos?: MusicVideoItem[];
  artistPlaylists?: ArtistPlaylistItem[];
  tracks: TrackItem[];
}

export interface UserPlaylist {
  id: string;
  name: string;
  description?: string;
  tracks: TrackItem[];
  createdAt: number;
  updatedAt?: number;
  isPinned?: boolean;
}

export interface SuggestLessEntry {
  id: string;
  trackId: string;
  title: string;
  artist: string;
  updatedAt: number;
}

export interface UserAccountProfile {
  displayName: string;
  handle: string;
  moodNote: string;
  accentColor: string;
}

export type HealthCheckStatus = 'ok' | 'degraded' | 'failed';

export interface HealthCheckItem {
  key: 'ui_player' | 'google_cloud' | 'lyrics_api' | 'audio_stream';
  label: string;
  status: HealthCheckStatus;
  detail: string;
  latencyMs?: number;
}

export interface PrePlayHealthReport {
  ok: boolean;
  recovered: boolean;
  recoveryNote?: string;
  checks: HealthCheckItem[];
  checkedAt: number;
}

export interface HelpCenterIssue {
  id: string;
  track: TrackItem;
  pageContext: string;
  errorMessage: string;
  checks: HealthCheckItem[];
  deviceInfo: string;
  timestamp: string;
}

export type AppTab = 'listen' | 'browse' | 'artists' | 'library' | 'settings' | 'account';
export type SearchFilterType = 'all' | 'artists' | 'albums' | 'tracks';
export type AutoMixStyle = 'crossfade' | 'beatmatch' | 'echo' | 'quickcut';
export type RepeatMode = 'off' | 'all' | 'one';
export type MobilePlayerSubView = 'player' | 'lyrics' | 'queue';
export type DesktopPlayerRightView = 'lyrics' | 'queue';
export type LyricTextSize = 'small' | 'medium' | 'large';
export type AnimationLevel = 'rich' | 'smooth' | 'minimal';
export type ThemeMode = 'dark' | 'light';
export type SleepTimerMode = 'off' | '15' | '30' | '60' | 'end_of_track';
export type PerformanceTier = 'high' | 'balanced' | 'lite';
export type PerformancePreference = 'auto' | PerformanceTier;

