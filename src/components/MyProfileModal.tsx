import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Download,
  Edit3,
  ImagePlus,
  Play,
  Settings2,
  Share2,
  X,
} from 'lucide-react';
import type { TrackItem } from '../types/music';
import { ArtworkImage } from './ArtworkImage';
import {
  buildProfileShareText,
  computePersonalMusicStats,
  loadCustomProfile,
  PROFILE_ACCENT_SWATCHES,
  renderProfileShareCardPng,
  resizeImageFileToDataUrl,
  sanitizeAccentHex,
  saveCustomProfile,
  type CustomUserProfile,
} from '../utils/userProfileStore';

interface MyProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: 'th' | 'en';
  fallbackDisplayName: string;
  fallbackHandle: string;
  fallbackBio: string;
  fallbackAccentColor: string;
  totalPlays: number;
  recentlyPlayed: TrackItem[];
  favorites: TrackItem[];
  playlistsCount: number;
  onPlayTrack: (track: TrackItem) => void;
  onOpenAccount: () => void;
  onProfileSaved?: (profile: CustomUserProfile) => void;
  onNotify: (msg: string) => void;
}

export const MyProfileModal: React.FC<MyProfileModalProps> = ({
  isOpen,
  onClose,
  lang,
  fallbackDisplayName,
  fallbackHandle,
  fallbackBio,
  fallbackAccentColor,
  totalPlays,
  recentlyPlayed,
  favorites,
  playlistsCount,
  onPlayTrack,
  onOpenAccount,
  onProfileSaved,
  onNotify,
}) => {
  const [mode, setMode] = useState<'overview' | 'edit' | 'share'>('overview');
  const [profile, setProfile] = useState<CustomUserProfile>(() =>
    loadCustomProfile(fallbackDisplayName, fallbackHandle, fallbackBio, fallbackAccentColor)
  );
  const [draft, setDraft] = useState<CustomUserProfile>(profile);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [copiedText, setCopiedText] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const fresh = loadCustomProfile(fallbackDisplayName, fallbackHandle, fallbackBio, fallbackAccentColor);
    setProfile(fresh);
    setDraft(fresh);
    setMode('overview');
    setCopiedText(false);
  }, [isOpen, fallbackDisplayName, fallbackHandle, fallbackBio, fallbackAccentColor]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const stats = useMemo(
    () =>
      computePersonalMusicStats({
        totalPlays,
        recentlyPlayed,
        favorites,
        playlistsCount,
      }),
    [totalPlays, recentlyPlayed, favorites, playlistsCount]
  );

  if (!isOpen) return null;

  const activeProfile = mode === 'edit' ? draft : profile;
  const accent = sanitizeAccentHex(activeProfile.accentColor);
  const initial = (activeProfile.displayName || 'H').trim().charAt(0).toUpperCase();

  const handleImagePick = async (
    event: React.ChangeEvent<HTMLInputElement>,
    kind: 'avatar' | 'banner'
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setIsUploadingImage(true);
    try {
      const dataUrl =
        kind === 'avatar'
          ? await resizeImageFileToDataUrl(file, 320, 320, 0.84)
          : await resizeImageFileToDataUrl(file, 1200, 420, 0.78);
      setDraft((prev) => ({
        ...prev,
        ...(kind === 'avatar' ? { avatarDataUrl: dataUrl } : { bannerDataUrl: dataUrl }),
      }));
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : lang === 'en'
          ? 'Could not process image.'
          : 'ไม่สามารถอ่านไฟล์รูปภาพได้'
      );
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handleSave = () => {
    const next: CustomUserProfile = {
      ...draft,
      displayName: draft.displayName.trim() || 'Heaven Listener',
      handle: draft.handle.trim() || '@listener',
      bio: draft.bio.trim(),
      accentColor: sanitizeAccentHex(draft.accentColor),
      updatedAt: Date.now(),
    };
    const res = saveCustomProfile(next);
    setProfile(next);
    setDraft(next);
    onProfileSaved?.(next);
    setMode('overview');
    if (res.ok) {
      onNotify(lang === 'en' ? 'Profile saved' : 'บันทึกโปรไฟล์แล้ว');
    } else {
      onNotify(res.error || (lang === 'en' ? 'Saved with storage limit warning' : 'บันทึกแล้ว (รูปปกมีขนาดใหญ่เกินพื้นที่)'));
    }
  };

  const handleDownloadSharePng = async () => {
    setIsExportingPng(true);
    try {
      const dataUrl = await renderProfileShareCardPng(profile, stats, lang);
      const a = document.createElement('a');
      a.href = dataUrl;
      const slug = profile.displayName.toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'heaven-profile';
      a.download = `${slug}-profile-card.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      onNotify(lang === 'en' ? 'Saved profile card (.PNG)' : 'บันทึกรูปการ์ดโปรไฟล์ (.PNG) แล้ว');
    } catch {
      onNotify(lang === 'en' ? 'Could not export card image' : 'ไม่สามารถบันทึกรูปการ์ดได้');
    } finally {
      setIsExportingPng(false);
    }
  };

  const handleCopyShareText = async () => {
    const text = buildProfileShareText(profile, stats, lang);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      setCopiedText(true);
      onNotify(lang === 'en' ? 'Profile summary copied' : 'คัดลอกข้อความแนะนำโปรไฟล์แล้ว');
      window.setTimeout(() => setCopiedText(false), 2000);
    } catch {
      onNotify(lang === 'en' ? 'Copy failed' : 'คัดลอกไม่สำเร็จ');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-md p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'en' ? 'My Profile' : 'โปรไฟล์ของฉัน'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-white/90 dark:bg-[#0e0e14]/92 backdrop-blur-2xl border border-zinc-200/80 dark:border-white/[0.12] shadow-2xl text-zinc-900 dark:text-white">
        {/* Top segmented header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-zinc-200/70 dark:border-white/[0.08] shrink-0">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100/90 dark:bg-white/[0.06]">
            {(
              [
                { id: 'overview', label: lang === 'en' ? 'Profile' : 'โปรไฟล์' },
                { id: 'edit', label: lang === 'en' ? 'Customize' : 'ปรับแต่ง' },
                { id: 'share', label: lang === 'en' ? 'Share Card' : 'การ์ดแชร์' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (tab.id === 'edit') setDraft(profile);
                  setMode(tab.id);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  mode === tab.id
                    ? 'bg-white dark:bg-white/15 text-zinc-900 dark:text-white shadow-sm'
                    : 'text-zinc-600 dark:text-white/60 hover:text-zinc-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'en' ? 'Close profile' : 'ปิดหน้าโปรไฟล์'}
            className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-500 hover:text-zinc-900 dark:text-white/60 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="no-scrollbar flex-1 overflow-y-auto">
          {mode !== 'share' ? (
            <>
              {/* Hero Banner + Overlapping Avatar */}
              <div className="relative h-36 sm:h-44 w-full overflow-hidden">
                {activeProfile.bannerDataUrl ? (
                  <img
                    src={activeProfile.bannerDataUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div
                    className="h-full w-full"
                    style={{
                      background: `linear-gradient(135deg, ${accent}cc 0%, #1e1b4b 70%, #09090d 100%)`,
                    }}
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-white/95 via-transparent to-black/15 dark:from-[#0e0e14]/95 dark:via-transparent dark:to-black/25" />

                {mode === 'edit' && (
                  <>
                    <button
                      type="button"
                      onClick={() => bannerInputRef.current?.click()}
                      disabled={isUploadingImage}
                      className="absolute right-4 top-4 inline-flex h-9 items-center gap-1.5 rounded-full bg-black/60 backdrop-blur-md px-3.5 text-xs font-medium text-white border border-white/15 hover:bg-black/75 transition-colors"
                    >
                      <ImagePlus size={14} />
                      <span>{lang === 'en' ? 'Change Banner' : 'เปลี่ยนรูปปก'}</span>
                    </button>
                    <input
                      ref={bannerInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => void handleImagePick(e, 'banner')}
                    />
                  </>
                )}
              </div>

              <div className="px-5 sm:px-7 pb-7">
                {/* Avatar + Quick actions row */}
                <div className="relative -mt-12 flex items-end justify-between gap-3">
                  <div className="relative">
                    <div className="h-24 w-24 rounded-full overflow-hidden ring-4 ring-white dark:ring-[#0e0e14] shadow-lg bg-zinc-200 dark:bg-zinc-800 flex items-center justify-center">
                      {activeProfile.avatarDataUrl ? (
                        <img
                          src={activeProfile.avatarDataUrl}
                          alt={activeProfile.displayName}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div
                          className="flex h-full w-full items-center justify-center text-3xl font-bold text-white"
                          style={{ backgroundColor: accent }}
                        >
                          {initial}
                        </div>
                      )}
                    </div>
                    {mode === 'edit' && (
                      <>
                        <button
                          type="button"
                          onClick={() => avatarInputRef.current?.click()}
                          disabled={isUploadingImage}
                          aria-label={lang === 'en' ? 'Change avatar' : 'เปลี่ยนรูปโปรไฟล์'}
                          className="absolute bottom-0 right-0 flex h-8 w-8 items-center justify-center rounded-full bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 shadow-md hover:opacity-90 transition-opacity"
                        >
                          <Camera size={14} />
                        </button>
                        <input
                          ref={avatarInputRef}
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => void handleImagePick(e, 'avatar')}
                        />
                      </>
                    )}
                  </div>

                  {mode === 'overview' && (
                    <div className="flex items-center gap-2 pb-1">
                      <button
                        type="button"
                        onClick={() => {
                          setDraft(profile);
                          setMode('edit');
                        }}
                        className="inline-flex h-10 items-center gap-1.5 rounded-full border border-zinc-200 dark:border-white/15 bg-white/80 dark:bg-white/[0.06] px-4 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-white/12 transition-colors whitespace-nowrap"
                      >
                        <Edit3 size={13} />
                        <span>{lang === 'en' ? 'Edit' : 'แก้ไข'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMode('share')}
                        style={{ backgroundColor: accent }}
                        className="inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-xs font-semibold text-white hover:opacity-90 transition-opacity whitespace-nowrap shadow-sm"
                      >
                        <Share2 size={13} />
                        <span>{lang === 'en' ? 'Share Profile' : 'แชร์โปรไฟล์'}</span>
                      </button>
                    </div>
                  )}
                </div>

                {mode === 'overview' ? (
                  <div className="mt-4 space-y-7">
                    {/* Identity & Bio */}
                    <div>
                      <h2 className="text-2xl font-bold tracking-tight text-balance">
                        {profile.displayName}
                      </h2>
                      <p className="text-xs text-zinc-500 dark:text-white/50 mt-0.5">
                        {profile.handle}
                        <span aria-hidden="true" className="mx-1.5">·</span>
                        <span className="tabular-nums">
                          {lang === 'en' ? `${stats.totalPlays} plays` : `เล่น ${stats.totalPlays} ครั้ง`}
                        </span>
                      </p>
                      {profile.bio && (
                        <p className="mt-3 text-sm text-zinc-700 dark:text-white/75 leading-relaxed max-w-[60ch]">
                          {profile.bio}
                        </p>
                      )}
                    </div>

                    {/* Clean single-line metrics separated by whitespace/hairline */}
                    <div className="grid grid-cols-3 gap-4 border-y border-zinc-200/70 dark:border-white/[0.08] py-4">
                      <div>
                        <p className="text-2xl font-bold tabular-nums">{stats.totalPlays}</p>
                        <p className="text-xs text-zinc-500 dark:text-white/50 mt-0.5">
                          {lang === 'en' ? 'Total Plays' : 'เล่นทั้งหมด'}
                        </p>
                      </div>
                      <div>
                        <p className="text-2xl font-bold tabular-nums">{stats.favoritesCount}</p>
                        <p className="text-xs text-zinc-500 dark:text-white/50 mt-0.5">
                          {lang === 'en' ? 'Favorites' : 'รายการโปรด'}
                        </p>
                      </div>
                      <div>
                        <p className="text-2xl font-bold tabular-nums">{stats.playlistsCount}</p>
                        <p className="text-xs text-zinc-500 dark:text-white/50 mt-0.5">
                          {lang === 'en' ? 'Playlists' : 'เพลย์ลิสต์'}
                        </p>
                      </div>
                    </div>

                    {/* Top Artists */}
                    <section>
                      <h3 className="text-sm font-semibold text-zinc-900 dark:text-white mb-3">
                        {lang === 'en' ? 'Top Artists' : 'ศิลปินที่ฟังบ่อยที่สุด'}
                      </h3>
                      {stats.topArtists.length === 0 ? (
                        <p className="text-xs text-zinc-500 dark:text-white/45 py-2">
                          {lang === 'en'
                            ? 'Listen to more tracks to reveal your top artists.'
                            : 'ฟังเพลงเพิ่มอีกสักนิดเพื่อดูอันดับศิลปินที่คุณฟังบ่อย'}
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {stats.topArtists.map((artist, idx) => (
                            <div
                              key={artist.name}
                              className="flex items-center gap-3 py-2 border-b border-zinc-100 dark:border-white/[0.06]"
                            >
                              <span className="w-5 text-xs font-semibold tabular-nums text-zinc-400 dark:text-white/35">
                                {idx + 1}
                              </span>
                              <div className="h-10 w-10 rounded-full overflow-hidden shrink-0 bg-zinc-200 dark:bg-white/10">
                                <ArtworkImage
                                  src={artist.artwork}
                                  alt={artist.name}
                                  className="h-full w-full object-cover"
                                />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-semibold truncate">{artist.name}</p>
                                <p className="text-xs text-zinc-500 dark:text-white/45 tabular-nums">
                                  {lang === 'en' ? `${artist.count} plays` : `${artist.count} ครั้ง`}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>

                    {/* Top Tracks */}
                    <section>
                      <h3 className="text-sm font-semibold text-zinc-900 dark:text-white mb-3">
                        {lang === 'en' ? 'Top Tracks' : 'เพลงที่ฟังบ่อยที่สุด'}
                      </h3>
                      {stats.topTracks.length === 0 ? (
                        <p className="text-xs text-zinc-500 dark:text-white/45 py-2">
                          {lang === 'en'
                            ? 'Your most played songs will appear here automatically.'
                            : 'เพลงที่คุณเล่นบ่อยจะถูกคำนวณและแสดงที่นี่อัตโนมัติ'}
                        </p>
                      ) : (
                        <div className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                          {stats.topTracks.map((entry, idx) => (
                            <button
                              key={entry.track.id}
                              type="button"
                              onClick={() => {
                                onPlayTrack(entry.track);
                                onClose();
                              }}
                              className="group flex w-full items-center gap-3 py-2.5 text-left hover:bg-zinc-100/70 dark:hover:bg-white/[0.04] rounded-xl px-2 -mx-2 transition-colors min-h-[52px]"
                            >
                              <span className="w-5 text-xs font-semibold tabular-nums text-zinc-400 dark:text-white/35">
                                {idx + 1}
                              </span>
                              <div className="h-10 w-10 rounded-lg overflow-hidden shrink-0 bg-zinc-200 dark:bg-white/10">
                                <ArtworkImage
                                  src={entry.track.artwork}
                                  alt={entry.track.title}
                                  className="h-full w-full object-cover"
                                />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-semibold truncate">{entry.track.title}</p>
                                <p className="text-xs text-zinc-500 dark:text-white/45 truncate">
                                  {entry.track.artist}
                                </p>
                              </div>
                              <span className="text-xs text-zinc-400 dark:text-white/40 tabular-nums shrink-0 group-hover:hidden">
                                {entry.count}
                              </span>
                              <Play
                                size={14}
                                className="hidden group-hover:block shrink-0"
                                style={{ color: accent }}
                              />
                            </button>
                          ))}
                        </div>
                      )}
                    </section>

                    <div className="pt-2 flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenAccount();
                        }}
                        className="inline-flex h-9 items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-white/55 hover:text-zinc-900 dark:hover:text-white transition-colors"
                      >
                        <Settings2 size={13} />
                        <span>{lang === 'en' ? 'Account & Cloud Sync' : 'จัดการบัญชีและ Cloud Sync'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  /* Edit Mode */
                  <div className="mt-5 space-y-5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <label className="block space-y-1.5">
                        <span className="text-xs font-medium text-zinc-600 dark:text-white/65">
                          {lang === 'en' ? 'Display Name' : 'ชื่อที่แสดง'}
                        </span>
                        <input
                          type="text"
                          maxLength={60}
                          value={draft.displayName}
                          onChange={(e) => setDraft((d) => ({ ...d, displayName: e.target.value }))}
                          className="w-full h-11 rounded-xl bg-zinc-100 dark:bg-white/[0.06] border border-zinc-200 dark:border-white/10 px-3.5 text-sm outline-none focus:border-zinc-400 dark:focus:border-white/30"
                        />
                      </label>
                      <label className="block space-y-1.5">
                        <span className="text-xs font-medium text-zinc-600 dark:text-white/65">
                          {lang === 'en' ? 'Handle' : 'ชื่อผู้ใช้'}
                        </span>
                        <input
                          type="text"
                          maxLength={32}
                          value={draft.handle}
                          onChange={(e) => setDraft((d) => ({ ...d, handle: e.target.value }))}
                          className="w-full h-11 rounded-xl bg-zinc-100 dark:bg-white/[0.06] border border-zinc-200 dark:border-white/10 px-3.5 text-sm outline-none focus:border-zinc-400 dark:focus:border-white/30"
                        />
                      </label>
                    </div>

                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-zinc-600 dark:text-white/65">
                        {lang === 'en' ? 'Bio' : 'คำแนะนำตัวสั้นๆ'}
                      </span>
                      <textarea
                        rows={3}
                        maxLength={180}
                        value={draft.bio}
                        onChange={(e) => setDraft((d) => ({ ...d, bio: e.target.value }))}
                        placeholder={lang === 'en' ? 'Share your favorite vibe or genre...' : 'เขียนแนวเพลงหรือสไตล์การฟังของคุณ...'}
                        className="w-full rounded-xl bg-zinc-100 dark:bg-white/[0.06] border border-zinc-200 dark:border-white/10 px-3.5 py-2.5 text-sm outline-none focus:border-zinc-400 dark:focus:border-white/30 resize-none"
                      />
                    </label>

                    <div className="space-y-2">
                      <span className="text-xs font-medium text-zinc-600 dark:text-white/65">
                        {lang === 'en' ? 'Card Accent Color' : 'สีธีมเน้นของการ์ด'}
                      </span>
                      <div className="flex flex-wrap items-center gap-2.5">
                        {PROFILE_ACCENT_SWATCHES.map((sw) => {
                          const selected = draft.accentColor.toLowerCase() === sw.value.toLowerCase();
                          return (
                            <button
                              key={sw.value}
                              type="button"
                              onClick={() => setDraft((d) => ({ ...d, accentColor: sw.value }))}
                              aria-label={sw.label}
                              className={`flex h-9 w-9 items-center justify-center rounded-full transition-transform ${
                                selected ? 'scale-110 ring-2 ring-offset-2 ring-zinc-900 dark:ring-white dark:ring-offset-[#0e0e14]' : 'hover:scale-105'
                              }`}
                              style={{ backgroundColor: sw.value }}
                            >
                              {selected && <Check size={14} className="text-white" />}
                            </button>
                          );
                        })}
                        <input
                          type="color"
                          value={sanitizeAccentHex(draft.accentColor)}
                          onChange={(e) => setDraft((d) => ({ ...d, accentColor: e.target.value }))}
                          aria-label={lang === 'en' ? 'Custom accent color' : 'เลือกสีเอง'}
                          className="h-9 w-9 cursor-pointer rounded-full border-0 bg-transparent p-0"
                        />
                      </div>
                    </div>

                    {(draft.avatarDataUrl || draft.bannerDataUrl) && (
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        {draft.avatarDataUrl && (
                          <button
                            type="button"
                            onClick={() => setDraft((d) => ({ ...d, avatarDataUrl: '' }))}
                            className="text-zinc-500 hover:text-rose-500 transition-colors"
                          >
                            {lang === 'en' ? 'Remove avatar' : 'ลบรูปโปรไฟล์'}
                          </button>
                        )}
                        {draft.bannerDataUrl && (
                          <button
                            type="button"
                            onClick={() => setDraft((d) => ({ ...d, bannerDataUrl: '' }))}
                            className="text-zinc-500 hover:text-rose-500 transition-colors"
                          >
                            {lang === 'en' ? 'Remove banner' : 'ลบรูปปก'}
                          </button>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-2.5 pt-2">
                      <button
                        type="button"
                        onClick={() => {
                          setDraft(profile);
                          setMode('overview');
                        }}
                        className="h-10 rounded-full px-5 text-xs font-semibold border border-zinc-200 dark:border-white/15 hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors"
                      >
                        {lang === 'en' ? 'Cancel' : 'ยกเลิก'}
                      </button>
                      <button
                        type="button"
                        onClick={handleSave}
                        style={{ backgroundColor: sanitizeAccentHex(draft.accentColor) }}
                        className="h-10 rounded-full px-6 text-xs font-semibold text-white hover:opacity-90 transition-opacity"
                      >
                        {lang === 'en' ? 'Save Profile' : 'บันทึกโปรไฟล์'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            /* Share Card Preview Mode */
            <div className="p-5 sm:p-7 space-y-5">
              <div
                className="relative mx-auto max-w-md overflow-hidden rounded-3xl border border-white/15 bg-[#0c0c12] text-white shadow-2xl"
                style={{
                  backgroundImage: `radial-gradient(circle at 85% 15%, ${accent}44 0%, transparent 55%)`,
                }}
              >
                <div className="relative h-28 w-full overflow-hidden">
                  {profile.bannerDataUrl ? (
                    <img
                      src={profile.bannerDataUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div
                      className="h-full w-full"
                      style={{
                        background: `linear-gradient(135deg, ${accent}cc 0%, #1e1b4b 100%)`,
                      }}
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0c0c12] via-[#0c0c12]/35 to-transparent" />
                </div>

                <div className="px-6 pb-6">
                  <div className="-mt-10 h-20 w-20 rounded-full overflow-hidden ring-4 ring-[#0c0c12] bg-zinc-800 flex items-center justify-center shadow-lg">
                    {profile.avatarDataUrl ? (
                      <img
                        src={profile.avatarDataUrl}
                        alt={profile.displayName}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span
                        className="flex h-full w-full items-center justify-center text-2xl font-bold text-white"
                        style={{ backgroundColor: accent }}
                      >
                        {initial}
                      </span>
                    )}
                  </div>

                  <h3 className="mt-3 text-xl font-bold truncate">{profile.displayName}</h3>
                  <p className="text-xs text-white/55 truncate">{profile.handle}</p>
                  {profile.bio && (
                    <p className="mt-2 text-xs text-white/80 leading-relaxed line-clamp-2">
                      {profile.bio}
                    </p>
                  )}

                  <div className="mt-4 pt-4 border-t border-white/10 grid grid-cols-3 gap-2 text-left">
                    <div>
                      <p className="text-lg font-bold tabular-nums">{stats.totalPlays}</p>
                      <p className="text-[11px] text-white/50">{lang === 'en' ? 'Plays' : 'เล่น'}</p>
                    </div>
                    <div>
                      <p className="text-lg font-bold tabular-nums">{stats.favoritesCount}</p>
                      <p className="text-[11px] text-white/50">{lang === 'en' ? 'Favorites' : 'โปรด'}</p>
                    </div>
                    <div>
                      <p className="text-lg font-bold tabular-nums">{stats.playlistsCount}</p>
                      <p className="text-[11px] text-white/50">{lang === 'en' ? 'Playlists' : 'เพลย์ลิสต์'}</p>
                    </div>
                  </div>

                  {stats.topArtists.length > 0 && (
                    <div className="mt-4">
                      <p className="text-[11px] font-semibold mb-1.5" style={{ color: accent }}>
                        {lang === 'en' ? 'Top Artists' : 'ศิลปินที่ฟังบ่อย'}
                      </p>
                      <p className="text-xs text-white/85 truncate">
                        {stats.topArtists.slice(0, 3).map((a) => a.name).join(' · ')}
                      </p>
                    </div>
                  )}

                  {stats.topTracks.length > 0 && (
                    <div className="mt-3">
                      <p className="text-[11px] font-semibold mb-1.5" style={{ color: accent }}>
                        {lang === 'en' ? 'Top Tracks' : 'เพลงที่ฟังบ่อย'}
                      </p>
                      <div className="space-y-1">
                        {stats.topTracks.slice(0, 3).map((t, i) => (
                          <p key={t.track.id} className="text-xs text-white/80 truncate tabular-nums">
                            <span className="text-white/40 mr-1.5">{i + 1}.</span>
                            {t.track.title}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}

                  <p className="mt-5 text-[11px] font-semibold text-white/40">Heaven Music</p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleDownloadSharePng()}
                  disabled={isExportingPng}
                  style={{ backgroundColor: accent }}
                  className="inline-flex h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-full px-6 text-xs font-semibold text-white hover:opacity-90 transition-opacity disabled:opacity-60"
                >
                  <Download size={15} />
                  <span>
                    {isExportingPng
                      ? lang === 'en' ? 'Rendering...' : 'กำลังสร้างรูป...'
                      : lang === 'en' ? 'Save Card (.PNG)' : 'บันทึกรูปการ์ด (.PNG)'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleCopyShareText()}
                  className="inline-flex h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-full border border-zinc-200 dark:border-white/15 bg-zinc-100/80 dark:bg-white/[0.06] px-6 text-xs font-semibold hover:bg-zinc-200/80 dark:hover:bg-white/12 transition-colors"
                >
                  {copiedText ? <Check size={15} className="text-emerald-500" /> : <Copy size={15} />}
                  <span>
                    {copiedText
                      ? lang === 'en' ? 'Copied' : 'คัดลอกแล้ว'
                      : lang === 'en' ? 'Copy Profile Text' : 'คัดลอกข้อความโปรไฟล์'}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
