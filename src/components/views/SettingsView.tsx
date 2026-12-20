import React, { useEffect, useState } from 'react';
import {
  BatteryCharging,
  Check,
  Cpu,
  Download,
  GitBranch,
  Globe,
  HardDrive,
  History,
  LayoutGrid,
  Moon,
  Palette,
  Repeat,
  Repeat1,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Timer,
  Trash2,
  Type,
  Volume2,
  Waves,
  Zap,
  Monitor,
  Smartphone,
  ExternalLink,
  Gamepad2,
} from 'lucide-react';
import { useI18n } from '../../i18n/useTranslation';
import type {
  AnimationLevel,
  AutoMixStyle,
  LyricTextSize,
  PerformancePreference,
  PerformanceTier,
  RepeatMode,
  SleepTimerMode,
  ThemeMode,
} from '../../types/music';
import type { DevicePerformanceProfile } from '../../utils/devicePerformance';
import { getDiscordRpcStatus } from '../../utils/windowBridge';
import { SlimSlider } from '../SlimSlider';

interface SettingsViewProps {
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  batterySaver: boolean;
  onToggleBatterySaver: () => void;
  performanceMode: PerformancePreference;
  onChangePerformanceMode: (mode: PerformancePreference) => void;
  effectivePerformanceTier: PerformanceTier;
  devicePerformance: DevicePerformanceProfile;
  animationLevel: AnimationLevel;
  onChangeAnimationLevel: (level: AnimationLevel) => void;
  dynamicThemeEnabled: boolean;
  onToggleDynamicTheme: () => void;
  customAccentColor: string;
  onChangeCustomAccentColor: (hex: string) => void;
  lyricSize: LyricTextSize;
  onChangeLyricSize: (size: LyricTextSize) => void;
  lyricNeonGlow: boolean;
  onToggleLyricNeonGlow: () => void;
  crossfadeEnabled: boolean;
  onToggleCrossfade: () => void;
  autoMixStyle: AutoMixStyle;
  onChangeAutoMixStyle: (style: AutoMixStyle) => void;
  volume: number;
  onVolumeChange: (v: number) => void;
  autoplay: boolean;
  onToggleAutoplay: () => void;
  shuffle: boolean;
  onToggleShuffle: () => void;
  repeat: RepeatMode;
  onCycleRepeat: () => void;
  sleepTimerMode: SleepTimerMode;
  onSelectSleepTimer: (mode: SleepTimerMode) => void;
  showHomeRecents: boolean;
  onToggleShowHomeRecents: () => void;
  showHomeArtists: boolean;
  onToggleShowHomeArtists: () => void;
  offlineCount: number;
  onClearOfflineCache: () => Promise<void>;
  historyCount: number;
  onClearHistory: () => void;
  onResetAllSettings: () => void;
  isInstallable: boolean;
  isInstalled: boolean;
  onInstallPWA: () => Promise<boolean>;
  accentColor: string;
  appVersion: string;
  updateStatus: 'idle' | 'checking' | 'up-to-date' | 'update-available' | 'updating' | 'error';
  updateAvailable: boolean;
  remoteVersion: string | null;
  releaseNotes: string | null;
  githubRepoUrl: string;
  onChangeGithubRepoUrl: (url: string) => void;
  onCheckUpdates: () => Promise<boolean>;
  onApplyUpdate: () => Promise<void>;
  discordRpcEnabled?: boolean;
  onToggleDiscordRpc?: () => void;
}

const ACCENT_PRESETS = [
  { hex: '#f43f5e', label: 'Rose' },
  { hex: '#8b5cf6', label: 'Violet' },
  { hex: '#06b6d4', label: 'Cyan' },
  { hex: '#f59e0b', label: 'Amber' },
  { hex: '#10b981', label: 'Emerald' },
];

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: () => void;
  label: string;
  accentColor: string;
}> = ({ checked, onChange, label, accentColor }) => (
  <button
    type="button"
    role="switch"
    aria-label={label}
    aria-checked={checked}
    onClick={onChange}
    className={`relative h-8 w-14 shrink-0 rounded-full transition-colors border ${
      checked ? 'border-transparent' : 'bg-zinc-200 dark:bg-white/10 border-zinc-300 dark:border-white/15'
    }`}
    style={checked ? { backgroundColor: accentColor } : undefined}
  >
    <span
      className={`block h-6 w-6 rounded-full bg-white shadow transition-transform ${
        checked ? 'translate-x-7' : 'translate-x-1'
      }`}
    />
  </button>
);

const DiscordRpcSettingsRow: React.FC<{
  enabled: boolean;
  onToggle?: () => void;
  accentColor: string;
  lang: 'th' | 'en';
}> = ({ enabled, onToggle, accentColor, lang }) => {
  const [rpcConnected, setRpcConnected] = useState(false);
  const [rpcSupported, setRpcSupported] = useState(false);

  useEffect(() => {
    let active = true;
    const poll = async () => {
      const status = await getDiscordRpcStatus();
      if (!active) return;
      setRpcSupported(status.supported);
      setRpcConnected(status.enabled && status.connected);
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 4000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [enabled]);

  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex items-start gap-3 min-w-0">
        <div
          className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white"
          style={{ backgroundColor: enabled ? '#5865F2' : accentColor }}
        >
          <Gamepad2 size={17} />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold text-zinc-900 dark:text-white">
              Discord Rich Presence
            </p>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                rpcConnected
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                  : 'bg-zinc-200/80 dark:bg-white/10 text-zinc-600 dark:text-white/55'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  rpcConnected ? 'bg-emerald-500' : 'bg-zinc-400 dark:bg-white/35'
                }`}
              />
              {rpcConnected ? 'Connected' : 'Disconnected'}
            </span>
          </div>
          <p className="text-xs text-zinc-500 dark:text-white/50 mt-0.5 leading-relaxed">
            {rpcSupported
              ? lang === 'en'
                ? 'Show the currently playing song on your Discord profile (Local Desktop IPC).'
                : 'แสดงชื่อเพลงและศิลปินที่กำลังฟังบนโปรไฟล์ Discord (เชื่อมต่ออัตโนมัติในแอป Windows)'
              : lang === 'en'
              ? 'Available automatically in the Windows (.exe) desktop app when Discord is open.'
              : 'ทำงานอัตโนมัติในแอป Windows (.exe) เมื่อเปิดโปรแกรม Discord ทิ้งไว้'}
          </p>
        </div>
      </div>

      {onToggle && (
        <ToggleSwitch
          checked={enabled}
          onChange={onToggle}
          accentColor={enabled ? '#5865F2' : accentColor}
          label="Discord Rich Presence"
        />
      )}
    </div>
  );
};

export const SettingsView: React.FC<SettingsViewProps> = ({
  themeMode,
  onChangeThemeMode,
  batterySaver,
  onToggleBatterySaver,
  performanceMode,
  onChangePerformanceMode,
  effectivePerformanceTier,
  devicePerformance,
  animationLevel,
  onChangeAnimationLevel,
  dynamicThemeEnabled,
  onToggleDynamicTheme,
  customAccentColor,
  onChangeCustomAccentColor,
  lyricSize,
  onChangeLyricSize,
  lyricNeonGlow,
  onToggleLyricNeonGlow,
  crossfadeEnabled,
  onToggleCrossfade,
  autoMixStyle,
  onChangeAutoMixStyle,
  volume,
  onVolumeChange,
  autoplay,
  onToggleAutoplay,
  shuffle,
  onToggleShuffle,
  repeat,
  onCycleRepeat,
  sleepTimerMode,
  onSelectSleepTimer,
  showHomeRecents,
  onToggleShowHomeRecents,
  showHomeArtists,
  onToggleShowHomeArtists,
  offlineCount,
  onClearOfflineCache,
  historyCount,
  onClearHistory,
  onResetAllSettings,
  isInstallable,
  isInstalled,
  onInstallPWA,
  accentColor,
  appVersion,
  updateStatus,
  updateAvailable,
  remoteVersion,
  releaseNotes,
  githubRepoUrl,
  onChangeGithubRepoUrl,
  onCheckUpdates,
  onApplyUpdate,
  discordRpcEnabled,
  onToggleDiscordRpc,
}) => {
  const { t, lang, setLang } = useI18n();
  const [clearing, setClearing] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [repoInput, setRepoInput] = useState(githubRepoUrl);
  const [repoSaved, setRepoSaved] = useState(false);

  useEffect(() => {
    setRepoInput(githubRepoUrl);
  }, [githubRepoUrl]);

  const checkingUpdate = updateStatus === 'checking';
  const applyingUpdate = updateStatus === 'updating';

  const tierLabel = (tier: PerformanceTier) => {
    if (tier === 'high') return lang === 'en' ? 'High' : 'สูง (High)';
    if (tier === 'balanced') return lang === 'en' ? 'Balanced' : 'สมดุล (Balanced)';
    return lang === 'en' ? 'Lite' : 'ประหยัด (Lite)';
  };

  const hardwareSummaryParts: string[] = [tierLabel(devicePerformance.recommendedTier)];
  if (devicePerformance.cores) {
    hardwareSummaryParts.push(
      lang === 'en' ? `${devicePerformance.cores} cores` : `${devicePerformance.cores} คอร์`
    );
  }
  if (devicePerformance.memoryGb) {
    hardwareSummaryParts.push(`${devicePerformance.memoryGb} GB RAM`);
  }
  const hardwareSummary = hardwareSummaryParts.join(' · ');

  const automixOptions: Array<{
    id: AutoMixStyle;
    title: string;
    subtitle: string;
    durationLabel: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'crossfade',
      title: lang === 'en' ? 'Smooth Crossfade' : 'Crossfade นุ่มนวล',
      subtitle: lang === 'en' ? 'Equal-power balanced transition' : 'เกลี่ยเสียงต่อเนื่อง Equal-Power แบบสมดุล',
      durationLabel: '4.5s',
      icon: <SlidersHorizontal size={18} />,
    },
    {
      id: 'beatmatch',
      title: 'Beatmatch Club',
      subtitle: lang === 'en' ? 'Low-end swap into next beat smoothly' : 'ค่อยๆ ตัดย่านเบสเพลงเดิมแล้วส่งจังหวะเพลงถัดไป',
      durationLabel: '3.0s',
      icon: <Sparkles size={18} />,
    },
    {
      id: 'echo',
      title: 'Echo & Reverb Fade',
      subtitle: lang === 'en' ? 'Soft spatial echo tail before intro' : 'ทิ้งหางเสียงสะท้อนนุ่มๆ ก่อนเข้าเพลงใหม่',
      durationLabel: '3.8s',
      icon: <Waves size={18} />,
    },
    {
      id: 'quickcut',
      title: 'Quick Cut',
      subtitle: lang === 'en' ? 'Instant crisp transition' : 'ตัดสลับเพลงฉับไวทันใจ ไม่รอนาน',
      durationLabel: '0.3s',
      icon: <Zap size={18} />,
    },
  ];

  const handleClearCache = async () => {
    setClearing(true);
    try {
      await onClearOfflineCache();
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="space-y-6 pb-24 md:pb-16 max-w-4xl mx-auto">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900 dark:text-white">
          {t('settingsTitle')}
        </h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-white/55">{t('settingsSub')}</p>
      </div>

      {/* 0. Appearance Theme (Dark / Light) & Language (TH / EN) */}
      <section className="rounded-3xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] p-5 space-y-4 shadow-sm dark:shadow-none">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2.5">
            <p className="text-sm font-semibold text-zinc-900 dark:text-white flex items-center gap-2">
              {themeMode === 'dark' ? <Moon size={16} /> : <Sun size={16} />}
              <span>{lang === 'en' ? 'Appearance Theme' : 'ธีมสีหน้าจอ'}</span>
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onChangeThemeMode('dark')}
                className={`flex h-11 items-center justify-center gap-2 rounded-2xl border text-xs font-semibold transition-colors ${
                  themeMode === 'dark'
                    ? 'bg-zinc-900 text-white border-zinc-800 dark:bg-[#1c1c24]'
                    : 'bg-zinc-100 dark:bg-[#101015] border-zinc-200 dark:border-white/[0.07] text-zinc-700 dark:text-white/70'
                }`}
                style={themeMode === 'dark' ? { borderColor: accentColor } : undefined}
              >
                <Moon size={15} />
                <span>{t('themeDark')}</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeThemeMode('light')}
                className={`flex h-11 items-center justify-center gap-2 rounded-2xl border text-xs font-semibold transition-colors ${
                  themeMode === 'light'
                    ? 'bg-white text-zinc-900 shadow-sm'
                    : 'bg-zinc-100 dark:bg-[#101015] border-zinc-200 dark:border-white/[0.07] text-zinc-700 dark:text-white/70'
                }`}
                style={themeMode === 'light' ? { borderColor: accentColor } : undefined}
              >
                <Sun size={15} />
                <span>{t('themeLight')}</span>
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            <p className="text-sm font-semibold text-zinc-900 dark:text-white flex items-center gap-2">
              <Globe size={16} />
              <span>{lang === 'en' ? 'Language' : 'ภาษา (Language)'}</span>
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setLang('th')}
                className={`flex h-11 items-center justify-center rounded-2xl border text-xs font-semibold transition-colors ${
                  lang === 'th'
                    ? 'bg-zinc-50 dark:bg-[#1c1c24] text-zinc-900 dark:text-white'
                    : 'bg-zinc-100 dark:bg-[#101015] border-zinc-200 dark:border-white/[0.07] text-zinc-700 dark:text-white/70'
                }`}
                style={lang === 'th' ? { borderColor: accentColor } : undefined}
              >
                {lang === 'en' ? 'Thai (TH)' : 'ไทย (TH)'}
              </button>
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`flex h-11 items-center justify-center rounded-2xl border text-xs font-semibold transition-colors ${
                  lang === 'en'
                    ? 'bg-zinc-50 dark:bg-[#1c1c24] text-zinc-900 dark:text-white'
                    : 'bg-zinc-100 dark:bg-[#101015] border-zinc-200 dark:border-white/[0.07] text-zinc-700 dark:text-white/70'
                }`}
                style={lang === 'en' ? { borderColor: accentColor } : undefined}
              >
                English (EN)
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 1. Audio & Playback Controls */}
      <section className="rounded-3xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] p-5 space-y-5 shadow-sm dark:shadow-none">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-white">
              {t('autoMix')}
            </h2>
            <p className="text-xs text-zinc-600 dark:text-white/55 mt-0.5">
              {lang === 'en'
                ? 'Seamless Web Audio DSP transition between tracks'
                : 'เชื่อมต่อเพลงถัดไปแบบไร้รอยต่อด้วย Web Audio DSP'}
            </p>
          </div>
          <ToggleSwitch
            checked={crossfadeEnabled}
            onChange={onToggleCrossfade}
            label={t('autoMix')}
            accentColor={accentColor}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {automixOptions.map((opt) => {
            const active = autoMixStyle === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeAutoMixStyle(opt.id)}
                className={`tactile-btn flex items-start gap-3 rounded-2xl p-3.5 text-left border transition-colors ${
                  active
                    ? 'bg-zinc-50 dark:bg-[#1c1c24] text-zinc-900 dark:text-white'
                    : 'bg-zinc-100/70 dark:bg-[#101015] border-zinc-200/80 dark:border-white/[0.07] text-zinc-700 dark:text-white/75 hover:border-zinc-300 dark:hover:border-white/20'
                }`}
                style={active ? { borderColor: accentColor } : undefined}
              >
                <div
                  className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-200/80 dark:bg-white/[0.06]"
                  style={active ? { color: accentColor } : undefined}
                >
                  {opt.icon}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold truncate">{opt.title}</span>
                    <span className="text-[11px] font-mono-tabular text-zinc-500 dark:text-white/45 shrink-0">
                      {opt.durationLabel}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-white/50 leading-relaxed">{opt.subtitle}</p>
                </div>
              </button>
            );
          })}
        </div>

        <div className="h-px bg-zinc-200/80 dark:bg-white/[0.06]" />

        {/* Master Volume */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2 font-medium text-zinc-900 dark:text-white">
              <Volume2 size={16} className="text-zinc-500 dark:text-white/70" />
              {t('volume')}
            </span>
            <span className="font-mono-tabular text-xs text-zinc-600 dark:text-white/60">
              {Math.round(volume * 100)}%
            </span>
          </div>
          <SlimSlider
            value={volume}
            onChange={onVolumeChange}
            ariaLabel={t('volume')}
            accentColor={accentColor}
            surfaceTone="auto"
            className="w-full"
          />
        </div>

        <div className="h-px bg-zinc-200/80 dark:bg-white/[0.06]" />

        {/* Playback Queue Behavior */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={onToggleAutoplay}
            className={`flex items-center justify-between gap-3 rounded-2xl border p-3.5 text-left transition-colors ${
              autoplay
                ? 'bg-zinc-50 dark:bg-[#1c1c24] text-zinc-900 dark:text-white'
                : 'bg-zinc-100/70 dark:bg-[#101015] border-zinc-200/80 dark:border-white/[0.07] text-zinc-600 dark:text-white/70'
            }`}
            style={autoplay ? { borderColor: accentColor } : undefined}
          >
            <div>
              <p className="text-sm font-semibold">{lang === 'en' ? 'Autoplay' : 'เล่นต่อเนื่องอัตโนมัติ'}</p>
              <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-white/50">{autoplay ? t('on') : t('off')}</p>
            </div>
            <Sparkles size={16} style={autoplay ? { color: accentColor } : undefined} />
          </button>

          <button
            type="button"
            onClick={onToggleShuffle}
            className={`flex items-center justify-between gap-3 rounded-2xl border p-3.5 text-left transition-colors ${
              shuffle
                ? 'bg-zinc-50 dark:bg-[#1c1c24] text-zinc-900 dark:text-white'
                : 'bg-zinc-100/70 dark:bg-[#101015] border-zinc-200/80 dark:border-white/[0.07] text-zinc-600 dark:text-white/70'
            }`}
            style={shuffle ? { borderColor: accentColor } : undefined}
          >
            <div>
              <p className="text-sm font-semibold">{t('shuffle')}</p>
              <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-white/50">
                {shuffle ? t('on') : t('off')}
              </p>
            </div>
            <Shuffle size={16} style={shuffle ? { color: accentColor } : undefined} />
          </button>

          <button
            type="button"
            onClick={onCycleRepeat}
            className={`flex items-center justify-between gap-3 rounded-2xl border p-3.5 text-left transition-colors ${
              repeat !== 'off'
                ? 'bg-zinc-50 dark:bg-[#1c1c24] text-zinc-900 dark:text-white'
                : 'bg-zinc-100/70 dark:bg-[#101015] border-zinc-200/80 dark:border-white/[0.07] text-zinc-600 dark:text-white/70'
            }`}
            style={repeat !== 'off' ? { borderColor: accentColor } : undefined}
          >
            <div>
              <p className="text-sm font-semibold">{lang === 'en' ? 'Repeat' : 'โหมดเล่นซ้ำ'}</p>
              <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-white/50">
                {repeat === 'one'
                  ? lang === 'en'
                    ? 'Repeat One'
                    : 'ซ้ำเพลงเดียว'
                  : repeat === 'all'
                  ? lang === 'en'
                    ? 'Repeat Queue'
                    : 'ซ้ำทั้งคิว'
                  : t('off')}
              </p>
            </div>
            {repeat === 'one' ? (
              <Repeat1 size={16} style={{ color: accentColor }} />
            ) : (
              <Repeat size={16} style={repeat === 'all' ? { color: accentColor } : undefined} />
            )}
          </button>
        </div>
      </section>

      {/* 2. Sleep Timer (Timer Only, No Fullscreen Mode) */}
      <section className="rounded-3xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] p-5 space-y-4 shadow-sm dark:shadow-none">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-rose-500/12 text-rose-500 dark:text-rose-300">
            <Timer size={19} />
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-white">{t('sleepTimer')}</h2>
            <p className="text-xs text-zinc-600 dark:text-white/55 mt-0.5">
              {lang === 'en'
                ? 'Automatically fade out and pause playback after the selected duration'
                : 'ตั้งเวลาให้เพลงเฟดเบาลงและหยุดเล่นอัตโนมัติตามเวลาที่เลือก'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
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
                className={`h-9 rounded-full px-3.5 text-xs font-semibold border transition-colors ${
                  active
                    ? 'bg-zinc-900 text-white dark:bg-[#1e1e28]'
                    : 'bg-zinc-100/70 dark:bg-[#101015] border-zinc-200 dark:border-white/[0.07] text-zinc-600 dark:text-white/65 hover:text-zinc-900 dark:hover:text-white'
                }`}
                style={active ? { borderColor: accentColor } : undefined}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. Display, Animation Intensity & Dynamic Theme */}
      <section className="rounded-3xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] p-5 space-y-5 shadow-sm dark:shadow-none">
        <div>
          <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-white">
            {lang === 'en' ? 'Animations & Display' : 'แอนิเมชั่นและการแสดงผล'}
          </h2>
          <p className="text-xs text-zinc-600 dark:text-white/55 mt-0.5">
            {lang === 'en'
              ? 'Control page transition intensity, dynamic cover particles, and lyrics effects'
              : 'กำหนดความเข้มข้นของแอนิเมชั่น การเปลี่ยนหน้า และเอฟเฟกต์แสงนีออน'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {(
            [
              {
                id: 'rich',
                label: lang === 'en' ? 'Rich' : 'เต็มรูปแบบ (Rich)',
                desc: lang === 'en' ? 'Full transitions, sway, and particles' : 'แอนิเมชั่นครบ ปกขยับ และละอองแสง',
              },
              {
                id: 'smooth',
                label: lang === 'en' ? 'Smooth' : 'สมดุล (Smooth)',
                desc: lang === 'en' ? 'Fluid & power efficient' : 'ลื่นไหลกำลังดี ประหยัดพลังงานมากขึ้น',
              },
              {
                id: 'minimal',
                label: lang === 'en' ? 'Minimal' : 'ลดการเคลื่อนไหว',
                desc: lang === 'en' ? 'Static & crisp transitions' : 'นิ่งกระชับ ลดเอฟเฟกต์เคลื่อนไหวทั้งหมด',
              },
            ] as Array<{ id: AnimationLevel; label: string; desc: string }>
          ).map((opt) => {
            const active = animationLevel === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeAnimationLevel(opt.id)}
                className={`rounded-2xl border p-3 text-left transition-colors ${
                  active
                    ? 'bg-zinc-50 dark:bg-[#1c1c24] text-zinc-900 dark:text-white'
                    : 'bg-zinc-100/70 dark:bg-[#101015] border-zinc-200/80 dark:border-white/[0.07] text-zinc-700 dark:text-white/75 hover:border-zinc-300 dark:hover:border-white/20'
                }`}
                style={active ? { borderColor: accentColor } : undefined}
              >
                <p className="text-sm font-semibold">{opt.label}</p>
                <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-white/50">{opt.desc}</p>
              </button>
            );
          })}
        </div>

        <div className="h-px bg-zinc-200/80 dark:bg-white/[0.06]" />

        {/* Dynamic Theme & Accent Palette */}
        <div className="space-y-3.5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-zinc-100 dark:bg-white/[0.07] text-zinc-700 dark:text-white/85">
                <Palette size={19} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-white">
                  {lang === 'en' ? 'Dynamic Artwork Accent' : 'สีธีมอัตโนมัติตามปกเพลง'}
                </h3>
                <p className="text-xs text-zinc-500 dark:text-white/55 mt-0.5">
                  {lang === 'en'
                    ? 'Extract vibrant colors from the active album artwork'
                    : 'ปรับสีบรรยากาศของแอปและ Mini Player ตามโทนสีหน้าปกเพลงที่กำลังเล่น'}
                </p>
              </div>
            </div>
            <ToggleSwitch
              checked={dynamicThemeEnabled}
              onChange={onToggleDynamicTheme}
              label="Dynamic Artwork Accent"
              accentColor={accentColor}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-zinc-100/70 dark:bg-[#101015] border border-zinc-200/80 dark:border-white/[0.07] px-3.5 py-3">
            <span className="text-xs font-medium text-zinc-700 dark:text-white/75">
              {lang === 'en' ? 'Fallback / Custom Accent' : 'สีหลักสำรอง / เมื่อปิดธีมอัตโนมัติ'}
            </span>
            <div className="flex items-center gap-2">
              {ACCENT_PRESETS.map((preset) => {
                const active = customAccentColor.toLowerCase() === preset.hex.toLowerCase();
                return (
                  <button
                    key={preset.hex}
                    type="button"
                    aria-label={preset.label}
                    title={preset.label}
                    onClick={() => onChangeCustomAccentColor(preset.hex)}
                    className={`h-7 w-7 rounded-full transition-transform ${
                      active
                        ? 'scale-110 ring-2 ring-zinc-900 dark:ring-white ring-offset-2 ring-offset-zinc-100 dark:ring-offset-[#101015]'
                        : 'opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: preset.hex }}
                  />
                );
              })}
            </div>
          </div>
        </div>

        <div className="h-px bg-zinc-200/80 dark:bg-white/[0.06]" />

        {/* Lyrics Typography Size & Neon Glow */}
        <div className="space-y-3.5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-zinc-100 dark:bg-white/[0.07] text-zinc-700 dark:text-white/85">
              <Type size={19} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-white">{t('lyricSize')}</h3>
              <p className="text-xs text-zinc-500 dark:text-white/55 mt-0.5">
                {lang === 'en' ? 'Small / Medium / Large lyrics typography' : 'เลือกขนาดข้อความเนื้อเพลงในหน้าเล่นเพลง'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'small', label: 'Small', desc: lang === 'en' ? 'Compact flow' : 'กะทัดรัด อ่านต่อเนื่อง' },
                { id: 'medium', label: 'Medium', desc: lang === 'en' ? 'Balanced' : 'สมดุล (แนะนำ)' },
                { id: 'large', label: 'Large', desc: lang === 'en' ? 'Bold & clear' : 'ใหญ่ ชัดเต็มตา' },
              ] as const
            ).map((opt) => {
              const active = lyricSize === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeLyricSize(opt.id)}
                  className={`rounded-2xl border p-3 text-left transition-colors ${
                    active
                      ? 'bg-zinc-50 dark:bg-[#1c1c24] text-zinc-900 dark:text-white'
                      : 'bg-zinc-100/70 dark:bg-[#101015] border-zinc-200/80 dark:border-white/[0.07] text-zinc-700 dark:text-white/75 hover:border-zinc-300 dark:hover:border-white/20'
                  }`}
                  style={active ? { borderColor: accentColor } : undefined}
                >
                  <p className="text-sm font-semibold">{opt.label}</p>
                  <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-white/50">{opt.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-4 rounded-2xl bg-zinc-100/70 dark:bg-[#101015] border border-zinc-200/80 dark:border-white/[0.07] px-3.5 py-3">
            <div>
              <p className="text-sm font-medium text-zinc-900 dark:text-white">
                {lang === 'en' ? 'Long-note White Neon Glow' : 'แสงนีออนเน้นคำร้องที่ลากเสียงยาว'}
              </p>
              <p className="text-xs text-zinc-500 dark:text-white/50 mt-0.5">
                {lang === 'en'
                  ? 'Soft white glow highlights sustained vocal phrases'
                  : 'เรืองแสงสีขาวนุ่มนวลเฉพาะช่วงที่ลากเสียงร้อง'}
              </p>
            </div>
            <ToggleSwitch
              checked={lyricNeonGlow}
              onChange={onToggleLyricNeonGlow}
              label="Lyrics Neon Glow"
              accentColor={accentColor}
            />
          </div>
        </div>
      </section>

      {/* 4. Home Layout Preferences */}
      <section className="rounded-3xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] p-5 space-y-4 shadow-sm dark:shadow-none">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-zinc-100 dark:bg-white/[0.07] text-zinc-700 dark:text-white/85">
            <LayoutGrid size={19} />
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-white">
              {lang === 'en' ? 'Home Layout' : 'การจัดวางหน้าหลัก (Home)'}
            </h2>
            <p className="text-xs text-zinc-500 dark:text-white/55 mt-0.5">
              {lang === 'en' ? 'Show or hide sections on Home' : 'เลือกเปิดหรือซ่อนหมวดหมู่ที่ต้องการบนหน้าแรก'}
            </p>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-4 rounded-2xl bg-zinc-100/70 dark:bg-[#101015] border border-zinc-200/80 dark:border-white/[0.07] px-3.5 py-3">
            <div>
              <p className="text-sm font-medium text-zinc-900 dark:text-white">{t('recentlyPlayed')}</p>
              <p className="text-xs text-zinc-500 dark:text-white/50 mt-0.5">{t('recentlyPlayedSub')}</p>
            </div>
            <ToggleSwitch
              checked={showHomeRecents}
              onChange={onToggleShowHomeRecents}
              label="Show Recently Played"
              accentColor={accentColor}
            />
          </div>

          <div className="flex items-center justify-between gap-4 rounded-2xl bg-zinc-100/70 dark:bg-[#101015] border border-zinc-200/80 dark:border-white/[0.07] px-3.5 py-3">
            <div>
              <p className="text-sm font-medium text-zinc-900 dark:text-white">{t('artistsTitle')}</p>
              <p className="text-xs text-zinc-500 dark:text-white/50 mt-0.5">{t('artistsSub')}</p>
            </div>
            <ToggleSwitch
              checked={showHomeArtists}
              onChange={onToggleShowHomeArtists}
              label="Show Featured Artists"
              accentColor={accentColor}
            />
          </div>
        </div>
      </section>

      {/* 5. Battery & Adaptive Hardware Performance */}
      <section className="rounded-3xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] p-5 space-y-5 shadow-sm dark:shadow-none">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <BatteryCharging size={20} />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-white">
                {t('batterySaver')}
              </h2>
              <p className="text-xs text-zinc-600 dark:text-white/55 mt-0.5">
                {lang === 'en'
                  ? 'Disables backdrop animations and pauses cover effects to save energy'
                  : 'ปิดเอฟเฟกต์แอนิเมชันพื้นหลังในหน้าเล่นเพลงและลดการใช้พลังงานสูงสุด'}
              </p>
            </div>
          </div>
          <ToggleSwitch
            checked={batterySaver}
            onChange={onToggleBatterySaver}
            label={t('batterySaver')}
            accentColor="#10b981"
          />
        </div>

        <div className="h-px bg-zinc-200/80 dark:bg-white/[0.06]" />

        <div className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-zinc-100 dark:bg-white/[0.07] text-zinc-700 dark:text-white/85">
                <Cpu size={19} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-white">
                  {lang === 'en' ? 'Device Chip & GPU Tier' : 'ปรับประสิทธิภาพตามสเปกเครื่อง/ชิป'}
                </h3>
                <p className="text-xs text-zinc-500 dark:text-white/55 mt-0.5">
                  {lang === 'en'
                    ? `Active tier: ${tierLabel(effectivePerformanceTier)} · Detected: ${hardwareSummary}`
                    : `โหมดที่ทำงานอยู่: ${tierLabel(effectivePerformanceTier)} · ตรวจพบสเปก: ${hardwareSummary}`}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                {
                  id: 'auto',
                  label: lang === 'en' ? 'Auto' : 'อัตโนมัติ (แนะนำ)',
                  desc: tierLabel(devicePerformance.recommendedTier),
                },
                {
                  id: 'high',
                  label: lang === 'en' ? 'High' : 'สูง (High)',
                  desc: lang === 'en' ? 'Full dual blur & neon' : 'เบลอ 2 ชั้น + แสงนีออน',
                },
                {
                  id: 'balanced',
                  label: lang === 'en' ? 'Balanced' : 'สมดุล',
                  desc: lang === 'en' ? 'Single-pass GPU drift' : 'ลดโหลด GPU ให้ลื่น',
                },
                {
                  id: 'lite',
                  label: lang === 'en' ? 'Lite' : 'ประหยัด (Lite)',
                  desc: lang === 'en' ? 'Static backdrop, 30fps' : 'พื้นหลังนิ่ง ลื่นบนเครื่องสเปกเบา',
                },
              ] as Array<{ id: PerformancePreference; label: string; desc: string }>
            ).map((opt) => {
              const active = performanceMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangePerformanceMode(opt.id)}
                  className={`rounded-2xl border p-2.5 text-left transition-colors ${
                    active
                      ? 'bg-zinc-50 dark:bg-[#1c1c24] text-zinc-900 dark:text-white'
                      : 'bg-zinc-100/70 dark:bg-[#101015] border-zinc-200/80 dark:border-white/[0.07] text-zinc-700 dark:text-white/75 hover:border-zinc-300 dark:hover:border-white/20'
                  }`}
                  style={active ? { borderColor: accentColor } : undefined}
                >
                  <p className="text-xs font-semibold">{opt.label}</p>
                  <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-white/50 truncate">{opt.desc}</p>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 6. Offline Storage & Listening History */}
      <section className="rounded-3xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] p-5 space-y-4 shadow-sm dark:shadow-none">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-zinc-100 dark:bg-white/[0.07] text-zinc-700 dark:text-white/80">
              <HardDrive size={20} />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-white">
                {lang === 'en' ? 'Offline Storage' : 'พื้นที่จัดเก็บเพลงออฟไลน์'}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-white/55 mt-0.5 font-mono-tabular">
                {offlineCount} {t('tracksUnit')}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={offlineCount === 0 || clearing}
            onClick={handleClearCache}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-zinc-300 dark:border-white/15 px-4 text-xs font-semibold text-zinc-800 dark:text-white/85 hover:bg-zinc-100 dark:hover:bg-white/10 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Trash2 size={14} />
            <span>{clearing ? '...' : lang === 'en' ? 'Clear Offline Cache' : 'ล้างไฟล์ออฟไลน์'}</span>
          </button>
        </div>

        <div className="h-px bg-zinc-200/80 dark:bg-white/[0.06]" />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-zinc-100 dark:bg-white/[0.07] text-zinc-700 dark:text-white/80">
              <History size={20} />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-white">
                {lang === 'en' ? 'Playback History' : 'ประวัติการฟังล่าสุด'}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-white/55 mt-0.5 font-mono-tabular">
                {historyCount} {t('tracksUnit')}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={historyCount === 0}
            onClick={onClearHistory}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-zinc-300 dark:border-white/15 px-4 text-xs font-semibold text-zinc-800 dark:text-white/85 hover:bg-zinc-100 dark:hover:bg-white/10 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Trash2 size={14} />
            <span>{lang === 'en' ? 'Clear History' : 'ล้างประวัติการเล่น'}</span>
          </button>
        </div>
      </section>

      {/* 7. PWA Installation & Reset Defaults */}
      <section className="rounded-3xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] p-5 space-y-4 shadow-sm dark:shadow-none">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-zinc-100 dark:bg-white/[0.07] text-zinc-700 dark:text-white/80">
              <Download size={20} />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-white">
                {lang === 'en' ? 'Install App (PWA)' : 'ติดตั้งแอปบนอุปกรณ์ (PWA)'}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-white/55 mt-0.5">
                {isInstalled
                  ? lang === 'en'
                    ? 'Installed on this device'
                    : 'ติดตั้งบนอุปกรณ์นี้เรียบร้อยแล้ว'
                  : lang === 'en'
                  ? 'Full-screen app experience with offline support'
                  : 'เปิดใช้งานเต็มหน้าจอและรองรับการฟังแบบออฟไลน์'}
              </p>
            </div>
          </div>

          {isInstalled ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
              <Check size={16} /> {lang === 'en' ? 'Installed' : 'ติดตั้งแล้ว'}
            </span>
          ) : isInstallable ? (
            <button
              type="button"
              onClick={onInstallPWA}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-zinc-900 text-white dark:bg-white dark:text-black px-4 text-xs font-semibold hover:opacity-90 transition-opacity shrink-0"
            >
              <Download size={14} />
              <span>{lang === 'en' ? 'Install' : 'ติดตั้งเลย'}</span>
            </button>
          ) : (
            <span className="text-xs text-zinc-400 dark:text-white/40 shrink-0">
              {lang === 'en' ? 'Ready in browser' : 'พร้อมใช้งาน'}
            </span>
          )}
        </div>

        <div className="h-px bg-zinc-200/80 dark:bg-white/[0.06]" />

        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-zinc-900 dark:text-white">
                {lang === 'en' ? 'Check for App Updates (GitHub & PWA)' : 'ตรวจสอบอัปเดตเวอร์ชันแอป (GitHub และ PWA)'}
              </p>
              <p className="text-xs text-zinc-500 dark:text-white/50 mt-0.5">
                {updateAvailable
                  ? lang === 'en'
                    ? `New update available: v${remoteVersion || appVersion} (Current v${appVersion})`
                    : `พบอัปเดตใหม่ v${remoteVersion || appVersion} พร้อมติดตั้ง (ปัจจุบัน v${appVersion})`
                  : updateStatus === 'error'
                  ? lang === 'en'
                    ? `Current Version v${appVersion} · Unable to reach update server`
                    : `เวอร์ชันปัจจุบัน v${appVersion} · ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์อัปเดตได้`
                  : lang === 'en'
                  ? `Current Version v${appVersion} · Up to date`
                  : `เวอร์ชันปัจจุบัน v${appVersion} · แอปเป็นเวอร์ชันล่าสุดแล้ว`}
              </p>
              {updateAvailable && releaseNotes && (
                <p className="text-[11px] text-rose-500 dark:text-rose-300 mt-1 line-clamp-2">
                  {releaseNotes}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {updateAvailable && (
                <button
                  type="button"
                  disabled={applyingUpdate}
                  onClick={() => void onApplyUpdate()}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-rose-500 px-4 text-xs font-semibold text-white hover:bg-rose-600 transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <Download size={14} />
                  <span>{applyingUpdate ? (lang === 'en' ? 'Updating...' : 'กำลังอัปเดต...') : lang === 'en' ? 'Update Now' : 'อัปเดตเลย'}</span>
                </button>
              )}
              <button
                type="button"
                disabled={checkingUpdate || applyingUpdate}
                onClick={() => void onCheckUpdates()}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-zinc-300 dark:border-white/15 px-4 text-xs font-semibold text-zinc-800 dark:text-white/85 hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <Zap size={14} className={checkingUpdate ? 'animate-pulse text-rose-500' : 'text-rose-500'} />
                <span>
                  {checkingUpdate
                    ? lang === 'en'
                      ? 'Checking...'
                      : 'กำลังตรวจสอบ...'
                    : lang === 'en'
                    ? 'Check Updates'
                    : 'เช็กอัปเดตทันที'}
                </span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl bg-zinc-100/70 dark:bg-[#101015] border border-zinc-200/80 dark:border-white/[0.07] p-3 space-y-2">
            <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-white/75">
              <GitBranch size={13} />
              <span>
                {lang === 'en'
                  ? 'GitHub Repository or Raw version.json URL (Optional)'
                  : 'ลิงก์ GitHub Repo หรือ URL ของ version.json (ไม่บังคับ)'}
              </span>
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={repoInput}
                onChange={(e) => {
                  setRepoInput(e.target.value);
                  if (repoSaved) setRepoSaved(false);
                }}
                placeholder="https://github.com/username/heaven-music"
                className="flex-1 h-9 rounded-xl bg-white dark:bg-[#181822] border border-zinc-200 dark:border-white/10 px-3 text-xs text-zinc-900 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-white/30 focus:outline-none focus:border-rose-500"
              />
              <button
                type="button"
                onClick={() => {
                  onChangeGithubRepoUrl(repoInput);
                  setRepoSaved(true);
                  window.setTimeout(() => setRepoSaved(false), 2000);
                }}
                className="inline-flex h-9 items-center justify-center rounded-xl bg-zinc-900 text-white dark:bg-white dark:text-black px-3.5 text-xs font-semibold hover:opacity-90 transition-opacity shrink-0"
              >
                {repoSaved
                  ? lang === 'en'
                    ? 'Saved'
                    : 'บันทึกแล้ว'
                  : lang === 'en'
                  ? 'Save Repo'
                  : 'บันทึกลิงก์'}
              </button>
            </div>
          </div>

          {/* Direct Downloads for Windows and Android from GitHub Releases */}
          {(() => {
            const raw = repoInput.trim() || githubRepoUrl.trim() || 'https://github.com/defg02069/heaven-music';
            const cleanRepoUrl = raw.startsWith('http')
              ? raw.replace(/\/$/, '')
              : `https://github.com/${raw.replace(/\/$/, '')}`;
            const winExeUrl = `${cleanRepoUrl}/releases/latest/download/Heaven-Music-Setup.exe`;
            const androidApkUrl = `${cleanRepoUrl}/releases/latest/download/HeavenMusic.apk`;
            const releasesUrl = `${cleanRepoUrl}/releases`;

            return (
              <div className="rounded-2xl bg-gradient-to-br from-zinc-100/90 to-zinc-50 dark:from-[#13131c] dark:to-[#0f0f15] border border-zinc-200/90 dark:border-white/[0.09] p-4 space-y-3 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Download size={16} className="text-rose-500" />
                    <p className="text-xs font-semibold text-zinc-900 dark:text-white">
                      {lang === 'en'
                        ? 'Download Native Apps (Windows & Android)'
                        : 'ดาวน์โหลดแอปสำหรับ Windows และ Android ผ่าน GitHub'}
                    </p>
                  </div>
                  <a
                    href={releasesUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-500 hover:underline"
                  >
                    <span>{lang === 'en' ? 'All Releases' : 'ดูไฟล์ทั้งหมด'}</span>
                    <ExternalLink size={11} />
                  </a>
                </div>

                <p className="text-[11.5px] text-zinc-500 dark:text-white/60 leading-relaxed">
                  {lang === 'en'
                    ? 'Download standalone native packages built automatically via GitHub Releases. Windows includes borderless custom titlebars; Android includes background audio and notification controls.'
                    : 'ดาวน์โหลดแพ็กเกจติดตั้งที่บิลด์ผ่าน GitHub Releases โดยตรง: Windows รองรับไตเติลบาร์และหน้าต่างไร้ขอบ ส่วน Android รองรับการเล่นเสียงพื้นหลังและการควบคุมหน้าจอล็อก'}
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  {/* Windows Download */}
                  <a
                    href={winExeUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="tactile-btn flex items-center justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#1a1a24] border border-zinc-200 dark:border-white/10 hover:border-rose-500/50 hover:bg-zinc-50 dark:hover:bg-[#20202d] transition-all group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-sky-500/10 text-sky-500">
                        <Monitor size={20} />
                      </div>
                      <div className="min-w-0 text-left">
                        <p className="text-xs font-semibold text-zinc-900 dark:text-white group-hover:text-rose-500 dark:group-hover:text-rose-300 transition-colors truncate">
                          {lang === 'en' ? 'Windows (.exe)' : 'สำหรับ Windows (.exe)'}
                        </p>
                        <p className="text-[10.5px] text-zinc-400 dark:text-white/45 truncate">
                          Setup Installer (.exe)
                        </p>
                      </div>
                    </div>
                    <Download size={15} className="shrink-0 text-zinc-400 group-hover:text-rose-500 transition-colors" />
                  </a>

                  {/* Android Download */}
                  <a
                    href={androidApkUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="tactile-btn flex items-center justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#1a1a24] border border-zinc-200 dark:border-white/10 hover:border-emerald-500/50 hover:bg-zinc-50 dark:hover:bg-[#20202d] transition-all group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-500">
                        <Smartphone size={20} />
                      </div>
                      <div className="min-w-0 text-left">
                        <p className="text-xs font-semibold text-zinc-900 dark:text-white group-hover:text-emerald-500 dark:group-hover:text-emerald-300 transition-colors truncate">
                          {lang === 'en' ? 'Android (.apk)' : 'สำหรับ Android (.apk)'}
                        </p>
                        <p className="text-[10.5px] text-zinc-400 dark:text-white/45 truncate">
                          Standalone APK Package
                        </p>
                      </div>
                    </div>
                    <Download size={15} className="shrink-0 text-zinc-400 group-hover:text-emerald-500 transition-colors" />
                  </a>
                </div>
              </div>
            );
          })()}
        </div>

        <div className="h-px bg-zinc-200/80 dark:bg-white/[0.06]" />

        {/* Discord Rich Presence (Windows EXE / Local IPC) */}
        <DiscordRpcSettingsRow
          enabled={Boolean(discordRpcEnabled)}
          onToggle={onToggleDiscordRpc}
          accentColor={accentColor}
          lang={lang}
        />

        <div className="h-px bg-zinc-200/80 dark:bg-white/[0.06]" />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-zinc-900 dark:text-white">
              {lang === 'en' ? 'Reset Defaults' : 'คืนค่าการตั้งค่าเริ่มต้น'}
            </p>
            <p className="text-xs text-zinc-500 dark:text-white/50 mt-0.5">
              {lang === 'en'
                ? 'Reset animations, theme accent, lyrics, and Home sections'
                : 'รีเซ็ตแอนิเมชั่น สีธีม เนื้อเพลง และการแสดงผลหน้าหลัก'}
            </p>
          </div>

          {confirmReset ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onResetAllSettings();
                  setConfirmReset(false);
                }}
                className="h-9 rounded-full bg-rose-500 px-4 text-xs font-semibold text-white hover:bg-rose-600 transition-colors"
              >
                {lang === 'en' ? 'Confirm Reset' : 'ยืนยันรีเซ็ต'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="h-9 rounded-full bg-zinc-200 dark:bg-white/10 px-4 text-xs font-semibold text-zinc-800 dark:text-white/80 hover:bg-zinc-300 dark:hover:bg-white/15 transition-colors"
              >
                {lang === 'en' ? 'Cancel' : 'ยกเลิก'}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-zinc-300 dark:border-white/15 px-4 text-xs font-semibold text-zinc-800 dark:text-white/85 hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors whitespace-nowrap"
            >
              <RotateCcw size={14} />
              <span>{lang === 'en' ? 'Reset All' : 'รีเซ็ตการตั้งค่า'}</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );
};
