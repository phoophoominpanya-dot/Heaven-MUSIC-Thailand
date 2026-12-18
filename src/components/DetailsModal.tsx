import React, { useEffect, useMemo } from 'react';
import {
  BatteryCharging,
  CheckCircle2,
  Download,
  Heart,
  ListPlus,
  Loader2,
  Share,
  SlidersHorizontal,
  Timer,
  Type,
  User,
  Volume2,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/useTranslation';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { AutoMixStyle, LyricTextSize, SleepTimerMode, TrackItem, UserPlaylist } from '../types/music';
import { ArtworkImage } from './ArtworkImage';
import { ExplicitBadge } from './ExplicitBadge';
import { SlimSlider } from './SlimSlider';

export interface AnchorRect {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface DetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  anchorRect?: AnchorRect | null;
  track: TrackItem | null;
  volume: number;
  onVolumeChange: (v: number) => void;
  crossfadeEnabled: boolean;
  onToggleCrossfade: () => void;
  autoMixStyle: AutoMixStyle;
  onChangeAutoMixStyle: (style: AutoMixStyle) => void;
  batterySaver: boolean;
  onToggleBatterySaver: () => void;
  lyricSize: LyricTextSize;
  onChangeLyricSize: (size: LyricTextSize) => void;
  sleepTimerMode?: SleepTimerMode;
  sleepRemainingSec?: number | null;
  onSelectSleepTimer?: (mode: SleepTimerMode) => void;
  isFavorite: boolean;
  onToggleFavorite: () => void;
  isOffline: boolean;
  isDownloading: boolean;
  onToggleOffline: () => void;
  playlists: UserPlaylist[];
  onAddToPlaylist: (playlistId: string, track: TrackItem) => void;
  onViewArtist: (artist: string) => void;
}

const LYRIC_SIZE_OPTIONS: Array<{ id: LyricTextSize; label: string }> = [
  { id: 'small', label: 'Small' },
  { id: 'medium', label: 'Medium' },
  { id: 'large', label: 'Large' },
];

const MIX_STYLES: Array<{ id: AutoMixStyle; label: string }> = [
  { id: 'crossfade', label: 'Smooth Crossfade' },
  { id: 'beatmatch', label: 'Beatmatch Club' },
  { id: 'echo', label: 'Echo & Reverb' },
  { id: 'quickcut', label: 'Quick Cut' },
];

function formatSleepCountdown(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem}`;
}

export const DetailsModal: React.FC<DetailsModalProps> = ({
  isOpen,
  onClose,
  anchorRect,
  track,
  volume,
  onVolumeChange,
  crossfadeEnabled,
  onToggleCrossfade,
  autoMixStyle,
  onChangeAutoMixStyle,
  batterySaver,
  onToggleBatterySaver,
  lyricSize,
  onChangeLyricSize,
  sleepTimerMode = 'off',
  sleepRemainingSec = null,
  onSelectSleepTimer,
  isFavorite,
  onToggleFavorite,
  isOffline,
  isDownloading,
  onToggleOffline,
  playlists,
  onAddToPlaylist,
  onViewArtist,
}) => {
  const { t, lang } = useI18n();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const popoverStyle = useMemo<React.CSSProperties>(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
    const width = Math.min(344, vw - 24);

    if (!anchorRect) {
      return {
        width,
        top: 64,
        right: 16,
        transformOrigin: 'top right',
      };
    }

    // Desktop far-left rail anchor -> open cleanly beside the rail
    if (vw >= 768 && anchorRect.left < vw * 0.35) {
      const left = Math.min(vw - width - 16, anchorRect.right + 12);
      const top = Math.max(16, Math.min(vh - 500, anchorRect.top - 16));
      return {
        width,
        left,
        top,
        transformOrigin: 'top left',
      };
    }

    // Bottom toolbar anchor -> open directly above the button
    if (anchorRect.top >= vh * 0.48) {
      const bottom = Math.max(14, vh - anchorRect.top + 10);
      const centerLeft = anchorRect.left + anchorRect.width / 2 - width / 2;
      const left = Math.max(12, Math.min(vw - width - 12, centerLeft));
      return {
        width,
        left,
        bottom,
        transformOrigin: 'bottom center',
      };
    }

    // Top bar anchor -> open right below the button
    const top = Math.min(vh - 380, anchorRect.bottom + 8);
    const right = Math.max(12, vw - anchorRect.right);
    return {
      width,
      top,
      right,
      transformOrigin: 'top right',
    };
  }, [anchorRect]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        role="dialog"
        aria-label={t('toolsTitle')}
        style={popoverStyle}
        onClick={(e) => e.stopPropagation()}
        className="animate-popover-in fixed max-h-[min(74dvh,520px)] overflow-y-auto no-scrollbar rounded-2xl bg-[#181822]/96 backdrop-blur-2xl border border-white/14 p-4 shadow-[0_24px_60px_rgba(0,0,0,0.68)] text-white"
      >
        {/* Compact Header */}
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <h3 className="font-display text-sm font-semibold text-white">{t('toolsTitle')}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white/75 hover:text-white transition-colors"
          >
            <X size={15} />
          </button>
        </div>

        {/* Track Mini Summary + Quick Actions */}
        {track && (
          <div className="py-3.5 border-b border-white/10 space-y-3">
            <div className="flex items-center gap-3">
              <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-[#22222c]">
                <ArtworkImage src={track.artwork} alt={track.title} className="h-full w-full" iconSize={18} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <p className="truncate text-sm font-semibold text-white">{track.title}</p>
                  {track.explicit && <ExplicitBadge variant="on-dark" />}
                </div>
                <p className="truncate text-xs text-white/65">{track.artist}</p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={onToggleFavorite}
                className={`flex h-9 items-center justify-center gap-1.5 rounded-xl border text-xs font-medium transition-colors ${
                  isFavorite
                    ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                    : 'bg-white/[0.06] border-white/10 text-white/85 hover:bg-white/[0.12]'
                }`}
              >
                <Heart size={13} className={isFavorite ? 'fill-rose-400 text-rose-400' : ''} />
                <span>{t('favorite')}</span>
              </button>

              <button
                type="button"
                onClick={onToggleOffline}
                className={`flex h-9 items-center justify-center gap-1.5 rounded-xl border text-xs font-medium transition-colors ${
                  isOffline
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-white/[0.06] border-white/10 text-white/85 hover:bg-white/[0.12]'
                }`}
              >
                {isDownloading ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : isOffline ? (
                  <CheckCircle2 size={13} />
                ) : (
                  <Download size={13} />
                )}
                <span>{isOffline ? t('savedOffline') : t('saveOffline')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onViewArtist(track.artist);
                  onClose();
                }}
                className="flex h-9 items-center justify-center gap-1.5 rounded-xl bg-white/[0.06] border border-white/10 text-xs font-medium text-white/85 hover:bg-white/[0.12]"
              >
                <User size={13} />
                <span>{t('artist')}</span>
              </button>
            </div>

            {playlists.length > 0 && (
              <div>
                <p className="text-[11px] font-medium text-white/55 mb-1.5 flex items-center gap-1.5">
                  <ListPlus size={12} /> {t('addToPlaylist')}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {playlists.map((pl) => {
                    const added = pl.tracks.some((item) => item.id === track.id);
                    const displayPlName =
                      lang === 'en' && pl.id === 'pl-favorites-mix' && pl.name === 'เพลย์ลิสต์โปรดของฉัน'
                        ? 'My Favorite Mix'
                        : pl.name;
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => onAddToPlaylist(pl.id, track)}
                        className={`h-8 rounded-lg px-2.5 text-[11px] font-medium border transition-colors ${
                          added
                            ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                            : 'bg-white/[0.05] border-white/10 text-white/80 hover:text-white'
                        }`}
                      >
                        {added ? `✓ ${displayPlName}` : `+ ${displayPlName}`}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Volume */}
        <div className="py-3 border-b border-white/10">
          <div className="flex items-center justify-between text-xs text-white/65 mb-1">
            <span className="flex items-center gap-1.5">
              <Volume2 size={13} /> {t('volume')}
            </span>
            <span className="font-mono-tabular">{Math.round(volume * 100)}%</span>
          </div>
          <SlimSlider
            value={volume}
            onChange={onVolumeChange}
            ariaLabel={t('volume')}
            surfaceTone="dark"
            className="w-full"
          />
        </div>

        {/* Sleep Timer (Simple Integrated Presets, No Fullscreen Mode) */}
        {onSelectSleepTimer && (
          <div className="py-3 border-b border-white/10 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-medium text-white/85">
                <Timer size={14} className={sleepTimerMode !== 'off' ? 'text-rose-400' : 'text-white/60'} />
                <span>{t('sleepTimer')}</span>
              </span>
              {sleepTimerMode !== 'off' && (
                <span className="font-mono-tabular text-[11px] text-rose-300">
                  {sleepTimerMode === 'end_of_track'
                    ? t('sleepTimerEnd')
                    : sleepRemainingSec !== null
                    ? formatSleepCountdown(sleepRemainingSec)
                    : ''}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'off', label: t('sleepTimerOff') },
                  { id: '15', label: t('sleepTimer15') },
                  { id: '30', label: t('sleepTimer30') },
                  { id: '60', label: t('sleepTimer60') },
                  { id: 'end_of_track', label: t('sleepTimerEnd') },
                ] as Array<{ id: SleepTimerMode; label: string }>
              ).map((opt) => {
                const active = sleepTimerMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onSelectSleepTimer(opt.id)}
                    className={`h-8 rounded-lg px-2.5 text-[11px] font-medium border transition-colors ${
                      active
                        ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                        : 'bg-white/[0.05] border-white/10 text-white/70 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Auto-Mix, Battery Saver & Lyric Size */}
        <div className="py-3 space-y-2.5">
          <button
            type="button"
            onClick={onToggleCrossfade}
            className="flex w-full items-center justify-between rounded-xl bg-white/[0.05] px-3 py-2.5 text-left hover:bg-white/[0.08] transition-colors"
          >
            <div className="flex items-center gap-2">
              <SlidersHorizontal size={15} className={crossfadeEnabled ? 'text-rose-400' : 'text-white/50'} />
              <span className="text-xs font-medium text-white">{t('autoMix')}</span>
            </div>
            <span className={`text-xs font-semibold ${crossfadeEnabled ? 'text-rose-400' : 'text-white/50'}`}>
              {crossfadeEnabled ? t('on') : t('off')}
            </span>
          </button>

          {crossfadeEnabled && (
            <div className="grid grid-cols-2 gap-1.5">
              {MIX_STYLES.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onChangeAutoMixStyle(st.id)}
                  className={`h-8 rounded-lg border px-2.5 text-[11px] font-medium transition-colors ${
                    autoMixStyle === st.id
                      ? 'border-rose-400 bg-rose-500/15 text-rose-300'
                      : 'border-white/10 bg-white/[0.04] text-white/70 hover:text-white'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={onToggleBatterySaver}
            className="flex w-full items-center justify-between rounded-xl bg-white/[0.05] px-3 py-2.5 text-left hover:bg-white/[0.08] transition-colors"
          >
            <div className="flex items-center gap-2">
              <BatteryCharging size={15} className={batterySaver ? 'text-emerald-400' : 'text-white/50'} />
              <span className="text-xs font-medium text-white">{t('batterySaver')}</span>
            </div>
            <span className={`text-xs font-semibold ${batterySaver ? 'text-emerald-400' : 'text-white/50'}`}>
              {batterySaver ? t('on') : t('off')}
            </span>
          </button>

          <div className="rounded-xl bg-white/[0.05] p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-medium text-white">
                <Type size={14} className="text-white/70" />
                <span>{t('lyricSize')}</span>
              </span>
              <span className="text-[11px] font-medium text-white/50 capitalize">{lyricSize}</span>
            </div>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-black/35 p-0.5">
              {LYRIC_SIZE_OPTIONS.map((opt) => {
                const active = lyricSize === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeLyricSize(opt.id)}
                    className={`h-7 rounded-md text-[11px] font-semibold transition-colors ${
                      active ? 'bg-white text-black shadow-sm' : 'text-white/70 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {!isInstalled && (isInstallable || isIOS) && (
          <div className="pt-2 border-t border-white/10">
            {isInstallable ? (
              <button
                type="button"
                onClick={install}
                className="flex h-9 w-full items-center justify-center gap-2 rounded-xl bg-rose-500 px-3 text-xs font-semibold text-white hover:bg-rose-600 transition-colors"
              >
                <Download size={14} />
                <span>{lang === 'en' ? 'Install App to Home Screen' : 'ติดตั้งแอปลงหน้าจอโฮม'}</span>
              </button>
            ) : (
              <div className="rounded-xl bg-white/[0.05] p-2.5 text-[11px] text-white/70 leading-relaxed">
                <p className="font-semibold text-white flex items-center gap-1.5 mb-0.5">
                  <Share size={12} className="text-rose-400" /> iOS Safari
                </p>
                {lang === 'en'
                  ? 'Tap Share, then select Add to Home Screen'
                  : 'แตะ Share แล้วเลือก Add to Home Screen'}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
