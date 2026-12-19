import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Loader2,
  Maximize2,
  Music2,
  Pause,
  Play,
  Settings2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/useTranslation';
import type {
  MusicVideoItem,
  MvStreamCandidate,
  MvStreamsResponse,
  PerformanceTier,
  TrackItem,
} from '../types/music';
import { fetchMusicVideoClient } from '../utils/clientCatalog';
import { detectDevicePerformance } from '../utils/devicePerformance';
import { ArtworkImage } from './ArtworkImage';
import { SlimSlider } from './SlimSlider';

interface MusicVideoModalProps {
  video: MusicVideoItem | null;
  batterySaver: boolean;
  performanceTier?: PerformanceTier;
  onClose: () => void;
  onPlayFullAudio?: (track: TrackItem) => void;
}

function formatSec(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function pickOptimalAutoStream(
  streams: MvStreamCandidate[],
  batterySaver: boolean,
  _tier: PerformanceTier
): MvStreamCandidate | null {
  if (!streams.length) return null;

  let effectiveCap = 4320;
  let preferHighFps = true;

  const profile = detectDevicePerformance();
  const conn =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { connection?: { effectiveType?: string; saveData?: boolean } }).connection
      : undefined;

  if (batterySaver || profile.saveData || conn?.saveData) {
    effectiveCap = 720;
    preferHighFps = false;
  } else if (conn?.effectiveType === '2g' || conn?.effectiveType === '3g') {
    effectiveCap = 720;
    preferHighFps = false;
  } else {
    effectiveCap = 4320;
    preferHighFps = true;
  }

  const withinCap = streams.filter((s) => s.height <= effectiveCap);
  const pool = withinCap.length > 0 ? withinCap : [...streams].sort((a, b) => a.height - b.height);

  return [...pool].sort((a, b) => {
    if (b.height !== a.height) return b.height - a.height;
    if (preferHighFps && b.fps !== a.fps) return b.fps - a.fps;
    if (!preferHighFps && a.fps !== b.fps) return a.fps - b.fps;
    return (a.videoOnly ? 1 : 0) - (b.videoOnly ? 1 : 0);
  })[0];
}

export const MusicVideoModal: React.FC<MusicVideoModalProps> = ({
  video,
  batterySaver,
  performanceTier = 'high',
  onClose,
  onPlayFullAudio,
}) => {
  const { lang } = useI18n();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const companionAudioRef = useRef<HTMLAudioElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const shouldResumeAfterSwitchRef = useRef<boolean>(false);

  const [isPlaying, setIsPlaying] = useState(true);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(video?.duration || 210);

  const [streams, setStreams] = useState<MvStreamCandidate[]>([]);
  const [fallbackPreviewUrl, setFallbackPreviewUrl] = useState<string | undefined>(video?.previewUrl);
  const [selectedQualityId, setSelectedQualityId] = useState<string>('auto');
  const [isResolvingStreams, setIsResolvingStreams] = useState(false);
  const [isQualityMenuOpen, setIsQualityMenuOpen] = useState(false);
  const [activeStreamFailed, setActiveStreamFailed] = useState(false);
  const [measuredVideoHeight, setMeasuredVideoHeight] = useState<number>(0);

  useEffect(() => {
    if (!video) return;
    setIsPlaying(true);
    setIsBuffering(false);
    setCurrentTime(0);
    setDuration(video.duration || 210);
    setStreams([]);
    setFallbackPreviewUrl(video.previewUrl);
    setSelectedQualityId('auto');
    setIsQualityMenuOpen(false);
    setActiveStreamFailed(false);
    setMeasuredVideoHeight(0);
    pendingSeekRef.current = null;
    shouldResumeAfterSwitchRef.current = false;

    let cancelled = false;
    setIsResolvingStreams(true);

    (async () => {
      try {
        let gotVideo = Boolean(video.previewUrl);
        try {
          const params = new URLSearchParams({
            title: video.title,
            artist: video.artist,
          });
          if (video.videoId) params.set('videoId', video.videoId);
          if (video.previewUrl) params.set('previewUrl', video.previewUrl);
          const res = await fetch(`/api/mv-streams?${params.toString()}`);
          if (res.ok) {
            const json = (await res.json()) as MvStreamsResponse;
            if (!cancelled) {
              if (Array.isArray(json.streams) && json.streams.length > 0) {
                setStreams(json.streams);
                gotVideo = true;
              }
              if (json.duration && json.duration > 0) {
                setDuration(json.duration);
              }
              if (json.fallbackPreviewUrl) {
                setFallbackPreviewUrl(json.fallbackPreviewUrl);
                gotVideo = true;
              }
            }
          }
        } catch {
          // fall through to iTunes Music Video API
        }

        if (!gotVideo && !cancelled) {
          const itunesMv = await fetchMusicVideoClient(video.title, video.artist);
          if (!cancelled && itunesMv?.videoUrl) {
            setFallbackPreviewUrl(itunesMv.videoUrl);
            if (itunesMv.duration && itunesMv.duration > 0) {
              setDuration(itunesMv.duration);
            }
          }
        }
      } catch {
        // Use previewUrl fallback gracefully
      } finally {
        if (!cancelled) setIsResolvingStreams(false);
      }
    })();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [video, onClose]);

  const activeAdaptiveStream = useMemo<MvStreamCandidate | null>(() => {
    if (activeStreamFailed || !streams.length) return null;
    if (selectedQualityId !== 'auto') {
      const exact = streams.find((s) => s.id === selectedQualityId);
      if (exact) return exact;
    }
    return pickOptimalAutoStream(streams, batterySaver, performanceTier);
  }, [streams, selectedQualityId, batterySaver, performanceTier, activeStreamFailed]);

  const effectiveVideoUrl = activeAdaptiveStream?.videoUrl || fallbackPreviewUrl || '';
  const companionAudioUrl = activeAdaptiveStream?.videoOnly ? activeAdaptiveStream.audioUrl : undefined;
  const hasRealVideo = Boolean(effectiveVideoUrl);

  // Sync muted state on elements
  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = isMuted || Boolean(companionAudioUrl);
    if (companionAudioRef.current) companionAudioRef.current.muted = isMuted;
  }, [isMuted, companionAudioUrl]);

  // Simulated timeline playback for showcase/fallback MVs when no direct video URL exists
  useEffect(() => {
    if (!video || hasRealVideo || !isPlaying) return;
    const interval = window.setInterval(() => {
      setCurrentTime((prev) => {
        const maxDur = video.duration || 210;
        if (prev + 0.5 >= maxDur) {
          setIsPlaying(false);
          return maxDur;
        }
        return prev + 0.5;
      });
    }, 500);
    return () => window.clearInterval(interval);
  }, [video, hasRealVideo, isPlaying]);

  const syncCompanionAudioTime = useCallback((targetTime: number) => {
    const ca = companionAudioRef.current;
    if (!ca || !companionAudioUrl) return;
    if (Math.abs((ca.currentTime || 0) - targetTime) > 0.16) {
      ca.currentTime = targetTime;
    }
  }, [companionAudioUrl]);

  const handleSelectQuality = (nextId: string) => {
    if (nextId === selectedQualityId) {
      setIsQualityMenuOpen(false);
      return;
    }
    const vid = videoRef.current;
    if (vid) {
      pendingSeekRef.current = vid.currentTime || 0;
      shouldResumeAfterSwitchRef.current = !vid.paused;
    }
    setActiveStreamFailed(false);
    setSelectedQualityId(nextId);
    setIsQualityMenuOpen(false);
  };

  if (!video) return null;

  const togglePlay = () => {
    const vid = videoRef.current;
    const ca = companionAudioRef.current;
    if (hasRealVideo && vid) {
      if (vid.paused) {
        vid.play().catch(() => {});
        if (companionAudioUrl && ca) {
          ca.currentTime = vid.currentTime;
          ca.play().catch(() => {});
        }
        setIsPlaying(true);
      } else {
        vid.pause();
        ca?.pause();
        setIsPlaying(false);
      }
      return;
    }
    setIsPlaying((p) => !p);
  };

  const toggleMute = () => {
    setIsMuted((m) => !m);
  };

  const handleSeek = (val: number) => {
    const vid = videoRef.current;
    const ca = companionAudioRef.current;
    if (hasRealVideo && vid) {
      vid.currentTime = val;
      if (companionAudioUrl && ca) ca.currentTime = val;
    }
    setCurrentTime(val);
  };

  const handleFullscreen = () => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen?.().catch(() => {});
    }
  };

  const safeDur = Math.max(1, duration);
  const formatHeightTag = (h: number) => (h >= 2160 ? '4K' : h > 0 ? `${h}p` : '');
  const realHeight = measuredVideoHeight > 0 ? measuredVideoHeight : activeAdaptiveStream?.height || 0;
  const realFps = activeAdaptiveStream?.fps && activeAdaptiveStream.fps >= 50 ? activeAdaptiveStream.fps : 0;

  const qualityBadgeText = activeAdaptiveStream
    ? `${formatHeightTag(realHeight || activeAdaptiveStream.height)}${realFps ? ` · ${realFps}fps` : ''}`
    : isResolvingStreams
    ? lang === 'en'
      ? 'Loading stream...'
      : 'กำลังโหลดสตรีม...'
    : fallbackPreviewUrl
    ? measuredVideoHeight > 0
      ? `${formatHeightTag(measuredVideoHeight)} Preview`
      : lang === 'en'
      ? 'Preview'
      : 'ตัวอย่างวิดีโอ'
    : lang === 'en'
    ? 'Cover Preview'
    : 'ตัวอย่างปก';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={video.title}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/88 backdrop-blur-md p-3 sm:p-6"
      onClick={() => {
        if (isQualityMenuOpen) setIsQualityMenuOpen(false);
        else onClose();
      }}
    >
      <div
        ref={stageRef}
        onClick={(e) => {
          e.stopPropagation();
          if (isQualityMenuOpen) setIsQualityMenuOpen(false);
        }}
        className="w-full max-w-5xl overflow-hidden rounded-3xl bg-[#0e0e14] border border-white/10 shadow-2xl"
      >
        {/* Top Title Strip */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-white/[0.08]">
          <div className="min-w-0 flex items-center gap-2.5">
            <div className="min-w-0">
              <p className="truncate font-display text-sm sm:text-base font-bold text-white">{video.title}</p>
              <p className="truncate text-xs text-white/55">
                {[video.artist, video.year, 'Music Video'].filter(Boolean).join(' · ')}
              </p>
            </div>
            <span className="hidden sm:inline-flex items-center rounded-md bg-white/[0.1] border border-white/[0.12] px-2 py-0.5 text-[10px] font-bold tracking-wide text-white/85 shrink-0">
              {qualityBadgeText}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'en' ? 'Close music video modal' : 'ปิดหน้าต่างมิวสิกวิดีโอ'}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-white/80 hover:bg-white/[0.16] hover:text-white transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* 16:9 Widescreen Video Viewport (GPU Composited Layer for 4K 60fps smoothness) */}
        <div className="relative aspect-video w-full overflow-hidden bg-black">
          {hasRealVideo ? (
            <>
              <video
                ref={videoRef}
                key={effectiveVideoUrl}
                src={effectiveVideoUrl}
                poster={
                  video.artwork.startsWith('/') || video.artwork.startsWith('data:')
                    ? video.artwork
                    : `/api/artwork?url=${encodeURIComponent(video.artwork)}`
                }
                autoPlay
                playsInline
                preload="auto"
                muted={isMuted || Boolean(companionAudioUrl)}
                style={{ transform: 'translate3d(0, 0, 0)' }}
                onTimeUpdate={(e) => {
                  const t = e.currentTarget.currentTime;
                  setCurrentTime(t);
                  if (!e.currentTarget.paused) {
                    syncCompanionAudioTime(t);
                  }
                }}
                onLoadedMetadata={(e) => {
                  const vidEl = e.currentTarget;
                  if (vidEl.duration > 0) setDuration(vidEl.duration);
                  if (vidEl.videoHeight > 0) setMeasuredVideoHeight(vidEl.videoHeight);
                  if (pendingSeekRef.current !== null) {
                    const target = pendingSeekRef.current;
                    pendingSeekRef.current = null;
                    vidEl.currentTime = target;
                    if (companionAudioRef.current && companionAudioUrl) {
                      companionAudioRef.current.currentTime = target;
                    }
                    if (shouldResumeAfterSwitchRef.current) {
                      vidEl.play().catch(() => {});
                    }
                  }
                }}
                onResize={(e) => {
                  const h = e.currentTarget.videoHeight;
                  if (h > 0) setMeasuredVideoHeight(h);
                }}
                onWaiting={() => {
                  setIsBuffering(true);
                  companionAudioRef.current?.pause();
                }}
                onPlaying={() => {
                  setIsBuffering(false);
                  setIsPlaying(true);
                  if (companionAudioUrl && companionAudioRef.current && videoRef.current) {
                    companionAudioRef.current.currentTime = videoRef.current.currentTime;
                    companionAudioRef.current.play().catch(() => {});
                  }
                }}
                onPause={() => {
                  setIsPlaying(false);
                  companionAudioRef.current?.pause();
                }}
                onEnded={() => {
                  setIsPlaying(false);
                  companionAudioRef.current?.pause();
                }}
                onError={() => {
                  if (activeAdaptiveStream) {
                    const curIdx = streams.findIndex((s) => s.id === activeAdaptiveStream.id);
                    const nextLower = curIdx >= 0 ? streams[curIdx + 1] : undefined;
                    if (nextLower) {
                      setSelectedQualityId(nextLower.id);
                    } else {
                      setActiveStreamFailed(true);
                    }
                  }
                }}
                className="h-full w-full object-contain bg-black"
              />

              {companionAudioUrl && (
                <audio
                  ref={companionAudioRef}
                  src={companionAudioUrl}
                  preload="auto"
                  muted={isMuted}
                />
              )}

              {isBuffering && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-black/65 backdrop-blur-md text-white">
                    <Loader2 size={22} className="animate-spin" />
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="relative h-full w-full overflow-hidden">
              <ArtworkImage
                src={video.artwork}
                alt={video.title}
                className={`h-full w-full transition-transform duration-[1800ms] ease-out ${
                  !batterySaver && isPlaying ? 'scale-105' : 'scale-100'
                }`}
                iconSize={48}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-black/25" />
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={
                    isPlaying
                      ? lang === 'en'
                        ? 'Pause video preview'
                        : 'หยุดตัวอย่างวิดีโอ'
                      : lang === 'en'
                      ? 'Play video preview'
                      : 'เล่นตัวอย่างวิดีโอ'
                  }
                  className="flex h-16 w-16 items-center justify-center rounded-full bg-white/20 backdrop-blur-md border border-white/25 text-white hover:bg-white/30 transition-transform active:scale-95"
                >
                  {isPlaying ? (
                    <Pause size={26} className="fill-current" />
                  ) : (
                    <Play size={26} className="fill-current translate-x-[2px]" />
                  )}
                </button>
                <p className="text-xs sm:text-sm font-medium text-white/80">
                  {isResolvingStreams
                    ? lang === 'en'
                      ? 'Finding best available music video stream...'
                      : 'กำลังค้นหาสตรีมมิวสิกวิดีโอที่ดีที่สุด...'
                    : lang === 'en'
                    ? 'Music video preview · Play the full track below'
                    : 'ตัวอย่างภาพมิวสิกวิดีโอ · กดฟังเวอร์ชันเพลงเต็มได้ด้านล่าง'}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Transport, Quality Picker & Action Bar */}
        <div className="space-y-3 px-4 sm:px-6 py-4 bg-[#14141b]">
          <div className="flex items-center gap-3">
            <span className="font-mono-tabular text-xs text-white/55 w-10 shrink-0">
              {formatSec(currentTime)}
            </span>
            <SlimSlider
              value={currentTime}
              min={0}
              max={safeDur}
              step={0.5}
              onChange={handleSeek}
              ariaLabel={lang === 'en' ? 'Seek video time' : 'เลื่อนเวลาวิดีโอ'}
              surfaceTone="dark"
              className="flex-1"
            />
            <span className="font-mono-tabular text-xs text-white/55 w-10 text-right shrink-0">
              {formatSec(safeDur)}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={togglePlay}
                className="inline-flex h-10 items-center gap-2 rounded-full bg-white/12 px-4 text-xs sm:text-sm font-semibold text-white hover:bg-white/20 transition-colors"
              >
                {isPlaying ? <Pause size={15} className="fill-current" /> : <Play size={15} className="fill-current" />}
                <span>
                  {isPlaying
                    ? lang === 'en'
                      ? 'Pause'
                      : 'หยุด'
                    : lang === 'en'
                    ? 'Play'
                    : 'เล่น'}
                </span>
              </button>

              {hasRealVideo && (
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={
                    isMuted
                      ? lang === 'en'
                        ? 'Unmute'
                        : 'เปิดเสียง'
                      : lang === 'en'
                      ? 'Mute'
                      : 'ปิดเสียง'
                  }
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white/85 hover:bg-white/20 transition-colors"
                >
                  {isMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                </button>
              )}

              {/* Quality & 60fps Switcher */}
              {streams.length > 0 && (
                <div className="relative" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => setIsQualityMenuOpen((v) => !v)}
                    aria-label={lang === 'en' ? 'Video Quality' : 'เลือกความคมชัดวิดีโอ'}
                    className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white/10 px-3.5 text-xs font-semibold text-white/90 hover:bg-white/20 transition-colors"
                  >
                    <Settings2 size={14} />
                    <span>
                      {selectedQualityId === 'auto'
                        ? `Auto (${activeAdaptiveStream?.qualityLabel || 'HD'})`
                        : activeAdaptiveStream?.qualityLabel || 'Quality'}
                    </span>
                  </button>

                  {isQualityMenuOpen && (
                    <div className="animate-popover-in absolute bottom-12 left-0 z-20 w-52 overflow-hidden rounded-2xl bg-[#1b1b24]/98 backdrop-blur-xl border border-white/14 p-1.5 shadow-2xl">
                      <button
                        type="button"
                        onClick={() => handleSelectQuality('auto')}
                        className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors ${
                          selectedQualityId === 'auto'
                            ? 'bg-white/15 text-white font-semibold'
                            : 'text-white/75 hover:bg-white/10'
                        }`}
                      >
                        <span>{lang === 'en' ? 'Auto (Optimal)' : 'อัตโนมัติ (แนะนำ)'}</span>
                        {selectedQualityId === 'auto' && <Check size={13} className="text-rose-400" />}
                      </button>
                      <div className="my-1 border-t border-white/[0.08]" />
                      <div className="max-h-48 overflow-y-auto space-y-0.5">
                        {streams.map((st) => {
                          const active = selectedQualityId === st.id;
                          return (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => handleSelectQuality(st.id)}
                              className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors ${
                                active
                                  ? 'bg-white/15 text-white font-semibold'
                                  : 'text-white/80 hover:bg-white/10'
                              }`}
                            >
                              <span>{st.qualityLabel}</span>
                              {active ? (
                                <Check size={13} className="text-rose-400" />
                              ) : (
                                <span className="text-[10px] text-white/45">
                                  {st.fps ? `${st.fps}fps` : '30fps'}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={handleFullscreen}
                aria-label={lang === 'en' ? 'Fullscreen' : 'เต็มหน้าจอ'}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white/85 hover:bg-white/20 transition-colors"
              >
                <Maximize2 size={15} />
              </button>
            </div>

            {video.track && onPlayFullAudio && (
              <button
                type="button"
                onClick={() => {
                  onPlayFullAudio(video.track!);
                  onClose();
                }}
                className="inline-flex h-10 items-center gap-2 rounded-full bg-rose-500 px-4 text-xs sm:text-sm font-semibold text-white hover:bg-rose-600 transition-colors"
              >
                <Music2 size={15} />
                <span>
                  {lang === 'en' ? 'Listen to Full Track in Player' : 'ฟังเพลงเวอร์ชันเต็มในเครื่องเล่น'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
